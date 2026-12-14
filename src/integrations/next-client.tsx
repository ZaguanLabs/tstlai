'use client';

export { AutoTranslate } from './react-auto-translate';
export type { AutoTranslateProps } from './react-auto-translate';

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  Suspense,
  type ReactNode,
} from 'react';
import { requestTranslations, type ClientRequestLimits } from './client-transport';
import { flattenMessages, getMessage, setMessage } from './messages';
import { normalizeLocaleCode } from '../languages';
import { stripContextMarkers } from '../core/text';

interface TranslationStatus {
  isTranslating: boolean;
  progress: number; // 0-100
  error: Error | null;
}

interface TstlaiContextType {
  locale: string;
  messages: Record<string, any>;
  status: TranslationStatus;
}

const ready: TranslationStatus = Object.freeze({
  isTranslating: false,
  progress: 100,
  error: null,
});
const loading: TranslationStatus = Object.freeze({ isTranslating: true, progress: 0, error: null });

const TstlaiContext = createContext<TstlaiContextType | null>(null);

export interface TstlaiProviderProps {
  children: ReactNode;
  locale: string;
  initialMessages: Record<string, any>;
}

export interface TstlaiSuspenseProviderProps {
  children: ReactNode;
  locale: string;
  fallbackLocale?: string;
  fallbackMessages: Record<string, any>;
  translatedMessages: PromiseLike<Record<string, any>> | Record<string, any>;
}

/**
 * Client-side provider to hydrate translations.
 * Place this in your root layout or page wrapper.
 */
export const TstlaiProvider = ({ children, locale, initialMessages }: TstlaiProviderProps) => {
  return (
    <TstlaiContext.Provider value={{ locale, messages: initialMessages, status: ready }}>
      {children}
    </TstlaiContext.Provider>
  );
};

/**
 * Cache for promise status tracking (React Suspense pattern)
 */
const promiseCache = new WeakMap<
  PromiseLike<Record<string, any>>,
  { status: 'pending' | 'fulfilled' | 'rejected'; result?: Record<string, any>; error?: Error }
>();

/**
 * Use a promise with React Suspense (throws if pending)
 */
function readMessages(
  input: TstlaiSuspenseProviderProps['translatedMessages'],
): Record<string, any> {
  // The next-intl adapter returns a lazy thenable, and promises can cross realms.
  if (typeof input.then !== 'function') return input;
  const promise = input as PromiseLike<Record<string, any>>;

  // Check cache
  let cached = promiseCache.get(promise);

  if (!cached) {
    // First time seeing this promise - start tracking
    cached = { status: 'pending' };
    promiseCache.set(promise, cached);

    promise.then(
      (result) => {
        cached!.status = 'fulfilled';
        cached!.result = result;
      },
      (error) => {
        cached!.status = 'rejected';
        cached!.error = error instanceof Error ? error : new Error(String(error));
      },
    );
  }

  // Handle based on status
  if (cached.status === 'pending') {
    throw promise; // Triggers Suspense
  }

  if (cached.status === 'rejected') {
    throw cached.error;
  }

  return cached.result!;
}

/**
 * Internal component that resolves the translated messages promise.
 * Uses React Suspense pattern - throws promise to trigger Suspense boundary.
 */
function TranslatedContent({
  children,
  locale,
  translatedMessages,
}: Pick<TstlaiSuspenseProviderProps, 'children' | 'locale' | 'translatedMessages'>) {
  const messages = readMessages(translatedMessages);
  return (
    <TstlaiContext.Provider value={{ locale, messages, status: ready }}>
      {children}
    </TstlaiContext.Provider>
  );
}

/**
 * Suspense-enabled provider that shows fallback content immediately
 * and swaps in translations when ready.
 *
 * @example
 * ```tsx
 * // layout.tsx
 * import { TstlaiSuspenseProvider } from 'tstlai/client';
 * import enMessages from '@/messages/en.json';
 *
 * export default async function Layout({ children, params }) {
 *   const { locale } = await params;
 *   const translatedMessages = translateMessages(enMessages, locale);
 *
 *   return (
 *     <TstlaiSuspenseProvider
 *       locale={locale}
 *       fallbackLocale="en"
 *       fallbackMessages={enMessages}
 *       translatedMessages={translatedMessages}
 *     >
 *       {children}
 *     </TstlaiSuspenseProvider>
 *   );
 * }
 * ```
 */
export const TstlaiSuspenseProvider = ({
  children,
  locale,
  fallbackLocale = 'en',
  fallbackMessages,
  translatedMessages,
}: TstlaiSuspenseProviderProps) => {
  const isSource = normalizeLocaleCode(locale) === normalizeLocaleCode(fallbackLocale);
  const fallback = (
    <TstlaiContext.Provider
      value={{ locale, messages: fallbackMessages, status: isSource ? ready : loading }}
    >
      {children}
    </TstlaiContext.Provider>
  );
  if (isSource) return fallback;

  return (
    <Suspense fallback={fallback}>
      <TranslatedContent locale={locale} translatedMessages={translatedMessages}>
        {children}
      </TranslatedContent>
    </Suspense>
  );
};

/**
 * Hook to use translations in Client Components.
 * Requires TstlaiProvider up the tree.
 *
 * @param namespace - Optional namespace prefix for keys (e.g., 'header')
 */
