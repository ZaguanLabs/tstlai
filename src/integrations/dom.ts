import { preserveWhitespace, stripContextMarkers } from '../core/text';

export const DEFAULT_IGNORED_TAGS = [
  'SCRIPT',
  'STYLE',
  'CODE',
  'PRE',
  'TEXTAREA',
  'INPUT',
  'SELECT',
  'NOSCRIPT',
];
export const DEFAULT_IGNORED_CLASSES = ['notranslate'];

export interface DomOptions {
  /** Element names to skip, including their descendants. */
  ignoredTags?: string[];
  /** CSS class names to skip, including their descendants. */
  ignoredClasses?: string[];
}

interface DomItem {
  node: Node;
  source: string;
  rendered: string;
  text: string;
  locale?: string;
  attempts: number;
  complete: boolean;
}

function requestText(source: string): string {
  // Convert the inline shorthand into the hint format understood by the provider.
  const context = source.match(/\$ctx:([^\s]+)/)?.[1];
  return context
    ? `${stripContextMarkers(source).trim()} {{__ctx__:${context.replace(/_/g, ' ')}}}`
    : source.trim();
}

/** Keep original text across locale changes without retaining removed DOM subtrees. */
export class DomTranslations {
  private records = new WeakMap<Node, DomItem>();

  isOwnWrite(node: Node): boolean {
    return this.records.get(node)?.rendered === node.textContent;
  }

  collect(
    roots: Set<Node>,
    locale: string | undefined,
    { ignoredTags = DEFAULT_IGNORED_TAGS, ignoredClasses = DEFAULT_IGNORED_CLASSES }: DomOptions,
    maxRetries?: number,
  ) {
    const tags = new Set(ignoredTags.map((tag) => tag.toUpperCase()));
    const ignored = (element: Element) =>
      tags.has(element.tagName.toUpperCase()) ||
      element.hasAttribute('data-no-translate') ||
      element.getAttribute('translate')?.toLowerCase() === 'no' ||
      ignoredClasses.some((cls) => element.classList.contains(cls));
    const excluded = (node: Node, skipOverlappingRoots = false) => {
      for (let parent = node.parentElement; parent; parent = parent.parentElement) {
        if ((skipOverlappingRoots && roots.has(parent)) || ignored(parent)) return true;
      }
      return false;
    };

    const items: DomItem[] = [];
    const walk = (node: Node) => {
      if (node.nodeType === 1 && ignored(node as Element)) return;
      if (node.nodeType !== 3) {
        node.childNodes.forEach(walk);
        return;
      }

      const current = node.textContent || '';
      const previous = this.records.get(node);
      const unchanged = previous?.rendered === current;
      const source = unchanged ? previous.source : current;
      // Observed pages only retry unfinished nodes. Explicit page calls can replay a stream.
      const retry = maxRetries !== undefined && unchanged && previous.locale === locale;
      if (retry && (previous.complete || previous.attempts > maxRetries)) return;

      const rendered = retry ? current : preserveWhitespace(source, stripContextMarkers(source));
      const item = {
        node,
        source,
        rendered,
        locale,
        text: requestText(source),
        attempts: retry ? previous.attempts : 0,
        complete: false,
      };
      this.records.set(node, item);
      if (rendered !== current) node.textContent = rendered;
      const visible = rendered.trim();
      // Single-character words are common in some scripts. Skip bare separators and numbers.
      if ((visible.length > 1 || /\p{L}/u.test(visible)) && !/^\d+$/.test(visible))
        items.push(item);
    };
    for (const root of roots) {
      if (root.isConnected && !excluded(root, true)) walk(root);
    }

    const apply = (index: number, translation: string) => {
      const item = items[index];
      const { node, source } = item;
      // Another scan, an app edit or a move to an excluded subtree supersedes this request.
      if (
        !node.isConnected ||
        this.records.get(node) !== item ||
        node.textContent !== item.rendered ||
        excluded(node)
      )
        return;
      item.rendered = preserveWhitespace(source, stripContextMarkers(translation));
      if (node.textContent !== item.rendered) node.textContent = item.rendered;
    };
    return { items, apply };
  }
}
