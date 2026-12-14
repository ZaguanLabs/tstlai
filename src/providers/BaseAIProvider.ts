import type {
  AIProvider,
  AIProviderConfig,
  TranslationRequestOptions,
  TranslationStyle,
} from '../types';
import { buildSystemPrompt } from './translationPrompt';
import { TranslationStreamParser } from './TranslationStreamParser';

export interface TranslationPrompt {
  system: string;
  input: string;
}

/** Built-in providers supply text only. Prompting, validation and progressive parsing are shared. */
export abstract class BaseAIProvider implements AIProvider {
  protected readonly structuredOutput: boolean;

  constructor(
    protected readonly model: string,
    config: Pick<AIProviderConfig, 'structuredOutput' | 'maxCompletionTokens'>,
  ) {
    const { maxCompletionTokens } = config;
    this.structuredOutput = config.structuredOutput !== false;
    if (
      maxCompletionTokens !== undefined &&
      (!Number.isSafeInteger(maxCompletionTokens) || maxCompletionTokens <= 0)
    ) {
      throw new Error('maxCompletionTokens must be a positive integer');
    }
  }

  protected abstract requestText(prompt: TranslationPrompt, signal?: AbortSignal): Promise<string>;
  protected abstract streamText(
    prompt: TranslationPrompt,
    signal?: AbortSignal,
  ): AsyncIterable<string>;

  private parseTranslations(content: string, expectedCount: number): string[] {
    const parsed: unknown = JSON.parse(content);
    // Retain support for legacy array responses and objects with a differently named array.
    const translations = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object'
        ? 'translations' in parsed
          ? parsed.translations
          : Object.values(parsed).find(Array.isArray)
        : undefined;

    if (!Array.isArray(translations) || !translations.every((value) => typeof value === 'string')) {
      throw new Error('Invalid translation response: expected an array of strings');
    }
    if (translations.length !== expectedCount) {
      throw new Error(
        `Incomplete translation response: expected ${expectedCount} translations, received ${translations.length}`,
      );
    }
    return translations;
  }

  async translate(
    texts: string[],
    targetLang: string,
    excludedTerms?: string[],
    context?: string,
    glossary?: Record<string, string>,
    style?: TranslationStyle,
    options: TranslationRequestOptions = {},
  ): Promise<string[]> {
    const system = buildSystemPrompt(targetLang, context, excludedTerms, glossary, style);
    const content = await this.requestText(
      { system, input: JSON.stringify(texts) },
      options.signal,
    );
    options.signal?.throwIfAborted();
    return this.parseTranslations(content, texts.length);
  }

  async *translateStream(
    texts: string[],
    targetLang: string,
    excludedTerms?: string[],
    context?: string,
    glossary?: Record<string, string>,
    style?: TranslationStyle,
    options: TranslationRequestOptions = {},
  ): AsyncGenerator<{ index: number; translation: string }> {
    const system = buildSystemPrompt(targetLang, context, excludedTerms, glossary, style);
    const parser = new TranslationStreamParser(texts.length);
    let fullContent = '';
    for await (const content of this.streamText(
      { system, input: JSON.stringify(texts) },
      options.signal,
    )) {
      options.signal?.throwIfAborted();
      fullContent += content;
      yield* parser.push(content);
    }
    options.signal?.throwIfAborted();
    const translations = this.parseTranslations(fullContent, texts.length);
    // Legacy envelopes with a different array name must be validated before any output.
    if (parser.emittedCount === 0) {
      for (const [index, translation] of translations.entries()) yield { index, translation };
    } else if (parser.emittedCount !== texts.length) {
      throw new Error(
        `Incomplete translation stream: expected ${texts.length} translations, received ${parser.emittedCount}`,
      );
    }
  }

  supportsStreaming(): boolean {
    return true;
  }

  getModelInfo(): { name: string; capabilities: string[] } {
    return {
      name: this.model,
      capabilities: [
        'text-generation',
        'translation',
        ...(this.structuredOutput ? ['json-mode'] : []),
        'streaming',
      ],
    };
  }
}