export const useTranslations = (namespace?: string) => {
  const context = useContext(TstlaiContext);
  if (!context) {
    throw new Error('useTranslations must be used within a TstlaiProvider');
  }

  const { messages } = context;

  // If namespace provided, get that section of messages
  const scopedMessages = namespace ? getMessage(messages, namespace) || {} : messages;

  return (key: string) => {
    const value = getMessage(scopedMessages, key);
    return value !== undefined ? value : key;
  };
};

/**
 * Hook to get the current translation status.
 * Useful for showing loading indicators.
 *
 * @example
 * ```tsx
 * function TranslationIndicator() {
 *   const { isTranslating, progress } = useTranslationStatus();
 *
 *   if (!isTranslating) return null;
 *
 *   return (
 *     <div className="fixed bottom-4 right-4 bg-blue-500 text-white px-3 py-1 rounded">
 *       Translating... {progress}%
 *     </div>
 *   );
 * }
 * ```
 */
export const useTranslationStatus = (): TranslationStatus => {
  const context = useContext(TstlaiContext);
  if (!context) {
    throw new Error('useTranslationStatus must be used within a TstlaiProvider');
  }
  return context.status;
};

/**
 * Hook to get the current locale.
 */
export const useLocale = (): string => {
  const context = useContext(TstlaiContext);
  if (!context) {
    throw new Error('useLocale must be used within a TstlaiProvider');
  }
  return context.locale;
};

export interface TstlaiStreamingProviderProps extends ClientRequestLimits {
  children: ReactNode;
  locale: string;
  sourceLocale?: string;
  sourceMessages: Record<string, any>;
  /** Streaming API endpoint (default: /api/tstlai/stream) */
  streamEndpoint?: string;
  /** Buffer time in ms before first update (default: 0) */
  streamBuffer?: number;
}

/**
 * Streaming provider that renders English immediately and progressively
 * updates with translations as they stream in.
 *
 * @example
 * ```tsx
 * // layout.tsx
 * import { TstlaiStreamingProvider } from 'tstlai/client';
 * import enMessages from '@/messages/en.json';
 *
 * export default async function Layout({ children, params }) {
 *   const { locale } = await params;
 *
 *   return (
 *     <TstlaiStreamingProvider
 *       locale={locale}
 *       sourceLocale="en"
 *       sourceMessages={enMessages}
 *       streamEndpoint="/api/tstlai/stream"
 *     >
 *       {children}
 *     </TstlaiStreamingProvider>
 *   );
 * }
 * ```
 */
export const TstlaiStreamingProvider = ({
  children,
  locale,
  sourceLocale = 'en',
  sourceMessages,
  streamEndpoint = '/api/tstlai/stream',
  streamBuffer = 0,
  maxTexts = 100,
  maxTotalChars = 100000,
}: TstlaiStreamingProviderProps) => {
  // Tie each snapshot to its source and locale. A prop change shows the new
  // source immediately, even before React cleans up the previous effect.
  const request = useMemo(
    () => ({
      locale,
      sourceMessages,
      streamEndpoint,
      streamBuffer,
      maxTexts,
      maxTotalChars,
      items:
        normalizeLocaleCode(locale) === normalizeLocaleCode(sourceLocale)
          ? []
          : flattenMessages(sourceMessages),
    }),
    [locale, sourceLocale, sourceMessages, streamEndpoint, streamBuffer, maxTexts, maxTotalChars],
  );
  const [snapshot, setSnapshot] = useState<{
    request: typeof request;
    messages: Record<string, any>;
    status: TranslationStatus;
  }>();

  useEffect(() => {
    const { items, sourceMessages, streamEndpoint, locale, streamBuffer, maxTexts, maxTotalChars } =
      request;
    const total = items.length;
    if (!total) return;

    const abort = new AbortController();
    let messages = sourceMessages;
    let buffering = streamBuffer > 0;
    let completed = 0;
    const pending = new Map<number, string>();
    const progress = () => Math.min(99, Math.round((completed / total) * 100));
    const publish = (
      status: TranslationStatus = { isTranslating: true, progress: progress(), error: null },
    ) => {
      if (abort.signal.aborted) return;
      if ((!buffering || !status.isTranslating) && pending.size) {
        messages = { ...messages };
        for (const [index, text] of pending) setMessage(messages, items[index].path, text, true);
        pending.clear();
      }
      setSnapshot({ request, messages, status });
    };
    const timer = buffering
      ? setTimeout(() => {
          buffering = false;
          if (pending.size) publish();
        }, streamBuffer)
      : undefined;
    void (async () => {
      try {
        await requestTranslations({
          endpoint: streamEndpoint,
          texts: items.map((item) => item.text),
          targetLang: locale,
          signal: abort.signal,
          maxTexts,
          maxTotalChars,
          onTranslation(index, translation) {
            pending.set(index, stripContextMarkers(translation));
            completed++;
            publish();
          },
        });
        // Only a valid terminal event confirms the last result.
        publish(ready);
      } catch (error) {
        publish({
          isTranslating: false,
          progress: progress(),
          error: error instanceof Error ? error : new Error(String(error)),
        });
      } finally {
        clearTimeout(timer);
      }
    })();
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [request]);

  const { messages, status } =
    snapshot?.request === request
      ? snapshot
      : { messages: sourceMessages, status: request.items.length ? loading : ready };
  return (
    <TstlaiContext.Provider value={{ locale, messages, status }}>{children}</TstlaiContext.Provider>
  );
};
