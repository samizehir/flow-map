// Markdown -> sanitised DOM. Raw HTML in posts is shown as text, images are
// not loaded (they would leak readers' IP addresses to other servers), and
// only https:// links survive, opening with rel="noopener nofollow ugc".

import { Marked } from '/vendor/marked.js';
import DOMPurify from '/vendor/purify.js';

const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const marked = new Marked({ gfm: true, breaks: false, async: false });
marked.use({
  renderer: {
    html: (token) => escapeHtml(token.text ?? token.raw),
    image: (token) => escapeHtml(`[image: ${token.text || 'untitled'}]`),
  },
});

const ALLOWED_TAGS = [
  'p', 'br', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'em', 'strong', 'del', 's', 'code', 'pre',
  'blockquote', 'ul', 'ol', 'li', 'a', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'sup', 'sub',
];

DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.nodeName !== 'A') return;
  const href = node.getAttribute('href') || '';
  if (!/^https:\/\//i.test(href)) {
    node.removeAttribute('href');
    return;
  }
  node.setAttribute('rel', 'noopener nofollow ugc');
  node.setAttribute('target', '_blank');
  node.setAttribute('referrerpolicy', 'no-referrer');
});

/**
 * Returns a DocumentFragment that is safe to append. With `citations`
 * ([{ n, title, url, source_id }]), markers like [1] or [2, 3] in the text
 * become links straight to those references.
 */
export function renderMarkdown(source, { citations = [], describe = () => '' } = {}) {
  const html = marked.parse(String(source || ''));
  const fragment = DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ['href', 'title', 'rel', 'target', 'referrerpolicy'],
    ALLOW_DATA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  });
  if (citations.length) linkCitations(fragment, citations, describe);
  return fragment;
}

const MARKER = /\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g;

// Built with DOM calls on already-sanitised text, so nothing here is parsed as HTML.
function linkCitations(root, citations, describe) {
  const byN = new Map(citations.filter((c) => /^https:\/\//.test(c.url)).map((c) => [Number(c.n), c]));
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement?.closest('code, pre, a') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  for (const node of texts) {
    const text = node.nodeValue;
    MARKER.lastIndex = 0;
    if (!MARKER.test(text)) continue;
    MARKER.lastIndex = 0;
    const out = document.createDocumentFragment();
    let last = 0;
    for (const m of text.matchAll(MARKER)) {
      const numbers = m[1].split(',').map((x) => Number(x.trim()));
      if (!numbers.every((n) => byN.has(n))) continue; // leave "[7]" alone if there is no reference 7
      out.append(text.slice(last, m.index));
      const sup = document.createElement('sup');
      sup.className = 'cite';
      numbers.forEach((n, i) => {
        const c = byN.get(n);
        if (i) sup.append(',');
        const a = document.createElement('a');
        a.href = c.url;
        a.textContent = String(n);
        a.title = [c.title, describe(c)].filter(Boolean).join(' · ');
        a.target = '_blank';
        a.rel = 'noopener nofollow ugc';
        a.referrerPolicy = 'no-referrer';
        if (c.source_id) a.dataset.source = c.source_id;
        sup.append(a);
      });
      out.append(sup);
      last = m.index + m[0].length;
    }
    out.append(text.slice(last));
    node.replaceWith(out);
  }
}
