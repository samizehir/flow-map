// 8-bit copy of /js/app.js: the same page logic, under /8bit, with the pixel-art map.
// The home page: the map, search, filters, the reading panel and the submit form.

import { api, adminKey } from '/js/api.js';
import { h, clear, $, byline, storage, append } from '/js/dom.js';
import { authorKey, buildIndex, degree, facets, highlightFor, search } from '/js/graph.js';
import { createMap } from './map.js';
import { renderReader } from '/js/reader.js';
import { mountArticleForm } from '/js/form.js';
import { animalFor, createHerd } from '/js/herd.js';
import { createShepherdPanel } from './shepherd-panel.js';
import { createRail } from './rail.js';
import { lang, t, tp, translatePage } from '/js/i18n.js';

// The page's own words in the reader's language, before anything else is drawn.
translatePage();

// The 8-bit version lives under /8bit: every address it makes starts there.
const BASE = '/8bit';
const HOME = `${BASE}/`;

const local = storage('localStorage');
const mobile = window.matchMedia('(max-width: 759px)');

const els = {
  map: $('#map'),
  drawer: $('#drawer'),
  drawerBody: $('#drawer-body'),
  drawerClose: $('#drawer-close'),
  drawerExpand: $('#drawer-expand'),
  search: $('#search'),
  results: $('#search-results'),
  filterButton: $('#filter-button'),
  filterPanel: $('#filter-panel'),
  activeFilters: $('#active-filters'),
  legend: $('#legend'),
  empty: $('#empty'),
  notice: $('#notice'),
  siteTitle: $('#site-title'),
  legendCount: $('#legend-count'),
  themeToggle: $('#theme-toggle'),
  adminLink: $('#admin-link'),
  shepherd: $('#shepherd'),
};

const state = {
  config: null,
  index: null,
  articles: [],
  facets: { tags: [], authors: [] },
  selected: null,
  drawer: null, // 'reader' | 'form' | null
  filters: { tags: new Set(), authors: new Set() },
  matched: null,
  lastFetch: 0,
  signature: '',
  returnFocus: null,
  guardUntil: 0,
  showRefs: local.get('tf-refs') !== 'off',
  // How the map is drawn: the landscape by default; a visitor's choice is remembered in their browser.
  layer: local.get('tf-layer') === 'network' ? 'network' : 'plateau',
};

const map = createMap(els.map, {
  onSelect: (id) => {
    if (!id) return state.drawer === 'reader' && closeDrawer();
    // Backstop against a tap "falling through" into the panel that just opened under it.
    state.guardUntil = performance.now() + 450;
    select(id);
  },
  onSourceOpen: (sourceId) => visitSource(sourceId),
  insets: drawerInsets,
});
// In place of the article's scrollbar, the shepherd walks down the reading rail.
const rail = createRail({ drawer: els.drawer, body: els.drawerBody });
els.drawer.addEventListener(
  'click',
  (e) => {
    if (performance.now() < state.guardUntil && !e.target.closest('#drawer-close')) {
      e.preventDefault();
      e.stopPropagation();
    }
  },
  true,
);

// --- drawer --------------------------------------------------------------------

const topbar = $('.topbar');
const controls = $('.map-controls');
function drawerInsets() {
  // The map is drawn under the top bar; keep content out from beneath it.
  let top = topbar.getBoundingClientRect().bottom;
  if (!els.activeFilters.hidden) top = Math.max(top, els.activeFilters.getBoundingClientRect().bottom + 4);
  // On phones the key and zoom strip take a band along the bottom: keep the map above it.
  const toggle = $('.layer-toggle');
  const chrome = mobile.matches ? Math.max(els.legend.offsetHeight, controls.offsetHeight + (toggle?.offsetHeight || 0) + 10) + 24 : 0;
  // On wide screens the map editor's panel covers the right-hand side: frame the map beside it.
  const editor = !mobile.matches && document.querySelector('.map-editor');
  const right = editor ? Math.max(0, window.innerWidth - editor.getBoundingClientRect().left) : 0;
  if (els.drawer.hidden) return { top, right, bottom: chrome };
  return mobile.matches ? { top, right: 0, bottom: els.drawer.offsetHeight } : { top, right: els.drawer.offsetWidth, bottom: 0 };
}

