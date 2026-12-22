// The site's own words in the reader's language. Strings are written in
// English in the code and looked up in the Turkish table (i18n-tr.js) when the
// page is in Turkish; anything missing stays in English. A unit test checks
// that every t('…') in the code has a Turkish entry.
//
//   t('Copy link')                          -> 'Bağlantıyı kopyala'
//   t('{n} pieces', { n: 3 })               -> '3 yazı'
//   tn('Signed by {name}.', { name: el })   -> ['… ', el, '…'] (children for h())

import { TR } from './i18n-tr.js';

// (Outside a browser, as in the unit tests, there is no page: English.)
export const lang = globalThis.document?.documentElement.lang === 'tr' ? 'tr' : 'en';
const table = lang === 'tr' ? TR : null;

const fill = (text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : text);

export function t(key, vars) {
  return fill((table && table[key]) || key, vars);
}

/** Like t(), but placeholders may be DOM nodes: returns the pieces, ready to append. */
export function tn(key, vars = {}) {
  const text = (table && table[key]) || key;
  const out = [];
  let last = 0;
  for (const m of text.matchAll(/\{(\w+)\}/g)) {
    out.push(text.slice(last, m.index));
    const v = vars[m[1]];
    out.push(v === undefined ? m[0] : typeof v === 'object' ? v : String(v));
    last = m.index + m[0].length;
  }
  out.push(text.slice(last));
  return out.filter((x) => x !== '');
}

/** The English plural rule; Turkish says "3 yazı" for both, which the table handles. */
export const tp = (n, one, many, vars = {}) => t(n === 1 ? one : many, { n: n.toLocaleString(lang), ...vars });

/** A language's name in the page's language: 'English', 'İngilizce', 'Turkish', 'Türkçe'. */
export const langName = (code) => t(code === 'tr' ? 'Turkish' : 'English');

const MONTHS = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  tr: ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'],
};
/** "2026-11-26" -> "26 Nov 2026" / "26 Kas 2026", independent of the visitor's time zone. */
export function formatDate(ymd) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd || '')) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  return `${d} ${MONTHS[lang][m - 1]} ${y}`;
}

/**
 * Puts a static page's own words into the page's language: its title, the
 * text of every element and the title, aria-label and placeholder attributes,
 * wherever the Turkish table knows them. Run once at start, before any piece's
 * text is on the page.
 */
export function translatePage(root = document) {
  if (!table) return;
  if (root === document) {
    document.title = t(document.title);
    const desc = document.querySelector('meta[name="description"]');
    if (desc) desc.content = t(desc.content);
  }
  const base = root === document ? document.body : root;
  const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    if (node.parentElement?.closest('script, style, [data-no-i18n]')) continue;
    const raw = node.nodeValue;
    const key = raw.trim();
    if (key && table[key]) node.nodeValue = raw.replace(key, table[key]);
  }
  for (const el of base.querySelectorAll('[title], [aria-label], [placeholder]')) {
    for (const attr of ['title', 'aria-label', 'placeholder']) {
      const v = el.getAttribute(attr);
      if (v && table[v]) el.setAttribute(attr, table[v]);
    }
  }
}
