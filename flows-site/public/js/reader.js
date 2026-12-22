// The reading panel: title, byline, tags and the language it was written in,
// the body, its references, then where to read on. A piece written in the
// other language comes machine-translated, with a button to show the original.

import { api } from './api.js';
import { h, clear, formatDate, byline } from './dom.js';
import { lang, langName, t } from './i18n.js';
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
 * herd, onLoaded() once the body is in, tagLabel(tag) for a tag's name in the
 * reader's language, onTitle(title) when the title changes language.
 * `translation` says whether this site can translate pieces.
 */
export function renderReader(
  root,
  {
    article,
    index,
    onTag,
    onAuthor,
    onEdit,
    onSourceHover = () => {},
    onSourceOpen = () => {},
    onReadOn = () => {},
    isRead = () => false,
    onLoaded = () => {},
    tagLabel = (tag) => tag,
    onTitle = () => {},
    translation = false,
  },
) {
  clear(root);
  const heading = h('h1', { class: 'reader-title', tabindex: '-1', text: article.title });
  const written = article.lang === 'tr' ? 'tr' : 'en';
  const foreign = written !== lang;

  const running = h(
    'p',
    { class: 'running-head' },
    h('time', { datetime: article.created_at, text: formatDate(article.created_at) }),
    article.updated_at ? h('span', { class: 'updated', text: ` · ${t('edited {date}', { date: formatDate(article.updated_at) })}` }) : null,
    article.sample ? h('span', { class: 'stamp', text: t('sample') }) : null,
  );

  const meta = h(
    'p',
    { class: 'byline' },
    h('span', { class: 'by', text: `${t('by')} ` }),
    h('button', { type: 'button', class: 'link-button', title: t('Show only this author’s pieces'), onclick: () => onAuthor(article) }, byline(article)),
  );

  const tagButtons = (label) =>
    article.tags.map((tag, i) => [
      i ? h('span', { class: 'sep', text: ', ' }) : null,
      h('button', { type: 'button', class: 'tag-link', title: t('Show pieces tagged “{tag}”', { tag: label(tag) }), onclick: () => onTag(tag), text: label(tag), dataset: { tag } }),
    ]);
  const tags = article.tags?.length ? h('p', { class: 'filed' }, h('span', { class: 'filed-label', text: `${t('filed under')} ` }), h('span', { class: 'filed-tags' }, tagButtons(tagLabel))) : null;

  // After "filed under": the language it was first published in, and (once the body is in) whether this is a translation.
  const langLine = h('p', { class: 'original-lang' }, h('span', { class: 'ol-text', text: t('Originally published in {language}.', { language: langName(written) }) }), h('span', { class: 'ol-state' }));

  const waiting = foreign && translation ? t('Translating into {language}…', { language: langName(lang) }) : t('Loading…');
  const prose = h('div', { class: 'prose', 'aria-live': 'polite' }, article.summary ? h('p', { class: 'summary', text: article.summary }) : null, h('p', { class: 'loading', text: waiting }));

  root.append(
    h(
      'header',
      { class: 'reader-head' },
      running,
      heading,
      meta,
      tags,
      langLine,
    ),
    referenceJump(index.citations.get(article.id)?.length || 0, prose),
    prose,
    h(
      'footer',
      { class: 'reader-foot' },
      h('button', { type: 'button', class: 'link-button', onclick: (e) => copyLink(e.currentTarget, article.id), text: t('Copy link') }),
      article.signature && !article.sample
        ? h('button', { type: 'button', class: 'link-button', onclick: () => onEdit(article), text: t('Edit or withdraw (author)') })
        : null,
    ),
  );

  // Opening a reference (a [n] in the text or the list at the end) sends the shepherd to its village.
  prose.addEventListener('click', (e) => {
    const link = e.target.closest?.('a[data-source]');
    if (link) onSourceOpen(link.dataset.source);
  });
  const view = { heading, tags, tagButtons, tagLabel, langLine, onTitle, onSourceHover };
  loadBody(prose, article, view)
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
    { class: 'read-on', 'aria-label': t('Read on') },
    h('h2', {}, h('span', { class: 'read-on-glyph', 'aria-hidden': 'true' }), t('read on')),
    groups.map(([kind, list]) =>
      h(
        'div',
        { class: `read-on-group kind-${kind}` },
        h('h3', {}, h('span', { class: `kind-chip kind-${kind}`, text: t(KINDS[kind].plural) })),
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
                isRead(e.id) ? h('span', { class: 'read-on-read', title: t('Already in your herd'), text: ' ✓' }) : null,
              ),
              h(
                'span',
                { class: 'read-on-how' },
                e.direction === 'related' ? null : h('span', { class: `read-on-dir dir-${e.direction}`, text: `${e.direction === 'response' ? '↳ ' : '↰ '}${t(KINDS[kind][e.direction])}` }),
                e.direction === 'related' ? null : ' · ',
                h('span', { class: 'read-on-by' }, `${t('by')} `, byline(e.piece)),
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
    h('span', { class: 'refs-label', text: t('references') }),
    h('span', { class: 'count', text: String(count) }),
    h('button', {
      type: 'button',
      class: 'link-button lineage-toggle',
      text: t('jump to the list ↓'),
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
    { class: 'references', 'aria-label': t('References') },
    h('h2', {}, h('span', { class: 'ref-glyph', 'aria-hidden': 'true' }), t('references')),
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

async function loadBody(prose, article, view) {
  try {
    const full = await api.article(article.id, { lang });
    if (!prose.isConnected) return;
    // The body, its link and references, in the translation or as written.
    const show = (original) => {
      const text = original ? { ...full, ...full.original } : full;
      const more = prose.querySelector('.read-on');
      clear(prose);
      if (text.summary) prose.append(h('p', { class: 'summary', text: text.summary }));
      const refs = text.references || [];
      if (text.body) prose.append(renderMarkdown(text.body, { citations: refs, describe: describeSource }));
      if (full.external_url) {
        prose.append(
          h(
            'p',
            { class: 'source-link' },
            h('a', { href: full.external_url, rel: 'noopener nofollow ugc', target: '_blank', referrerpolicy: 'no-referrer', text: text.body ? t('Also published elsewhere ↗') : t('Read the full piece at its source ↗') }),
            h('span', { class: 'hint', text: ` ${new URL(full.external_url).hostname}` }),
          ),
        );
      }
      if (refs.length) prose.append(referenceList(refs));
      if (more) prose.append(more);
      view.heading.textContent = text.title;
      view.onTitle(text.title);
      // Tags as the author wrote them alongside the original; in the reader's language alongside the translation.
      if (view.tags) {
        const labels = full.tag_labels || {};
        const label = original ? (tag) => tag : (tag) => labels[tag] || view.tagLabel(tag);
        clear(view.tags.querySelector('.filed-tags'));
        view.tags.querySelector('.filed-tags').append(...view.tagButtons(label).flat().filter(Boolean));
      }
      prose.lang = original || !full.translated ? (full.lang === 'tr' ? 'tr' : 'en') : lang;
      view.heading.lang = prose.lang;
    };
    show(false);
    view.langLine.querySelector('.ol-state').replaceWith(translationState(full, show));
    wireSourceHover(prose, view.onSourceHover);
  } catch (err) {
    if (!prose.isConnected) return;
    prose.querySelector('.loading')?.replaceWith(h('p', { class: 'error', text: t(err.message) }));
  }
}

/** " · Machine translation · Show the original", or why it is shown as written. */
function translationState(full, show) {
  const written = full.lang === 'tr' ? 'tr' : 'en';
  if (written === lang) return h('span', { class: 'ol-state' });
  if (!full.translated) {
    return h('span', { class: 'ol-state hint', text: ` ${full.translation?.available ? t('Not translated yet, so it is shown as written.') : t('Shown as written.')}` });
  }
  let original = false;
  const toggle = h('button', {
    type: 'button',
    class: 'link-button ol-toggle',
    'aria-pressed': 'false',
    text: t('Show the original'),
    onclick: () => {
      original = !original;
      show(original);
      toggle.textContent = original ? t('Show the translation') : t('Show the original');
      toggle.setAttribute('aria-pressed', String(original));
      note.textContent = ` · ${original ? t('As written.') : t('Machine translation.')} `;
    },
  });
  const note = h('span', { class: 'ol-note', text: ` · ${t('Machine translation.')} ` });
  return h('span', { class: 'ol-state' }, note, toggle);
}

async function copyLink(button, id) {
  const url = `${location.origin}/a/${id}`;
  try {
    await navigator.clipboard.writeText(url);
    button.textContent = t('Link copied');
  } catch {
    button.textContent = url;
  }
  setTimeout(() => (button.textContent = t('Copy link')), 2500);
}