function openDrawer(kind) {
  state.drawer = kind;
  els.drawer.hidden = false;
  els.drawer.dataset.kind = kind;
  els.drawer.setAttribute('aria-label', kind === 'reader' ? t('Reading panel') : t('Submission form'));
  document.body.classList.add('drawer-open');
  document.body.dataset.drawer = kind;
  syncInsets();
}

function closeDrawer({ push = true } = {}) {
  const wasSelected = state.selected;
  state.drawer = null;
  state.selected = null;
  els.drawer.hidden = true;
  els.drawer.classList.remove('expanded');
  els.drawerExpand.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('drawer-open', 'drawer-expanded');
  delete document.body.dataset.drawer;
  clear(els.drawerBody);
  map.setState({ selected: null, highlight: null });
  map.follow(false);
  rail.hide();
  state.reading = null;
  updateLegend();
  syncInsets();
  if (push && location.pathname !== HOME) history.pushState(null, '', HOME);
  document.title = siteName();
  if (wasSelected && state.returnFocus === wasSelected) map.focusNode(wasSelected);
}

// CSS insets track the drawer only (they lift the controls and toasts above it).
function syncInsets() {
  document.documentElement.style.setProperty('--top-chrome', `${Math.round(topbar.getBoundingClientRect().bottom)}px`);
  const open = !els.drawer.hidden;
  const bottom = open && mobile.matches ? els.drawer.offsetHeight : 0;
  const right = open && !mobile.matches ? els.drawer.offsetWidth : 0;
  document.documentElement.style.setProperty('--inset-bottom', `${bottom}px`);
  document.documentElement.style.setProperty('--inset-right', `${right}px`);
}

els.drawerClose.addEventListener('click', () => closeDrawer());
els.drawerExpand.addEventListener('click', () => {
  const expanded = els.drawer.classList.toggle('expanded');
  document.body.classList.toggle('drawer-expanded', expanded);
  els.drawerExpand.setAttribute('aria-expanded', String(expanded));
  els.drawerExpand.setAttribute('aria-label', expanded ? t('Shrink panel') : t('Expand panel'));
  syncInsets();
});
mobile.addEventListener('change', syncInsets);
window.addEventListener('resize', syncInsets);

// --- selection -------------------------------------------------------------------

function select(id, { push = true, fly = true, retried = false } = {}) {
  const article = state.index?.byId.get(id);
  if (!article) {
    // The map may be up to a minute old (it is cached): look again once before giving up.
    if (!retried && state.config) {
      refreshGraph({ animate: true }).then(() => select(id, { push, fly, retried: true }));
      return;
    }
    notice(t('That piece isn’t on the map. It may be awaiting approval, or it was withdrawn.'));
    if (location.pathname !== HOME) history.replaceState(null, '', HOME);
    return;
  }
  state.selected = id;
  state.returnFocus = document.activeElement?.closest?.('.node') ? id : null;
  const hl = highlightFor(state.index, id);
  map.setState({ selected: id, highlight: hl });
  openDrawer('reader');
  // The shepherd sets off for this piece's plateau; reading moves them along.
  // The reading clock runs while this page is visible (see visibilitychange below).
  state.reading = { id, title: article.title, progress: 0, done: false, loaded: false, words: article.words || 0, activeMs: 0, since: document.hidden ? null : performance.now(), scrolled: false };
  map.shepherd.headTo(id);
  map.follow(true);
  rail.show({ kind: animalFor(id), owned: herd?.hasRead(id) });
  const heading = renderReader(els.drawerBody, {
    article,
    index: state.index,
    onTag: (tag) => setFilter('tags', tag, true),
    onAuthor: (a) => setFilter('authors', authorKey(a), true),
    onEdit: (a) => openAuthorEdit(a),
    onSourceHover: (sourceId) => map.highlightSource(sourceId),
    onSourceOpen: (sourceId) => visitSource(sourceId),
    onReadOn: (next) => select(next),
    isRead: (other) => Boolean(herd?.hasRead(other)),
    onLoaded: () => readingLoaded(id),
    tagLabel,
    translation: Boolean(state.config?.translation),
    onTitle: (title) => {
      if (state.selected === id) document.title = `${title} · ${siteName()}`;
    },
  });
  els.drawerBody.scrollTop = 0;
  heading.focus({ preventScroll: true });
  updateLegend();
  if (push && location.pathname !== `${BASE}/a/${id}`) history.pushState({ id }, '', `${BASE}/a/${id}`);
  document.title = `${article.title} · ${siteName()}`;
  if (fly) requestAnimationFrame(() => map.flyToReader(id));
}

