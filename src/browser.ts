import { requestTranslations, type ClientRequestLimits } from './integrations/client-transport';
import { DomTranslations, type DomOptions } from './integrations/dom';

export interface PageTranslationOptions extends DomOptions, ClientRequestLimits {
  /** Translate this subtree once. Defaults to document.body. */
  root?: Element;
  /** POST endpoint. Defaults to /api/tstlai/stream. */
  endpoint?: string;
  /** Omit to use the server's target language. */
  targetLang?: string;
  signal?: AbortSignal;
  /** Called after each result. Await translatePage to confirm successful completion. */
  onProgress?: (completed: number, total: number) => void;
}

const page = new DomTranslations();

/** Apply complete translations to existing text nodes as they arrive, without React. */
export async function translatePage({
  root = document.body,
  endpoint = '/api/tstlai/stream',
  targetLang,
  signal = new AbortController().signal,
  maxTexts,
  maxTotalChars,
  onProgress,
  ...exclusions
}: PageTranslationOptions = {}): Promise<void> {
  signal.throwIfAborted();
  const { items, apply } = page.collect(new Set([root]), targetLang, exclusions);
  let completed = 0;
  await requestTranslations({
    endpoint,
    texts: items.map((item) => item.text),
    targetLang,
    signal,
    maxTexts,
    maxTotalChars,
    onTranslation(index, translation) {
      if (root.contains(items[index].node)) apply(index, translation);
      onProgress?.(++completed, items.length);
    },
  });
}
