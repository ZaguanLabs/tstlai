import * as crypto from 'crypto';
import { Tstlai } from '../core/Tstlai';
import { abortError } from '../core/TranslationPipeline';
import { preserveWhitespace, stripContextMarkers } from '../core/text';

/** Default limits for route handlers */
const DEFAULT_LIMITS = {
  maxTexts: 100,
  maxTotalChars: 100000,
};

const SSE_KEEP_ALIVE_MS = 5000;

/** Options for route handler security */
export interface RouteHandlerOptions {
  /** Maximum number of texts per request (default: 100) */
  maxTexts?: number;
  /** Maximum total characters across all texts (default: 100000) */
  maxTotalChars?: number;
  /** Disable all built-in limits (not recommended) */
  disableLimits?: boolean;
}

let securityWarningShown = false;

function showSecurityWarning(): void {
  if (securityWarningShown) return;
  if (process.env.NODE_ENV !== 'production') return;

  securityWarningShown = true;
  console.warn(
    '\n⚠️  [tstlai] Security Warning: Translation endpoint is publicly accessible.\n' +
      '   Add rate limiting and origin validation for production use.\n' +
      '   See: https://github.com/ZaguanLabs/tstlai/blob/main/docs/guides/security.md\n',
  );
}

function validateRequestLimits(
  texts: string[],
  options: RouteHandlerOptions,
): { valid: boolean; error?: string } {
  if (options.disableLimits) {
    return { valid: true };
  }

  const maxTexts = options.maxTexts ?? DEFAULT_LIMITS.maxTexts;
  const maxTotalChars = options.maxTotalChars ?? DEFAULT_LIMITS.maxTotalChars;

  if (texts.length > maxTexts) {
    return { valid: false, error: `Too many texts: ${texts.length} exceeds limit of ${maxTexts}` };
  }

  const totalChars = texts.reduce((sum, t) => sum + (t?.length || 0), 0);
  if (totalChars > maxTotalChars) {
    return {
      valid: false,
      error: `Request too large: ${totalChars} chars exceeds limit of ${maxTotalChars}`,
    };
  }

  return { valid: true };
}

/**
 * Pre-translate all page strings in a single batch call.
 * Returns a synchronous `t()` function for instant rendering.
 *
 * @example
 * ```tsx
 * // src/app/[locale]/page.tsx
 * import { getTranslator } from '@/lib/translator';
 * import { createPageTranslations } from 'tstlai/next';
 *
 * export default async function Page({ params }) {
 *   const { locale } = await params;
 *   const t = await createPageTranslations(getTranslator(locale), [
 *     'Welcome to our site',
 *     'This is paragraph one.',
 *     'This is paragraph two.',
 *   ]);
 *
 *   return (
 *     <div>
 *       <h1>{t('Welcome to our site')}</h1>
 *       <p>{t('This is paragraph one.')}</p>
 *       <p>{t('This is paragraph two.')}</p>
 *     </div>
 *   );
 * }
 * ```
 */
export const createPageTranslations = async (
  translator: Tstlai,
  strings: string[],
): Promise<(key: string) => string> => {
  // Bypass translation when target language matches source language
  if (translator.isSourceLang()) {
    return (key: string): string => key.trim();
  }

  // Generate hashes and batch translate
  const items = strings.map((text) => ({
    text: text.trim(),
    hash: crypto.createHash('sha256').update(text.trim()).digest('hex'),
  }));

  const { translations } = await translator.translateBatch(items);

  // Build lookup map: source text -> translated text
  const lookup = new Map<string, string>();
  items.forEach((item) => {
    const translated = translations.get(item.hash) ?? item.text;
    lookup.set(item.text, translated);
  });

  // Return synchronous lookup function
  return (key: string): string => {
    const trimmed = key.trim();
    return lookup.get(trimmed) ?? trimmed;
  };
};