// --- reading: the shepherd and the herd ----------------------------------------------------

function readingProgress() {
  const el = els.drawerBody;
  const room = el.scrollHeight - el.clientHeight;
  return room <= 4 ? 1 : Math.max(0, Math.min(1, el.scrollTop / room));
}

/** How far through the piece the reader is moves the shepherd; the end earns an animal. */
function onReadingScroll() {
  const r = state.reading;
  if (!r || state.drawer !== 'reader' || !r.loaded) return;
  r.progress = readingProgress();
  if (r.progress > 0.02) r.scrolled = true;
  map.shepherd.setProgress(r.progress);
  rail.setProgress(r.progress);
  if (r.progress >= 0.98) reachEnd(r);
}
els.drawerBody.addEventListener('scroll', () => requestAnimationFrame(onReadingScroll), { passive: true });

function readingLoaded(id) {
  const r = state.reading;
  if (!r || r.id !== id) return;
  r.loaded = true;
  if (readingProgress() < 1) return onReadingScroll();
  // A short piece with nothing to scroll: the shepherd walks the whole way at an easy pace.
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !map.shepherd.walking) {
    map.shepherd.setProgress(1);
    rail.setProgress(1);
    return reachEnd(r);
  }
  const begin = performance.now();
  const step = (now) => {
    if (state.reading !== r) return;
    const p = Math.min(1, (now - begin) / 1600);
    map.shepherd.setProgress(p);
    rail.setProgress(p);
    if (p < 1) requestAnimationFrame(step);
    else reachEnd(r);
  };
  requestAnimationFrame(step);
}

// The reading pace: an animal joins only a reader who took the piece at under
// 333 words a minute, timed while the page was visible. Reaching the end sooner,
// the animal waits there until the time spent catches up.
const MAX_WPM = 333;
const readingMs = (r) => r.activeMs + (r.since === null ? 0 : performance.now() - r.since);
const neededMs = (r) => (r.words / MAX_WPM) * 60000;
document.addEventListener('visibilitychange', () => {
  const r = state.reading;
  if (!r) return;
  if (document.hidden) {
    r.activeMs = readingMs(r);
    r.since = null;
  } else if (r.since === null) r.since = performance.now();
});

function reachEnd(r) {
  if (r.done) return;
  if (!herd.hasRead(r.id) && readingMs(r) < neededMs(r)) return waitForPace(r);
  r.done = true;
  clearInterval(r.paceTimer);
  herd.setAt({ kind: 'article', id: r.id });
  const animal = herd.addRead(r.id);
  // The +1 at the foot of the rail and the counter on the map light up together.
  rail.wait(false);
  rail.reach({ added: Boolean(animal) });
  if (animal) panel.celebrate(animal, r.title);
}

function waitForPace(r) {
  rail.wait(true);
  if (r.scrolled && !r.warned) {
    r.warned = true;
    const wpm = Math.round(r.words / Math.max(readingMs(r) / 60000, 1 / 600));
    notice(t('That was about {wpm} words a minute. An animal joins readers going slower than {max}, so stay with this piece a little longer.', { wpm: wpm.toLocaleString(lang), max: MAX_WPM }));
  }
  if (r.paceTimer) return;
  r.paceTimer = setInterval(() => {
    if (state.reading !== r || r.done) return clearInterval(r.paceTimer);
    if (readingProgress() >= 0.98 && readingMs(r) >= neededMs(r)) reachEnd(r);
  }, 1000);
}

