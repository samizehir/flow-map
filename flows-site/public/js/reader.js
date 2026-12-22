// The reading panel: title, byline, tags, the body, its references, then where to read on.

import { api } from './api.js';
import { h, clear, formatDate, byline } from './dom.js';
import { renderMarkdown } from './markdown.js';
import { describeSource } from './sources.js';
import { CONNECTION_KINDS, KINDS } from './connections.js';
import { readOnEntries } from './graph.js';

/**
 * Renders `article` (from the graph) into `root`. After the body and references
 * comes "Read on": the pieces connected to this one, critiques first, then
 * comments, building on and related ideas. Callbacks: onTag(tag),
 * onAuthor(article), onEdit(article), onSourceHover(sourceId | null),
 * onSourceOpen(sourceId) when a reference is opened, onReadOn(id) when a
 * connected piece is chosen, isRead(id) for pieces already in the reader's
 * herd, onLoaded() once the body is in.
 */
export function renderReader(
  root,
  { article, index, onTag, onAuthor, onEdit, onSourceHover = () => {}, onSourceOpen = () => {}, onReadOn = () => {}, isRead = () => false, onLoaded = () => {} },
) {
  clear(root);
  const heading = h('h1', { class: 'reader-title', tabindex: '-1', text: article.title });

  const running = h(
    'p',
    { class: 'running-head' },
    h('time', { datetime: article.created_at, text: formatDate(article.created_at) }),
    article.updated_at ? h('span', { class: 'updated', text: ` · edited ${formatDate(article.updated_at)}` }) : null,
    article.sample ? h('span', { class: 'stamp', text: 'sample' }) : null,
  );

  const meta = h(
    'p',
    { class: 'byline' },
    h('span', { class: 'by', text: 'by ' }),
    h('button', { type: 'button', class: 'link-button', title: 'Show only this author’s pieces', onclick: () => onAuthor(article) }, byline(article)),
  );

  const tags = article.tags?.length
    ? h(
        'p',
        { class: 'filed' },
        h('span', { class: 'filed-label', text: 'filed under ' }),
        article.tags.map((tag, i) => [
          i ? h('span', { class: 'sep', text: ', ' }) : null,
          h('button', { type: 'button', class: 'tag-link', title: `Show pieces tagged “${tag}”`, onclick: () => onTag(tag), text: tag }),
        ]),
      )
    : null;

  const prose = h('div', { class: 'prose', 'aria-live': 'polite' }, article.summary ? h('p', { class: 'summary', text: article.summary }) : null, h('p', { class: 'loading', text: 'Loading…' }));

  root.append(
    h(
      'header',
      { class: 'reader-head' },
      running,
      heading,
      meta,
      tags,
    ),
    referenceJump(index.citations.get(article.id)?.length || 0, prose),
    prose,
    h(
      'footer',
      { class: 'reader-foot' },
      h('button', { type: 'button', class: 'link-button', onclick: (e) => copyLink(e.currentTarget, article.id), text: 'Copy link' }),
      article.signature && !article.sample
        ? h('button', { type: 'button', class: 'link-button', onclick: () => onEdit(article), text: 'Edit or withdraw (author)' })
        : null,
    ),
  );

  // Opening a reference (a [n] in the text or the list at the end) sends the shepherd to its village.
  prose.addEventListener('click', (e) => {
    const link = e.target.closest?.('a[data-source]');
    if (link) onSourceOpen(link.dataset.source);
  });
  loadBody(prose, article, onSourceHover)
    .then(() => {
      if (!prose.isConnected) return;
      const more = readOnList(article.id, index, { onReadOn, isRead });
      if (more) prose.append(more);
    })
    .then(onLoaded);
  return heading;
}

