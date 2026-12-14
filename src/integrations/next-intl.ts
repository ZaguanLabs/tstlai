import * as crypto from 'crypto';
import { Tstlai } from '../core/Tstlai';
import { TranslationRequestOptions } from '../types';
import { preserveWhitespace, stripContextMarkers } from '../core/text';
import { flattenMessages, getMessage, setMessage } from './messages';

function messageItems(messages: Record<string, any>) {
  return flattenMessages(messages).map(({ path, text }) => ({
    path,
    text,
    hash: crypto.createHash('sha256').update(text.trim()).digest('hex'),
  }));
}

async function batchMessages(
  translator: Tstlai,
  source: Record<string, any>,
  items: ReturnType<typeof messageItems>,
  locale: string,
  options: TranslationRequestOptions,
) {
  const { translations } = await translator.translateBatch(items, locale, options);
  const result = JSON.parse(JSON.stringify(source));
  for (const { path, text, hash } of items) {
    setMessage(
      result,
      path,
      preserveWhitespace(text, translations.get(hash) ?? stripContextMarkers(text)),
    );
  }
  return result;
}

export const createNextIntlAdapter = (translator: Tstlai, sourceMessages: Record<string, any>) => {
  const getMessages = (locale: string, options: TranslationRequestOptions = {}) =>
    batchMessages(translator, sourceMessages, messageItems(sourceMessages), locale, options);

  return {
    /** Async replacement for next-intl's getTranslations. */
    getTranslations: async (locale: string, options: TranslationRequestOptions = {}) => {
      const messages = await getMessages(locale, options);
      const t = (key: string) => {
        const value = getMessage(messages, key);
        return value === undefined ? key : value;
      };
      return Object.assign(t, { messages });
    },
    getMessages,
    unstable_setRequestLocale: (_locale: string) => {
      // noop
    },
  };
};

/**
 * Create a streaming adapter for next-intl that yields partial message objects
 * as translations complete. Designed for React 19 Suspense streaming SSR.
 *
 * @example
 * ```tsx
 * // src/lib/translator.ts
 * import { createStreamingNextIntlAdapter } from 'tstlai/integrations/next-intl';
 * const adapter = createStreamingNextIntlAdapter(translator, enMessages);
 * export const getStreamingMessages = adapter.getStreamingMessages;
 *
 * // src/app/[locale]/layout.tsx
 * import { TstlaiSuspenseProvider } from 'tstlai/client';
 * import { getStreamingMessages } from '@/lib/translator';
 *
 * export default async function Layout({ children, params }) {
 *   const { locale } = await params;
 *   const messagesPromise = getStreamingMessages(locale);
 *
 *   return (
 *     <TstlaiSuspenseProvider
 *       locale={locale}
 *       fallbackMessages={enMessages}
 *       translatedMessages={messagesPromise}
 *     >
 *       {children}
 *     </TstlaiSuspenseProvider>
 *   );
 * }
 * ```
 */
export const createStreamingNextIntlAdapter = (
  translator: Tstlai,
  sourceMessages: Record<string, any>,
) => {
  const flatMessages = messageItems(sourceMessages);
  const apply = (result: Record<string, any>, index: number, translation: string) => {
    const { path, text } = flatMessages[index];
    setMessage(result, path, preserveWhitespace(text, translation));
  };

  const getStreamingMessages = async (
    locale: string,
    options: TranslationRequestOptions = {},
  ): Promise<Record<string, any>> => {
    const provider = translator.getProvider();
    if (!provider.translateStream || !(provider.supportsStreaming?.() ?? true)) {
      return batchMessages(translator, sourceMessages, flatMessages, locale, options);
    }
    const result = JSON.parse(JSON.stringify(sourceMessages));
    for await (const { index, translation } of translator.translateBatchStream(
      flatMessages,
      locale,
      options,
    )) {
      apply(result, index, translation);
    }
    return result;
  };

  return {
    /** Each snapshot owns its nested objects; later updates cannot mutate earlier yields. */
    async *getMessagesStream(
      locale: string,
      options: TranslationRequestOptions = {},
    ): AsyncGenerator<Record<string, any>> {
      const provider = translator.getProvider();
      if (
        translator.isSourceLang(locale) ||
        !provider.translateStream ||
        !(provider.supportsStreaming?.() ?? true)
      ) {
        yield await getStreamingMessages(locale, options);
        return;
      }
      const result = JSON.parse(JSON.stringify(sourceMessages));
      for await (const { index, translation } of translator.translateBatchStream(
        flatMessages,
        locale,
        options,
      )) {
        apply(result, index, translation);
        yield JSON.parse(JSON.stringify(result));
      }
    },

    getStreamingMessages,

    /** Lazy thenable, retaining the existing React Suspense interface. */
    createStreamingPromise: (locale: string, options: TranslationRequestOptions = {}) => {
      let promise: Promise<Record<string, any>> | undefined;
      return {
        then(
          onFulfilled: (value: Record<string, any>) => void,
          onRejected?: (error: Error) => void,
        ) {
          promise ??= getStreamingMessages(locale, options);
          return promise.then(onFulfilled, onRejected);
        },
      };
    },
  };
};