/** Opening a reference: the shepherd goes straight to its village, then on with the reading. */
function visitSource(sourceId) {
  herd.setAt({ kind: 'village', id: sourceId });
  const r = state.reading;
  map.shepherd.visitVillage(sourceId).then(() => {
    if (r && state.reading === r && !r.done) map.shepherd.headTo(r.id, { fromProgress: r.progress });
  });
}

function openSubmit({ push = true } = {}) {
  state.selected = null;
  state.reading = null;
  map.setState({ selected: null, highlight: null });
  map.follow(false);
  rail.hide();
  updateLegend();
  openDrawer('form');
  const heading = mountArticleForm(els.drawerBody, {
    mode: 'new',
    articles: sortedArticles(),
    tagCounts: state.facets.tags,
    themes: themeNames(),
    config: state.config,
    adminKey: adminKey.get(),
    shepherd: herd?.account,
    onSigned: (shepherd) => herd?.adopt(shepherd),
    onCancel: () => closeDrawer(),
    onDone: async (result) => {
      if (result.status !== 'published') return;
      await refreshGraph({ animate: true });
      select(result.id);
    },
  });
  els.drawerBody.scrollTop = 0;
  heading?.focus({ preventScroll: true });
  if (push && location.pathname !== `${BASE}/submit`) history.pushState(null, '', `${BASE}/submit`);
  document.title = `${t('Submit')} · ${siteName()}`;
}

async function openAuthorEdit(article) {
  try {
    // The author edits the piece as written, not a translation.
    const full = await api.article(article.id);
    openDrawer('form');
    rail.hide();
    const heading = mountArticleForm(els.drawerBody, {
      mode: 'author-edit',
      article: full,
      articles: sortedArticles(),
      tagCounts: state.facets.tags,
      themes: themeNames(),
      config: state.config,
      adminKey: adminKey.get(),
      shepherd: herd?.account,
      onCancel: () => select(article.id, { push: false, fly: false }),
      onDone: async (result) => {
        if (result.status === 'withdrawn') {
          await refreshGraph({ animate: true });
          if (location.pathname !== HOME) history.pushState(null, '', HOME);
        }
        if (result.status === 'published') {
          await refreshGraph({ animate: false });
          select(article.id, { push: false });
        }
      },
    });
    els.drawerBody.scrollTop = 0;
    heading?.focus({ preventScroll: true });
  } catch (err) {
    notice(err.message);
  }
}

const sortedArticles = () => [...state.articles].sort((a, b) => a.title.localeCompare(b.title));

// --- routing -----------------------------------------------------------------------

function route() {
  const legacy = location.hash.match(/^#a-([0-9a-z]{10})$/);
  if (legacy) history.replaceState(null, '', `${BASE}/a/${legacy[1]}`);
  const m = location.pathname.match(/^\/8bit\/a\/([0-9a-z]{10})\/?$/);
  if (m) return select(m[1], { push: false });
  if (/^\/8bit\/submit\/?$/.test(location.pathname)) return openSubmit({ push: false });
  if (state.drawer) closeDrawer({ push: false });
}
window.addEventListener('popstate', route);

document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href]');
  if (!a || a.target || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin) return;
  if (url.pathname === `${BASE}/submit`) {
    e.preventDefault();
    openSubmit();
  } else if (url.pathname === HOME && a === els.siteTitle) {
    e.preventDefault();
    closeDrawer();
    map.fit();
  }
});

// --- search --------------------------------------------------------------------------