function createHandler(translator: Tstlai, options: RouteHandlerOptions, stream: boolean) {
  return async (req: Request): Promise<Response> => {
    showSecurityWarning();
    try {
      const { texts, targetLang } = (await req.json().catch(() => null)) ?? {};
      if (
        !Array.isArray(texts) ||
        texts.some((text) => typeof text !== 'string') ||
        (targetLang !== undefined && (typeof targetLang !== 'string' || !targetLang.trim()))
      ) {
        return Response.json({ error: 'Invalid request body' }, { status: 400 });
      }

      const validation = validateRequestLimits(texts, options);
      if (!validation.valid) return Response.json({ error: validation.error }, { status: 400 });

      const items = texts.map((text: string) => ({
        text,
        hash: crypto.createHash('sha256').update(text.trim()).digest('hex'),
      }));

      if (stream && !translator.isSourceLang(targetLang)) {
        const provider = translator.getProvider();
        if (
          typeof provider.translateStream === 'function' &&
          (provider.supportsStreaming?.() ?? true)
        ) {
          return streamResponse(translator, items, targetLang, req.signal);
        }
      }

      // Keep the JSON contract for source-locale requests and batch-only providers.
      const { translations, status, error } = await translator.translateBatch(items, targetLang, {
        signal: req.signal,
      });
      return Response.json({
        translations: items.map((item) =>
          preserveWhitespace(
            item.text,
            translations.get(item.hash) ?? stripContextMarkers(item.text),
          ),
        ),
        status,
        ...(error
          ? {
              error: 'Translation failed',
              failedIndices: items.flatMap((item, index) =>
                translations.has(item.hash) ? [] : [index],
              ),
            }
          : {}),
      });
    } catch (error) {
      if (!req.signal.aborted) console.error('[Tstlai] Route Handler Error:', error);
      return Response.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  };
}

function streamResponse(
  translator: Tstlai,
  items: { text: string; hash: string }[],
  targetLang: string | undefined,
  signal: AbortSignal,
): Response {
  const encoder = new TextEncoder();
  const cancellation = new AbortController();
  const iterator = translator.translateBatchStream(items, targetLang, {
    signal: cancellation.signal,
  });
  let finished = false;
  let streamController: ReadableStreamDefaultController<Uint8Array>;
  const cleanup = () => signal.removeEventListener('abort', abort);
  const abort = () => {
    if (finished) return;
    finished = true;
    cancellation.abort();
    cleanup();
    streamController.error(abortError());
    void iterator.return(undefined).catch(() => {});
  };
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      streamController = controller;
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) abort();
    },
    async pull(controller) {
      if (finished) return;
      // Next.js can hold response headers until the first write. Keep idle
      // connections open without inventing a translation or advancing the iterator.
      const keepAlive = setInterval(() => {
        if (!finished && (controller.desiredSize ?? 0) > 0) {
          controller.enqueue(encoder.encode(': keep-alive\n\n'));
        }
      }, SSE_KEEP_ALIVE_MS);
      keepAlive.unref?.();
      try {
        const result = await iterator.next();
        if (finished) return;
        if (result.done) {
          finished = true;
          cleanup();
          controller.enqueue(encoder.encode('data: [DONE]\n\n'));
          controller.close();
        } else {
          const { index, translation } = result.value;
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({
                index,
                translation: preserveWhitespace(items[index].text, translation),
              })}\n\n`,
            ),
          );
        }
      } catch {
        if (finished) return;
        finished = true;
        cleanup();
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ error: 'Translation failed' })}\n\n`),
        );
        controller.close();
      } finally {
        clearInterval(keepAlive);
      }
    },
    async cancel() {
      finished = true;
      cancellation.abort();
      cleanup();
      await iterator.return(undefined);
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  });
}

/**
 * Creates a Route Handler for Next.js App Router.
 * Uses standard Response API (no Next.js imports required).
 *
 * @param translator - Tstlai instance
 * @param options - Optional security limits (maxTexts, maxTotalChars, disableLimits)
 *
 * @example
 * ```typescript
 * // Basic usage with default limits
 * export const POST = createNextRouteHandler(translator);
 *
 * // Custom limits
 * export const POST = createNextRouteHandler(translator, { maxTexts: 50 });
 * ```
 */
export const createNextRouteHandler = (translator: Tstlai, options: RouteHandlerOptions = {}) =>
  createHandler(translator, options, false);

/** Standard Fetch API handler for POST requests from browser clients. */
export const createStreamingRouteHandler = (
  translator: Tstlai,
  options: RouteHandlerOptions = {},
) => createHandler(translator, options, true);

/**
 * Creates a Streaming Route Handler for Next.js App Router.
 * Streams translations as Server-Sent Events (SSE) for progressive updates.
 *
 * @param translator - Tstlai instance
 * @param options - Optional security limits (maxTexts, maxTotalChars, disableLimits)
 *
 * @example
 * ```typescript
 * // src/app/api/tstlai/stream/route.ts
 * import { createNextStreamingRouteHandler } from 'tstlai/next';
 * import { getTranslator } from '@/lib/translator';
 *
 * export const POST = createNextStreamingRouteHandler(getTranslator());
 * ```
 */
export const createNextStreamingRouteHandler = createStreamingRouteHandler;
