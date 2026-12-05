// Tiny DOM builder. Text always goes in through textContent / text nodes, so
// nothing from the API is ever parsed as HTML.

const SVG_NS = 'http://www.w3.org/2000/svg';

function apply(el, attrs, children) {
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'text') el.textContent = String(value);
    else if (key === 'class') el.setAttribute('class', Array.isArray(value) ? value.filter(Boolean).join(' ') : value);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  append(el, children);
  return el;
}

/** Like Element.append, but skips null/undefined/false (native append would print "null"). */
export function append(el, ...children) {
  for (const child of [children].flat(Infinity)) {
    if (child === undefined || child === null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export const h = (tag, attrs, ...children) => apply(document.createElement(tag), attrs, children);
export const s = (tag, attrs, ...children) => apply(document.createElementNS(SVG_NS, tag), attrs, children);

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

export const $ = (selector, root = document) => root.querySelector(selector);

export const prefersReducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** "2026-11-26" -> "26 Nov 2026", independent of the visitor's time zone. */
export function formatDate(ymd) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd || '')) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d} ${months[m - 1]} ${y}`;
}

/** A pen name with its mark, e.g. "Wren ◆A3P69ZRJ". */
export function byline(article, { tag = 'span' } = {}) {
  return h(
    tag,
    { class: 'byline-name' },
    h('span', { class: 'pen', text: article.pen_name }),
    article.signature ? h('span', { class: 'mark', title: 'Signature: the same mark means the same author', text: ` ◆${article.signature}` }) : null,
  );
}

export function storage(kind) {
  const get = () => {
    try {
      return window[kind];
    } catch {
      return null;
    }
  };
  return {
    get(key) {
      try {
        return get()?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    set(key, value) {
      try {
        get()?.setItem(key, value);
      } catch {
        /* storage blocked: the feature simply isn't remembered */
      }
    },
    remove(key) {
      try {
        get()?.removeItem(key);
      } catch {
        /* ignore */
      }
    },
  };
}