function renderResults() {
  const found = search(state.articles, els.search.value);
  clear(els.results);
  for (const a of found) {
    els.results.append(
      h(
        'li',
        { role: 'option' },
        h(
          'button',
          {
            type: 'button',
            class: 'result',
            onclick: () => {
              els.search.value = '';
              closeResults();
              select(a.id);
            },
          },
          h('span', { class: 'result-title', text: a.title }),
          h('span', { class: 'result-meta' }, byline(a), a.tags?.length ? ` · ${a.tags.slice(0, 3).map(tagLabel).join(', ')}` : ''),
        ),
      ),
    );
  }
  if (!found.length && els.search.value.trim()) els.results.append(h('li', { class: 'no-results', text: t('Nothing matches.') }));
  els.results.hidden = !els.search.value.trim();
  els.search.setAttribute('aria-expanded', String(!els.results.hidden));
}
function closeResults() {
  els.results.hidden = true;
  els.search.setAttribute('aria-expanded', 'false');
}
els.search.addEventListener('input', renderResults);
els.search.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    els.results.querySelector('button')?.click();
  } else if (e.key === 'ArrowDown') {
    e.preventDefault();
    els.results.querySelector('button')?.focus();
  } else if (e.key === 'Escape') {
    els.search.value = '';
    closeResults();
  }
});
els.results.addEventListener('keydown', (e) => {
  const items = [...els.results.querySelectorAll('button')];
  const i = items.indexOf(document.activeElement);
  if (e.key === 'ArrowDown') (e.preventDefault(), items[Math.min(items.length - 1, i + 1)]?.focus());
  if (e.key === 'ArrowUp') (e.preventDefault(), i <= 0 ? els.search.focus() : items[i - 1].focus());
  if (e.key === 'Escape') (closeResults(), els.search.focus());
});
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.search-wrap')) closeResults();
  if (!e.target.closest('#filter-panel, #filter-button')) toggleFilterPanel(false);
});

// --- filters -------------------------------------------------------------------------

function setFilter(kind, value, on) {
  const set = state.filters[kind];
  if (on === undefined ? !set.has(value) : on) set.add(value);
  else set.delete(value);
  applyFilters({ fit: Boolean(on) });
}

function applyFilters({ fit = false } = {}) {
  const { tags, authors } = state.filters;
  const active = tags.size || authors.size;
  let matched = null;
  if (active) {
    matched = new Set(
      state.articles
        .filter((a) => (!tags.size || (a.tags || []).some((t) => tags.has(t))) && (!authors.size || authors.has(authorKey(a))))
        .map((a) => a.id),
    );
  }
  state.matched = matched;
  map.setState({ filter: matched });
  renderActiveFilters();
  syncInsets();
  if (!els.filterPanel.hidden) renderFilterPanel();
  if (fit && matched?.size && !state.selected) map.fit({ ids: matched });
}

function authorLabel(key) {
  const [pen, sig] = key.split('\u0000');
  return sig ? `${pen} ◆${sig}` : pen;
}

function renderActiveFilters() {
  clear(els.activeFilters);
  const chips = [
    ...[...state.filters.tags].map((tag) => ({ kind: 'tags', value: tag, label: tagLabel(tag) })),
    ...[...state.filters.authors].map((a) => ({ kind: 'authors', value: a, label: authorLabel(a) })),
  ];
  els.activeFilters.hidden = !chips.length;
  if (!chips.length) return;
  els.activeFilters.append(h('span', { class: 'hint', text: t('Showing:') }));
  for (const c of chips) {
    els.activeFilters.append(h('button', { type: 'button', class: 'chip chip-on', 'aria-label': t('Remove filter {label}', { label: c.label }), onclick: () => setFilter(c.kind, c.value, false) }, c.label, h('span', { class: 'chip-x', 'aria-hidden': 'true', text: '×' })));
  }
  els.activeFilters.append(
    h('button', {
      type: 'button',
      class: 'link-button',
      text: t('Clear'),
      onclick: () => {
        state.filters.tags.clear();
        state.filters.authors.clear();
        applyFilters();
      },
    }),
  );
}

