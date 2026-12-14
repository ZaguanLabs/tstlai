'use client';

import { useEffect, useState } from 'react';
import { requestTranslations, type ClientRequestLimits } from './client-transport';
import {
  DEFAULT_IGNORED_CLASSES,
  DEFAULT_IGNORED_TAGS,
  DomTranslations,
  type DomOptions,
} from './dom';

export interface AutoTranslateProps extends ClientRequestLimits, DomOptions {
  /** Automatic retries after failed requests (default: 2). */
  maxRetries?: number;
  onError?: (error: Error) => void;
  /** API endpoint for translations (default: /api/tstlai/translate) */
  endpoint?: string;
  /** Streaming API endpoint (default: /api/tstlai/stream) */
  streamEndpoint?: string;
  /** Target language code */
  targetLang?: string;
  /** Enable streaming mode for progressive translation updates */
  stream?: boolean;
  /** Buffer time in ms before first stream update (default: 0) */
  streamBuffer?: number;
}

export const AutoTranslate = ({
  endpoint = '/api/tstlai/translate',
  streamEndpoint = '/api/tstlai/stream',
  targetLang,
  stream = false,
  streamBuffer = 0,
  ignoredTags = DEFAULT_IGNORED_TAGS,
  ignoredClasses = DEFAULT_IGNORED_CLASSES,
  maxTexts = 100,
  maxTotalChars = 100000,
  maxRetries = 2,
  onError,
}: AutoTranslateProps) => {
  const [dom] = useState(() => new DomTranslations());

  useEffect(() => {
    const abort = new AbortController();
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let debounce: ReturnType<typeof setTimeout> | undefined;
    let idle: number | undefined;
    let running = false;
    let rescan = false;
    const dirtyRoots = new Set<Node>([document.body]);
    const schedule = (callback: () => void, delay: number) => {
      // eslint-disable-next-line @eslint-react/web-api-no-leaked-timeout -- cleanup clears the entire timers set
      const timer = setTimeout(() => {
        timers.delete(timer);
        callback();
      }, delay);
      timers.add(timer);
      return timer;
    };
    const scan = async () => {
      if (abort.signal.aborted) return;
      if (running) {
        rescan = true;
        return;
      }
      running = true;
      const { items, apply: render } = dom.collect(
        dirtyRoots,
        targetLang,
        { ignoredTags, ignoredClasses },
        maxRetries,
      );
      dirtyRoots.clear();
      const updates = new Map<number, string>();
      let buffering = stream && streamBuffer > 0;
      const apply = () => {
        if (abort.signal.aborted) return;
        for (const [index, translation] of updates) render(index, translation);
        updates.clear();
        buffering = false;
      };
      let bufferTimer: ReturnType<typeof setTimeout> | undefined;
      try {
        if (!items.length) return;
        if (buffering) bufferTimer = schedule(apply, streamBuffer);
        await requestTranslations({
          endpoint: stream ? streamEndpoint : endpoint,
          texts: items.map((item) => item.text),
          targetLang,
          signal: abort.signal,
          maxTexts,
          maxTotalChars,
          onTranslation(index, translation) {
            if (buffering) updates.set(index, translation);
            else render(index, translation);
          },
        });
        if (abort.signal.aborted) return;
        apply();
        for (const item of items) {
          item.complete = true;
          item.attempts = 0;
        }
      } catch (error) {
        if (!abort.signal.aborted) {
          apply();
          const failure = error instanceof Error ? error : new Error(String(error));
          console.error('[Tstlai] Auto-translation failed:', failure);
          try {
            onError?.(failure);
          } catch (observerError) {
            console.error(observerError);
          }
          for (const item of items) item.attempts++;
          if (items.some((item) => item.attempts <= maxRetries)) {
            schedule(
              () => {
                for (const item of items) dirtyRoots.add(item.node);
                void scan();
              },
              500 * 2 ** Math.max(0, items[0].attempts - 1),
            );
          }
        }
      } finally {
        if (bufferTimer) {
          clearTimeout(bufferTimer);
          timers.delete(bufferTimer);
        }
        running = false;
        if (rescan && !abort.signal.aborted) {
          rescan = false;
          void scan();
        }
      }
    };
    if (stream) schedule(() => void scan(), 0);
    else if ('requestIdleCallback' in window)
      idle = window.requestIdleCallback(() => void scan(), { timeout: 500 });
    else schedule(() => void scan(), 100);

    const observer = new MutationObserver((mutations) => {
      let changed = false;
      for (const mutation of mutations) {
        if (mutation.type === 'characterData') {
          if (!dom.isOwnWrite(mutation.target)) {
            dirtyRoots.add(mutation.target);
            changed = true;
          }
        } else {
          for (const node of Array.from(mutation.addedNodes)) {
            dirtyRoots.add(node);
            changed = true;
          }
        }
      }
      if (!changed) return;
      if (debounce) {
        clearTimeout(debounce);
        timers.delete(debounce);
      }
      debounce = schedule(() => {
        void scan();
      }, 100);
    });
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
    return () => {
      abort.abort();
      observer.disconnect();
      if (idle !== undefined) window.cancelIdleCallback(idle);
      for (const timer of timers) clearTimeout(timer);
    };
  }, [
    dom,
    endpoint,
    streamEndpoint,
    targetLang,
    stream,
    streamBuffer,
    ignoredTags,
    ignoredClasses,
    maxTexts,
    maxTotalChars,
    maxRetries,
    onError,
  ]);
  return null;
};
