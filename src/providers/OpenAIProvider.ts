import { OpenAI } from 'openai';
import { BaseAIProvider, type TranslationPrompt } from './BaseAIProvider';
import type { AIProviderConfig } from '../types';

const OPENAI_ENDPOINT = 'https://api.openai.com/v1';

export class OpenAIProvider extends BaseAIProvider {
  private readonly client: OpenAI;
  private readonly generationOptions: Pick<
    AIProviderConfig,
    'api' | 'temperature' | 'maxCompletionTokens' | 'reasoningEffort'
  >;

  constructor(
    apiKey?: string,
    model?: string,
    baseUrl?: string,
    timeout?: number,
    generationOptions: Omit<
      AIProviderConfig,
      'type' | 'apiKey' | 'model' | 'baseUrl' | 'timeout'
    > = {},
  ) {
    const resolvedBaseUrl = baseUrl || process.env.OPENAI_BASE_URL || OPENAI_ENDPOINT;
    // Keep the historical alias for gateways that have mapped it to their own model.
    const defaultModel =
      resolvedBaseUrl.replace(/\/+$/, '') === OPENAI_ENDPOINT ? 'gpt-5.4-mini' : 'gpt-5.2-mini';
    super(model || process.env.OPENAI_MODEL || defaultModel, generationOptions);
    const {
      api = 'chat-completions',
      temperature,
      maxCompletionTokens,
      reasoningEffort,
      headers,
    } = generationOptions;
    if (api !== 'chat-completions' && api !== 'responses')
      throw new Error(`Unsupported OpenAI API "${api}". Use "chat-completions" or "responses".`);
    this.generationOptions = { api, temperature, maxCompletionTokens, reasoningEffort };
    const resolvedApiKey = apiKey || process.env.OPENAI_API_KEY || '';
    const resolvedTimeout = timeout || 120000; // Default 120s to allow for cold-start translation of full pages

    const clientConfig = {
      apiKey: resolvedApiKey,
      baseURL: resolvedBaseUrl,
      defaultHeaders: headers,
      timeout: resolvedTimeout,
    };

    // Debug logging (only in development)
    if (process.env.NODE_ENV === 'development' || process.env.TSTLAI_DEBUG) {
      console.log(`[OpenAIProvider] Initializing with:`);
      console.log(`  - API Key: ${resolvedApiKey ? 'configured' : 'NOT SET'}`);
      console.log(`  - Model: ${this.model}`);
      console.log(`  - API: ${api}`);
      console.log(`  - Timeout: ${resolvedTimeout}ms`);
    }

    if (!resolvedApiKey) {
      console.warn('[OpenAIProvider] API Key not provided and not found in environment variables.');
    }

    this.client = new OpenAI(clientConfig);
  }

  private chatRequest({
    system,
    input,
  }: TranslationPrompt): OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming {
    const { temperature = 0.1, maxCompletionTokens, reasoningEffort } = this.generationOptions;
    return {
      model: this.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: input },
      ],
      ...(this.structuredOutput ? { response_format: { type: 'json_object' as const } } : {}),
      ...(temperature !== null ? { temperature } : {}),
      ...(maxCompletionTokens !== undefined ? { max_completion_tokens: maxCompletionTokens } : {}),
      // Some models require reasoning and reject an explicit 'none'.
      ...(reasoningEffort != null ? { reasoning_effort: reasoningEffort } : {}),
    };
  }

  private checkFinishReason(reason: string | null | undefined): void {
    if (reason && reason !== 'stop') {
      throw new Error(`Translation did not complete (finish_reason: ${reason})`);
    }
  }

  private responsesRequest({
    system,
    input,
  }: TranslationPrompt): OpenAI.Responses.ResponseCreateParamsNonStreaming {
    const { temperature, maxCompletionTokens, reasoningEffort } = this.generationOptions;
    return {
      model: this.model,
      instructions: system,
      input,
      store: false,
      ...(this.structuredOutput ? { text: { format: { type: 'json_object' as const } } } : {}),
      ...(temperature != null ? { temperature } : {}),
      ...(maxCompletionTokens !== undefined ? { max_output_tokens: maxCompletionTokens } : {}),
      ...(reasoningEffort ? { reasoning: { effort: reasoningEffort } } : {}),
    };
  }

  private responseText(response: OpenAI.Responses.Response): string {
    if (response.status !== 'completed' || response.error || response.incomplete_details) {
      const reason =
        response.error?.message || response.incomplete_details?.reason || response.status;
      throw new Error(`Responses translation did not complete: ${reason}`);
    }
    let text = '';
    for (const item of response.output ?? []) {
      if (item.type !== 'message') continue;
      if (item.status && item.status !== 'completed') throw new Error('Incomplete output message');
      for (const part of item.content) {
        if (part.type === 'refusal') throw new Error('Translation refused');
        if (part.type === 'output_text') text += part.text;
      }
    }
    return text || response.output_text || '';
  }

  protected async requestText(prompt: TranslationPrompt, signal?: AbortSignal): Promise<string> {
    if (this.generationOptions.api === 'responses') {
      const response = await this.client.responses.create(this.responsesRequest(prompt), {
        signal,
      });
      return this.responseText(response);
    }
    const response = await this.client.chat.completions.create(this.chatRequest(prompt), {
      signal,
    });
    const choice = response?.choices?.[0];
    if (!choice) throw new Error('Empty response from OpenAI - no choices returned');
    this.checkFinishReason(choice.finish_reason);
    if (!choice.message?.content) throw new Error('No content received from OpenAI');
    return choice.message.content;
  }

  protected async *streamText(
    prompt: TranslationPrompt,
    signal?: AbortSignal,
  ): AsyncGenerator<string> {
    if (this.generationOptions.api === 'responses') {
      yield* this.streamResponses(prompt, signal);
      return;
    }
    const stream = await this.client.chat.completions.create(
      { ...this.chatRequest(prompt), stream: true },
      { signal },
    );
    for await (const chunk of stream) {
      const choice = chunk.choices?.[0];
      this.checkFinishReason(choice?.finish_reason);
      if (choice?.delta?.content) yield choice.delta.content;
    }
  }

  private async *streamResponses(
    prompt: TranslationPrompt,
    signal?: AbortSignal,
  ): AsyncGenerator<string> {
    const stream = await this.client.responses.create(
      { ...this.responsesRequest(prompt), stream: true },
      { signal },
    );
    let streamed = '';
    for await (const event of stream) {
      switch (event.type) {
        case 'response.output_text.delta':
          streamed += event.delta;
          yield event.delta;
          break;
        case 'response.refusal.delta':
        case 'response.refusal.done':
          throw new Error('Translation refused');
        case 'error':
          throw new Error(event.message || 'Responses stream failed');
        case 'response.failed':
        case 'response.incomplete':
          throw new Error(
            event.response.error?.message ||
              event.response.incomplete_details?.reason ||
              event.type,
          );
        case 'response.completed': {
          const finalText = this.responseText(event.response);
          if (!streamed) yield finalText;
          else if (finalText && finalText !== streamed)
            throw new Error('Responses output differs from streamed translation');
          return;
        }
      }
    }
    signal?.throwIfAborted();
    throw new Error('Incomplete Responses stream: missing response.completed');
  }
}