function renderFilterPanel() {
  const focused = els.filterPanel.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  clear(els.filterPanel);
  const group = (title, items) =>
    h('div', { class: 'filter-group' }, h('h2', { text: title }), items.length ? h('div', { class: 'chips' }, items) : h('p', { class: 'hint', text: t('None yet.') }));
  els.filterPanel.append(
    h(
      'div',
      { class: 'filter-group layer-switch' },
      h('h2', { text: t('Layers') }),
      h(
        'label',
        { class: 'switch' },
        (() => {
          const box = h('input', { type: 'checkbox', checked: state.showRefs, onchange: (e) => setRefsVisible(e.target.checked) });
          return box;
        })(),
        h('span', { class: 'ref-glyph', 'aria-hidden': 'true' }),
        h('span', { text: t('References ({n})', { n: state.index?.sources.size || 0 }) }),
        h('span', { class: 'hint', text: ` ${t('sources the pieces cite, drawn small beside them')}` }),
      ),
    ),
    group(
      t('Tags'),
      state.facets.tags.map(({ tag, count }) =>
        h('button', { type: 'button', class: 'chip', dataset: { key: `t:${tag}` }, 'aria-pressed': String(state.filters.tags.has(tag)), onclick: () => setFilter('tags', tag) }, tagLabel(tag), h('span', { class: 'chip-count', text: String(count) })),
      ),
    ),
    group(
      t('Authors'),
      state.facets.authors.map((a) =>
        h('button', { type: 'button', class: 'chip', dataset: { key: `a:${a.key}` }, 'aria-pressed': String(state.filters.authors.has(a.key)), onclick: () => setFilter('authors', a.key) }, byline(a), h('span', { class: 'chip-count', text: String(a.count) })),
      ),
    ),
  );
  if (focused) [...els.filterPanel.querySelectorAll('button')].find((b) => b.dataset.key === focused)?.focus();
}

function toggleFilterPanel(open = els.filterPanel.hidden) {
  if (open) renderFilterPanel();
  els.filterPanel.hidden = !open;
  els.filterButton.setAttribute('aria-expanded', String(open));
}
els.filterButton.addEventListener('click', () => toggleFilterPanel());

// --- controls ------------------------------------------------------------------------

// The key starts closed; its title opens and closes it.
const legendToggle = $('#legend-toggle');
legendToggle.addEventListener('click', () => {
  const open = legendToggle.getAttribute('aria-expanded') !== 'true';
  legendToggle.setAttribute('aria-expanded', String(open));
  $('#legend-body').hidden = !open;
  els.legend.classList.toggle('is-open', open);
});

$('#zoom-in').addEventListener('click', () => map.zoomBy(1.35));
$('#zoom-out').addEventListener('click', () => map.zoomBy(1 / 1.35));
$('#zoom-fit').addEventListener('click', () => map.fit(state.matched?.size ? { ids: state.matched } : {}));

// Day and night follow the device's clock (public/js/theme.js); the button
// overrides that until the next switch at 07:00 or 19:00.
const currentTheme = () => document.documentElement.dataset.theme || 'light';
function labelThemeToggle() {
  // The button names where it takes you: "Night" by day, "Day" by night.
  els.themeToggle.textContent = currentTheme() === 'dark' ? t('Day') : t('Night');
}
els.themeToggle.addEventListener('click', () => {
  window.tfTheme?.toggle();
  labelThemeToggle();
});
window.addEventListener('tf-themechange', labelThemeToggle);
labelThemeToggle();

document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (e.key === '/' && !typing) {
    e.preventDefault();
    els.search.focus();
  } else if (e.key === 'Escape' && !typing) {
    if (!els.filterPanel.hidden) toggleFilterPanel(false);
    else if (panel?.open) panel.toggle(false);
    else if (state.drawer) closeDrawer();
  }
});

function updateLegend() {
  els.legend.classList.toggle('has-selection', Boolean(state.selected));
}

let noticeTimer = null;
function notice(message, { sticky = false, action = null } = {}) {
  clear(els.notice);
  append(els.notice, h('span', { text: message }), action);
  els.notice.hidden = false;
  clearTimeout(noticeTimer);
  if (!sticky) noticeTimer = setTimeout(() => (els.notice.hidden = true), 6000);
}

