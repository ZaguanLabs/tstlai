import { parse, HTMLElement, Node, TextNode } from 'node-html-parser';
import * as crypto from 'crypto';
import { preserveWhitespace } from './text';

export interface TextNodeRef {
  id: string;
  text: string;
  hash: string;
  node: Node;
  doctype?: string;
}

export class HTMLProcessor {
  // Tags to ignore during translation
  private static IGNORED_TAGS = new Set(['script', 'style', 'code', 'pre', 'textarea']);

  parse(html: string): HTMLElement {
    return parse(html, { comment: true });
  }

  extractTextNodes(root: HTMLElement): TextNodeRef[] {
    const textNodes: TextNodeRef[] = [];

    const walk = (node: Node) => {
      if (node.nodeType === 1) {
        const element = node as HTMLElement;
        if (
          (element.tagName && HTMLProcessor.IGNORED_TAGS.has(element.tagName.toLowerCase())) ||
          element.hasAttribute('data-no-translate') ||
          element.getAttribute('translate')?.toLowerCase() === 'no' ||
          element.classList.contains('notranslate')
        )
          return;
      }

      if (node.nodeType === 3) {
        // The parser groups a document declaration and adjacent prose into one text node.
        const doctype =
          node.parentNode === root ? node.rawText.match(/^\s*<!doctype\s[^>]*>/i)?.[0] : undefined;
        const source = doctype ? new TextNode(node.rawText.slice(doctype.length)).text : node.text;
        const text = source.trim();
        if (text) {
          const hash = crypto.createHash('sha256').update(text).digest('hex');

          textNodes.push({
            id: Math.random().toString(36).substring(7),
            text: source,
            doctype,
            hash,
            node,
          });
        }
      }

      // Recurse
      node.childNodes.forEach(walk);
    };

    walk(root);
    return textNodes;
  }

  applyTranslations(textNodes: TextNodeRef[], translations: Map<string, string>): void {
    textNodes.forEach((ref) => {
      const translatedText = translations.get(ref.hash);
      if (translatedText !== undefined) {
        ref.node.textContent = preserveWhitespace(ref.text, translatedText);
        if (ref.doctype) ref.node.rawText = ref.doctype + ref.node.rawText;
      }
    });
  }

  setPageAttributes(root: HTMLElement, lang: string, dir: 'ltr' | 'rtl'): void {
    const element = root.querySelector('html') ?? (root.tagName ? root : null);
    if (!element) return;
    element.setAttribute('lang', lang);
    element.setAttribute('dir', dir);
  }
}