function readOnList(id, index, { onReadOn, isRead }) {
  const entries = readOnEntries(id, index);
  if (!entries.length) return null;
  const groups = CONNECTION_KINDS.map((kind) => [kind, entries.filter((e) => e.kind === kind)]).filter(([, list]) => list.length);
  return h(
    'section',
    { class: 'read-on', 'aria-label': 'Read on' },
    h('h2', {}, h('span', { class: 'read-on-glyph', 'aria-hidden': 'true' }), 'read on'),
    groups.map(([kind, list]) =>
      h(
        'div',
        { class: `read-on-group kind-${kind}` },
        h('h3', {}, h('span', { class: `kind-chip kind-${kind}`, text: KINDS[kind].plural })),
        h(
          'ul',
          {},
          list.map((e) =>
            h(
              'li',
              { dataset: { id: e.id, direction: e.direction } },
              h(
                'button',
                { type: 'button', class: 'read-on-title', onclick: () => onReadOn(e.id) },
                e.piece.title,
                isRead(e.id) ? h('span', { class: 'read-on-read', title: 'Already in your herd', text: ' ✓' }) : null,
              ),
              h(
                'span',
                { class: 'read-on-how' },
                e.direction === 'related' ? null : h('span', { class: `read-on-dir dir-${e.direction}`, text: `${e.direction === 'response' ? '↳ ' : '↰ '}${KINDS[kind][e.direction]}` }),
                e.direction === 'related' ? null : ' · ',
                h('span', { class: 'read-on-by' }, 'by ', byline(e.piece)),
              ),
              e.note ? h('span', { class: 'note', text: e.note }) : null,
            ),
          ),
        ),
      ),
    ),
  );
}

/** "▪ references (3) · jump to list", inside the lineage box. */
function referenceJump(count, prose) {
  if (!count) return null;
  return h(
    'p',
    { class: 'refs-line' },
    h('span', { class: 'ref-glyph', 'aria-hidden': 'true' }),
    h('span', { class: 'refs-label', text: 'references' }),
    h('span', { class: 'count', text: String(count) }),
    h('button', {
      type: 'button',
      class: 'link-button lineage-toggle',
      text: 'jump to the list ↓',
      onclick: () => prose.querySelector('.references')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    }),
  );
}

/** Pointer or keyboard over anything carrying data-source lights up that mark on the map. */
function wireSourceHover(el, onSourceHover) {
  const find = (e) => e.target.closest?.('[data-source]')?.dataset.source || null;
  el.addEventListener('pointerover', (e) => onSourceHover(find(e)));
  el.addEventListener('pointerleave', () => onSourceHover(null));
  el.addEventListener('focusin', (e) => onSourceHover(find(e)));
  el.addEventListener('focusout', () => onSourceHover(null));
}

function referenceList(refs) {
  return h(
    'section',
    { class: 'references', 'aria-label': 'References' },
    h('h2', {}, h('span', { class: 'ref-glyph', 'aria-hidden': 'true' }), 'references'),
    h(
      'ol',
      { class: 'ref-list' },
      refs.map((r) =>
        h(
          'li',
          { id: `ref-${r.n}`, value: String(r.n), dataset: { source: r.source_id } },
          /^https:\/\//.test(r.url)
            ? h('a', { class: 'ref-title', href: r.url, target: '_blank', rel: 'noopener nofollow ugc', referrerpolicy: 'no-referrer', dataset: { source: r.source_id } }, r.title, h('span', { 'aria-hidden': 'true', text: ' ↗' }))
            : h('span', { class: 'ref-title', text: r.title }),
          h('span', { class: `ref-kind kind-${r.kind}`, text: describeSource(r) }),
          r.note ? h('span', { class: 'note', text: r.note }) : null,
        ),
      ),
    ),
  );
}

async function loadBody(prose, article, onSourceHover) {
  try {
    const full = await api.article(article.id);
    if (!prose.isConnected) return;
    prose.querySelector('.loading')?.remove();
    const refs = full.references || [];
    if (full.body) prose.append(renderMarkdown(full.body, { citations: refs, describe: describeSource }));
    if (full.external_url) {
      prose.append(
        h(
          'p',
          { class: 'source-link' },
          h('a', { href: full.external_url, rel: 'noopener nofollow ugc', target: '_blank', referrerpolicy: 'no-referrer', text: full.body ? 'Also published elsewhere ↗' : 'Read the full piece at its source ↗' }),
          h('span', { class: 'hint', text: ` ${new URL(full.external_url).hostname}` }),
        ),
      );
    }
    if (refs.length) prose.append(referenceList(refs));
    wireSourceHover(prose, onSourceHover);
  } catch (err) {
    if (!prose.isConnected) return;
    prose.querySelector('.loading')?.replaceWith(h('p', { class: 'error', text: err.message }));
  }
}

async function copyLink(button, id) {
  const url = `${location.origin}/a/${id}`;
  try {
    await navigator.clipboard.writeText(url);
    button.textContent = 'Link copied';
  } catch {
    button.textContent = url;
  }
  setTimeout(() => (button.textContent = 'Copy link'), 2500);
}