// --- data --------------------------------------------------------------------------------

// --- plateau / network ------------------------------------------------------------

const layerButtons = { plateau: $('#layer-plateau'), network: $('#layer-network') };
function setLayer(layer, { remember = true } = {}) {
  state.layer = layer;
  if (remember) local.set('tf-layer', layer);
  map.setMode(layer);
  for (const [name, button] of Object.entries(layerButtons)) button.setAttribute('aria-pressed', String(name === layer));
  els.legend.classList.toggle('mode-plateau', layer === 'plateau');
  syncInsets();
  if (state.index) map.fit({ ids: state.matched?.size ? state.matched : null });
}
layerButtons.plateau.addEventListener('click', () => setLayer('plateau'));
layerButtons.network.addEventListener('click', () => setLayer('network'));

// The reference layer can be switched off; the choice is remembered in this browser only.
function setRefsVisible(on) {
  state.showRefs = on;
  local.set('tf-refs', on ? 'on' : 'off');
  map.setRefsVisible(on);
  els.legend.classList.toggle('refs-off', !on);
}

/** The admin's themes: writers can pick them as tags (and their pieces settle by the theme's river). */
const themeNames = () => (state.mapDoc?.themes || []).map((th) => th.name);

// --- languages ------------------------------------------------------------------------

/** The site's name in the reader's language. */
const siteName = () => t(state.config?.siteName || 'Pondering on Plateaus');
/** A tag's name in the reader's language (tags keep their own names underneath: filters and rivers use them). */
const tagLabel = (tag) => state.labels?.tags?.[tag] || tag;
// A map still being translated is looked at again shortly, a few times.
let translationChecks = 0;
function awaitTranslations(graph) {
  if (!graph.translation?.pending || translationChecks >= 4) return;
  translationChecks += 1;
  setTimeout(() => refreshGraph({ animate: false }), 6000 * translationChecks);
}

function useGraph(graph, { animate = false } = {}) {
  const sources = graph.sources || [];
  const citations = graph.citations || [];
  const signature = JSON.stringify([graph.articles.map((a) => [a.id, a.title, a.summary, a.updated_at, a.tags, a.words]), graph.flows, sources, citations, graph.map?.rev, graph.labels]);
  awaitTranslations(graph);
  if (signature === state.signature) return false;
  state.signature = signature;
  state.labels = graph.labels || null;
  // Search finds a piece by its tags in either language.
  for (const a of graph.articles) a.tag_labels = (a.tags || []).map(tagLabel);
  state.articles = graph.articles;
  state.index = buildIndex(graph.articles, graph.flows, sources, citations);
  state.facets = facets(graph.articles);
  // While the admin edits the map, their unsaved version stays on screen.
  if (!state.editor) state.mapDoc = graph.map || null;
  map.setData(state.index, { animate, map: state.editor ? undefined : graph.map, labels: state.labels });
  els.empty.hidden = graph.articles.length > 0;
  const n = graph.articles.length;
  const f = state.index.edges.length;
  els.legendCount.textContent = `${tp(n, '{n} piece', '{n} pieces')}, ${tp(f, '{n} flow', '{n} flows')}`;
  els.legend.classList.toggle('no-hubs', !graph.articles.some((a) => degree(state.index, a.id) >= 4));
  els.legend.classList.toggle('no-refs', state.index.sources.size === 0);
  if (state.selected && !state.index.byId.has(state.selected)) closeDrawer();
  else if (state.selected) map.setState({ highlight: highlightFor(state.index, state.selected) });
  applyFilters();
  return true;
}

async function refreshGraph({ animate = false } = {}) {
  try {
    const graph = await api.graph({ fresh: true, lang });
    state.lastFetch = Date.now();
    return useGraph(graph, { animate });
  } catch {
    return false;
  }
}

