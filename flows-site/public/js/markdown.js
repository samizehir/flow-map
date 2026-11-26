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

/** Returns a DocumentFragment that is safe to append. */
export function renderMarkdown(source) {
  const html = marked.parse(String(source || ''));
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR: ['href', 'title', 'rel', 'target', 'referrerpolicy'],
    ALLOW_DATA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  });
}
