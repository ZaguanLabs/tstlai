import { Anthropic } from '@anthropic-ai/sdk';
import type { AIProviderConfig } from '../types';
import { BaseAIProvider, type TranslationPrompt } from './BaseAIProvider';

export class AnthropicProvider extends BaseAIProvider {
  private readonly client: Anthropic;
  private readonly maxTokens: number;
  private readonly outputConfig?: Anthropic.Messages.OutputConfig;

  constructor(config: AIProviderConfig) {
    super(config.model || process.env.ANTHROPIC_MODEL || '', config);
    if (config.api !== undefined && config.api !== 'messages')
      throw new Error('Anthropic requires the "messages" API');
    if (config.temperature != null)
      throw new Error('Messages does not support temperature. Omit it or set it to null.');
    const { reasoningEffort } = config;
    if (reasoningEffort === 'none' || reasoningEffort === 'minimal')
      throw new Error('Messages reasoningEffort must be low, medium, high or xhigh');
    const apiKey = config.apiKey || process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error('Set provider.apiKey or ANTHROPIC_API_KEY for Messages');
    if (!this.model) throw new Error('Set provider.model or ANTHROPIC_MODEL for Messages');

    if (this.structuredOutput || reasoningEffort) {
      this.outputConfig = {};
      if (reasoningEffort) this.outputConfig.effort = reasoningEffort;
      if (this.structuredOutput) {
        this.outputConfig.format = {
          type: 'json_schema',
          schema: {
            type: 'object',
            properties: { translations: { type: 'array', items: { type: 'string' } } },
            required: ['translations'],
            additionalProperties: false,
          },
        };
      }
    }
    this.maxTokens = config.maxCompletionTokens ?? 8192;
    // The SDK adds /v1/messages, including the version segment.
    const url = config.baseUrl || process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
    this.client = new Anthropic({
      apiKey,
      defaultHeaders: config.headers,
      baseURL: url.replace(/\/+$/, '').replace(/\/v1$/, ''),
      timeout: config.timeout ?? 120000,
    });
  }

  private buildRequest({
    system,
    input,
  }: TranslationPrompt): Anthropic.Messages.MessageCreateParamsNonStreaming {
    return {
      model: this.model,
      system,
      messages: [{ role: 'user', content: input }],
      max_tokens: this.maxTokens,
      output_config: this.outputConfig,
    };
  }

  private checkStop(reason: string | null): void {
    if (reason !== 'end_turn') {
      throw new Error(`Messages translation did not complete (stop_reason: ${reason})`);
    }
  }

  protected async requestText(prompt: TranslationPrompt, signal?: AbortSignal): Promise<string> {
    const message = await this.client.messages.create(this.buildRequest(prompt), { signal });
    this.checkStop(message.stop_reason);
    return message.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('');
  }

  protected async *streamText(
    prompt: TranslationPrompt,
    signal?: AbortSignal,
  ): AsyncGenerator<string> {
    const stream = await this.client.messages.create(
      { ...this.buildRequest(prompt), stream: true },
      { signal },
    );
    let stopReason: string | null = null;
    for await (const event of stream) {
      switch (event.type) {
        case 'content_block_start':
          if (event.content_block.type === 'text' && event.content_block.text)
            yield event.content_block.text;
          break;
        case 'content_block_delta':
          if (event.delta.type === 'text_delta') yield event.delta.text;
          break;
        case 'message_delta':
          if (event.delta.stop_reason) stopReason = event.delta.stop_reason;
          break;
        case 'message_stop':
          this.checkStop(stopReason);
          return;
      }
    }
    signal?.throwIfAborted();
    throw new Error('Incomplete Messages stream: missing message_stop');
  }
}