// Coming back to the tab (for example after approving a piece in /admin) re-reads the map.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && state.config && Date.now() - state.lastFetch > 20000) refreshGraph({ animate: true });
});

// --- the map editor (admin only): /?edit in the tab where the admin key was entered ----------

async function startEditor() {
  const key = adminKey.get();
  if (!key) {
    notice(t('The map editor is for the admin: enter the admin key on the admin page first, then open the editor from there.'));
    return;
  }
  closeDrawer();
  try {
    const { openEditor } = await import('/js/editor.js');
    state.editor = true;
    await openEditor({
      map,
      key,
      showPlateaus: () => setLayer('plateau', { remember: false }),
      onSaved: (doc) => {
        state.mapDoc = doc;
        state.signature = null; // the next look at the map takes the saved version
      },
      adminHref: '/admin',
    });
    // Every piece in view beside the editor's panel.
    map.fit({ duration: 0 });
  } catch (err) {
    state.editor = false;
    notice(err.message);
  }
}

async function start() {
  try {
    // Labels are measured in the pixel font, so it has to be ready first.
    await Promise.race([Promise.all([document.fonts.load('19px VT323'), document.fonts.load('10px "Press Start 2P"')]), new Promise((r) => setTimeout(r, 2500))]).catch(() => {});
    const [config, graph] = await Promise.all([api.config(), api.graph({ fresh: Boolean(adminKey.get()), lang })]);
    state.config = config;
    state.lastFetch = Date.now();
    document.title = siteName();
    els.siteTitle.textContent = siteName();
    if (adminKey.get()) els.adminLink.hidden = false;
    // Choose the layer before the first drawing, so only one is ever built at start.
    map.setMode(state.layer);
    for (const [name, button] of Object.entries(layerButtons)) button.setAttribute('aria-pressed', String(name === state.layer));
    els.legend.classList.toggle('mode-plateau', state.layer === 'plateau');
    useGraph(graph);
    setRefsVisible(state.showRefs);
    startHerd(config);
    map.fit({ duration: 0 });
    route();
    if (new URLSearchParams(location.search).has('edit')) startEditor();
  } catch (err) {
    notice(`${err.message} `, {
      sticky: true,
      action: h('button', { type: 'button', class: 'link-button', text: t('Try again'), onclick: () => location.reload() }),
    });
  }
}

// Exposed for automated checks; harmless for readers.
window.__flows = { map, state };

start();

// --- the shepherd and the herd -----------------------------------------------------------

let herd = null;
let panel = null;

function wearOutfit() {
  map.shepherd.setOutfit(herd.outfit);
  rail.setOutfit(herd.outfit);
}

/** Pieces read to the end are toned down on the map. */
const markRead = () => map.setRead(herd ? herd.animals().map((a) => a.id) : []);

function startHerd(config) {
  herd = createHerd({
    onChange: (event) => {
      map.shepherd.setHerd(herd.animals());
      markRead();
      wearOutfit();
      panel?.render();
      if (event?.loggedOut) notice(t('You’ve been logged out of your shepherd here (it was deleted, or its passphrase changed). Your herd is still in this browser.'));
    },
  });
  panel = createShepherdPanel({
    root: els.shepherd,
    herd,
    config,
    onLogin: () => {
      if (herd.at && !map.shepherd.placed) map.shepherd.placeAt(herd.at);
      if (state.reading) rail.show({ kind: animalFor(state.reading.id), owned: herd.hasRead(state.reading.id) });
    },
    onLogout: () => {
      map.shepherd.clear();
      map.shepherd.setHerd([]);
      markRead();
    },
    onReset: () => {
      map.shepherd.clear();
      map.shepherd.setHerd([]);
      markRead();
    },
  });
  map.shepherd.setHerd(herd.animals());
  markRead();
  wearOutfit();
  // Back where the shepherd last stood (shown once the landscape is drawn).
  if (herd.at) map.shepherd.placeAt(herd.at);
  // A logged-in shepherd picks up what they read on their other devices.
  if (herd.account) herd.refresh();
}
