// The reading panel: title, byline, tags, prior and onward flows, the body, then references.

import { api } from './api.js';
import { h, clear, formatDate, byline } from './dom.js';
import { renderMarkdown } from './markdown.js';
import { describeSource } from './sources.js';

/**
 * Renders `article` (from the graph) into `root`. `hl` is the highlight from
 * graph.highlightFor(). Callbacks: onSelect(id), onTag(tag), onAuthor(article),
 * onEdit(article), onSourceHover(sourceId | null).
 */
export function renderReader(root, { article, index, hl, onSelect, onTag, onAuthor, onEdit, onSourceHover = () => {} }) {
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
    h(
      'section',
      { class: 'lineage', 'aria-label': 'How this piece connects' },
      flowList({ kind: 'up', title: 'prior flows', arrow: '←', empty: 'Nothing upstream: this is where these ideas start on the map.', direct: index.parents.get(article.id), all: hl.upDistance, index, onSelect }),
      flowList({ kind: 'down', title: 'onward flows', arrow: '→', empty: 'Nothing downstream yet.', direct: index.children.get(article.id), all: hl.downDistance, index, onSelect }),
      hl.loops ? h('p', { class: 'loop-note', text: '↻ This piece sits in a loop: ideas that flow out of it come back to it.' }) : null,
      referenceJump(index.citations.get(article.id)?.length || 0, prose),
    ),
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

  loadBody(prose, article, onSourceHover);
  return heading;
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

function flowList({ kind, title, arrow, empty, direct, all, index, onSelect }) {
  const section = h('div', { class: `flows flows-${kind}` });
  const count = direct.length;
  section.append(h('h2', {}, h('span', { class: 'flow-arrow', 'aria-hidden': 'true', text: arrow }), title, h('span', { class: 'count', text: count ? String(count) : '' })));
  if (!count) {
    section.append(h('p', { class: 'empty', text: empty }));
    return section;
  }
  const item = (id, note, steps) => {
    const a = index.byId.get(id);
    return h(
      'li',
      {},
      h('button', { type: 'button', class: 'flow-link', onclick: () => onSelect(id), text: a.title }),
      steps > 1 ? h('span', { class: 'steps', text: ` ${steps} steps` }) : null,
      note ? h('span', { class: 'note', text: note }) : null,
    );
  };
  section.append(h('ol', { class: 'flow-items' }, direct.map((f) => item(f.id, f.note, 1))));

  const indirect = [...all].filter(([, steps]) => steps > 1).sort((a, b) => a[1] - b[1] || index.byId.get(a[0]).title.localeCompare(index.byId.get(b[0]).title));
  if (indirect.length) {
    const more = h('ol', { class: 'flow-items flow-more', hidden: true }, indirect.map(([id, steps]) => item(id, null, steps)));
    const label = () => (more.hidden ? `Show full lineage (${indirect.length} more)` : 'Hide full lineage');
    const toggle = h('button', {
      type: 'button',
      class: 'link-button lineage-toggle',
      'aria-expanded': 'false',
      text: label(),
      onclick: () => {
        more.hidden = !more.hidden;
        toggle.setAttribute('aria-expanded', String(!more.hidden));
        toggle.textContent = label();
      },
    });
    section.append(toggle, more);
  }
  return section;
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
