// The home page: the map, search, filters, the reading panel and the submit form.

import { api, adminKey } from './api.js';
import { h, clear, $, byline, storage, append } from './dom.js';
import { authorKey, buildIndex, degree, facets, highlightFor, search } from './graph.js';
import { createMap } from './map.js';
import { renderReader } from './reader.js';
import { mountArticleForm } from './form.js';
import { createHerd } from './herd.js';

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
  herdButton: $('#herd-button'),
  herdCount: $('#herd-count'),
  herdPanel: $('#herd-panel'),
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
  if (els.drawer.hidden) return { top, right: 0, bottom: chrome };
  return mobile.matches ? { top, right: 0, bottom: els.drawer.offsetHeight } : { top, right: els.drawer.offsetWidth, bottom: 0 };
}

function openDrawer(kind) {
  state.drawer = kind;
  els.drawer.hidden = false;
  els.drawer.dataset.kind = kind;
  els.drawer.setAttribute('aria-label', kind === 'reader' ? 'Reading panel' : 'Submission form');
  document.body.classList.add('drawer-open');
  syncInsets();
}

function closeDrawer({ push = true } = {}) {
  const wasSelected = state.selected;
  state.drawer = null;
  state.selected = null;
  els.drawer.hidden = true;
  els.drawer.classList.remove('expanded');
  els.drawerExpand.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('drawer-open');
  clear(els.drawerBody);
  map.setState({ selected: null, highlight: null });
  map.setFlowPopups(null);
  map.follow(false);
  state.reading = null;
  updateLegend();
  syncInsets();
  if (push && location.pathname !== '/') history.pushState(null, '', '/');
  document.title = state.config?.siteName || 'Thought Flows';
  if (wasSelected && state.returnFocus === wasSelected) map.focusNode(wasSelected);
}

// CSS insets track the drawer only (they lift the controls and toasts above it).
function syncInsets() {
  const open = !els.drawer.hidden;
  const bottom = open && mobile.matches ? els.drawer.offsetHeight : 0;
  const right = open && !mobile.matches ? els.drawer.offsetWidth : 0;
  document.documentElement.style.setProperty('--inset-bottom', `${bottom}px`);
  document.documentElement.style.setProperty('--inset-right', `${right}px`);
}

els.drawerClose.addEventListener('click', () => closeDrawer());
els.drawerExpand.addEventListener('click', () => {
  const expanded = els.drawer.classList.toggle('expanded');
  els.drawerExpand.setAttribute('aria-expanded', String(expanded));
  els.drawerExpand.setAttribute('aria-label', expanded ? 'Shrink panel' : 'Expand panel');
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
    notice('That piece isn’t on the map. It may be awaiting approval, or it was withdrawn.');
    if (location.pathname !== '/') history.replaceState(null, '', '/');
    return;
  }
  state.selected = id;
  state.returnFocus = document.activeElement?.closest?.('.node') ? id : null;
  const hl = highlightFor(state.index, id);
  map.setState({ selected: id, highlight: hl });
  openDrawer('reader');
  // The shepherd sets off for this piece's plateau; reading moves them along.
  state.reading = { id, title: article.title, progress: 0, done: false, loaded: false };
  map.shepherd.headTo(id);
  map.follow(true);
  map.setFlowPopups(flowPopups(id, hl));
  const heading = renderReader(els.drawerBody, {
    article,
    index: state.index,
    onTag: (tag) => setFilter('tags', tag, true),
    onAuthor: (a) => setFilter('authors', authorKey(a), true),
    onEdit: (a) => openAuthorEdit(a),
    onSourceHover: (sourceId) => map.highlightSource(sourceId),
    onSourceOpen: (sourceId) => visitSource(sourceId),
    onLoaded: () => readingLoaded(id),
  });
  els.drawerBody.scrollTop = 0;
  heading.focus({ preventScroll: true });
  updateLegend();
  if (push && location.pathname !== `/a/${id}`) history.pushState({ id }, '', `/a/${id}`);
  document.title = `${article.title} · ${state.config.siteName}`;
  if (fly) requestAnimationFrame(() => map.flyToReader(id));
}

// --- reading: the shepherd, the herd and the pop-ups ------------------------------------

/** Prior and onward flows for the map pop-ups. */
function flowPopups(id, hl) {
  const entry = (f) => ({ id: f.id, title: state.index.byId.get(f.id).title, note: f.note });
  const up = state.index.parents.get(id).map(entry);
  const down = state.index.children.get(id).map(entry);
  return { anchor: id, up, down, moreUp: hl.up.size - up.length, moreDown: hl.down.size - down.length, loops: hl.loops };
}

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
  map.shepherd.setProgress(r.progress);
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
    return reachEnd(r);
  }
  const begin = performance.now();
  const step = (now) => {
    if (state.reading !== r) return;
    const p = Math.min(1, (now - begin) / 1600);
    map.shepherd.setProgress(p);
    if (p < 1) requestAnimationFrame(step);
    else reachEnd(r);
  };
  requestAnimationFrame(step);
}

function reachEnd(r) {
  if (r.done) return;
  r.done = true;
  herd.setAt({ kind: 'article', id: r.id });
  const animal = herd.addRead(r.id);
  if (animal) notice(`A ${animal.kind} from “${r.title}” joins your herd: ${herd.count} ${herd.count === 1 ? 'animal' : 'animals'}.`);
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
  map.setFlowPopups(null);
  map.follow(false);
  updateLegend();
  openDrawer('form');
  const heading = mountArticleForm(els.drawerBody, {
    mode: 'new',
    articles: sortedArticles(),
    tagCounts: state.facets.tags,
    config: state.config,
    adminKey: adminKey.get(),
    onCancel: () => closeDrawer(),
    onDone: async (result) => {
      if (result.status !== 'published') return;
      await refreshGraph({ animate: true });
      select(result.id);
    },
  });
  els.drawerBody.scrollTop = 0;
  heading?.focus({ preventScroll: true });
  if (push && location.pathname !== '/submit') history.pushState(null, '', '/submit');
  document.title = `Submit · ${state.config.siteName}`;
}

async function openAuthorEdit(article) {
  try {
    const full = await api.article(article.id);
    openDrawer('form');
    const heading = mountArticleForm(els.drawerBody, {
      mode: 'author-edit',
      article: full,
      articles: sortedArticles(),
      tagCounts: state.facets.tags,
      config: state.config,
      adminKey: adminKey.get(),
      onCancel: () => select(article.id, { push: false, fly: false }),
      onDone: async (result) => {
        if (result.status === 'withdrawn') {
          await refreshGraph({ animate: true });
          if (location.pathname !== '/') history.pushState(null, '', '/');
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
  if (legacy) history.replaceState(null, '', `/a/${legacy[1]}`);
  const m = location.pathname.match(/^\/a\/([0-9a-z]{10})\/?$/);
  if (m) return select(m[1], { push: false });
  if (/^\/submit\/?$/.test(location.pathname)) return openSubmit({ push: false });
  if (state.drawer) closeDrawer({ push: false });
}
window.addEventListener('popstate', route);

document.addEventListener('click', (e) => {
  const a = e.target.closest?.('a[href]');
  if (!a || a.target || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin) return;
  if (url.pathname === '/submit') {
    e.preventDefault();
    openSubmit();
  } else if (url.pathname === '/' && a === els.siteTitle) {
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
          h('span', { class: 'result-meta' }, byline(a), a.tags?.length ? ` · ${a.tags.slice(0, 3).join(', ')}` : ''),
        ),
      ),
    );
  }
  if (!found.length && els.search.value.trim()) els.results.append(h('li', { class: 'no-results', text: 'Nothing matches.' }));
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
    ...[...state.filters.tags].map((t) => ({ kind: 'tags', value: t, label: t })),
    ...[...state.filters.authors].map((a) => ({ kind: 'authors', value: a, label: authorLabel(a) })),
  ];
  els.activeFilters.hidden = !chips.length;
  if (!chips.length) return;
  els.activeFilters.append(h('span', { class: 'hint', text: 'Showing:' }));
  for (const c of chips) {
    els.activeFilters.append(h('button', { type: 'button', class: 'chip chip-on', 'aria-label': `Remove filter ${c.label}`, onclick: () => setFilter(c.kind, c.value, false) }, c.label, h('span', { class: 'chip-x', 'aria-hidden': 'true', text: '×' })));
  }
  els.activeFilters.append(
    h('button', {
      type: 'button',
      class: 'link-button',
      text: 'Clear',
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
    h('div', { class: 'filter-group' }, h('h2', { text: title }), items.length ? h('div', { class: 'chips' }, items) : h('p', { class: 'hint', text: 'None yet.' }));
  els.filterPanel.append(
    h(
      'div',
      { class: 'filter-group layer-switch' },
      h('h2', { text: 'Layers' }),
      h(
        'label',
        { class: 'switch' },
        (() => {
          const box = h('input', { type: 'checkbox', checked: state.showRefs, onchange: (e) => setRefsVisible(e.target.checked) });
          return box;
        })(),
        h('span', { class: 'ref-glyph', 'aria-hidden': 'true' }),
        h('span', { text: `References (${state.index?.sources.size || 0})` }),
        h('span', { class: 'hint', text: ' sources the pieces cite, drawn small beside them' }),
      ),
    ),
    group(
      'Tags',
      state.facets.tags.map(({ tag, count }) =>
        h('button', { type: 'button', class: 'chip', dataset: { key: `t:${tag}` }, 'aria-pressed': String(state.filters.tags.has(tag)), onclick: () => setFilter('tags', tag) }, tag, h('span', { class: 'chip-count', text: String(count) })),
      ),
    ),
    group(
      'Authors',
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

$('#zoom-in').addEventListener('click', () => map.zoomBy(1.35));
$('#zoom-out').addEventListener('click', () => map.zoomBy(1 / 1.35));
$('#zoom-fit').addEventListener('click', () => map.fit(state.matched?.size ? { ids: state.matched } : {}));

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
const currentTheme = () => document.documentElement.dataset.theme || (systemDark.matches ? 'dark' : 'light');
function labelThemeToggle() {
  // The button names where it takes you: "Night" by day, "Day" by night.
  els.themeToggle.textContent = currentTheme() === 'dark' ? 'Day' : 'Night';
}
els.themeToggle.addEventListener('click', () => {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  local.set('tf-theme', next);
  labelThemeToggle();
});
systemDark.addEventListener('change', labelThemeToggle);
labelThemeToggle();

document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (e.key === '/' && !typing) {
    e.preventDefault();
    els.search.focus();
  } else if (e.key === 'Escape' && !typing) {
    if (!els.filterPanel.hidden) toggleFilterPanel(false);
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

function useGraph(graph, { animate = false } = {}) {
  const sources = graph.sources || [];
  const citations = graph.citations || [];
  const signature = JSON.stringify([graph.articles.map((a) => [a.id, a.title, a.updated_at, a.tags]), graph.flows, sources, citations]);
  if (signature === state.signature) return false;
  state.signature = signature;
  state.articles = graph.articles;
  state.index = buildIndex(graph.articles, graph.flows, sources, citations);
  state.facets = facets(graph.articles);
  map.setData(state.index, { animate });
  els.empty.hidden = graph.articles.length > 0;
  const n = graph.articles.length;
  const f = state.index.edges.length;
  els.legendCount.textContent = `${n} piece${n === 1 ? '' : 's'}, ${f} flow${f === 1 ? '' : 's'}`;
  els.legend.classList.toggle('no-hubs', !graph.articles.some((a) => degree(state.index, a.id) >= 4));
  els.legend.classList.toggle('no-refs', state.index.sources.size === 0);
  if (state.selected && !state.index.byId.has(state.selected)) closeDrawer();
  else if (state.selected) map.setState({ highlight: highlightFor(state.index, state.selected) });
  applyFilters();
  return true;
}

async function refreshGraph({ animate = false } = {}) {
  try {
    const graph = await api.graph({ fresh: true });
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

async function start() {
  try {
    const [config, graph] = await Promise.all([api.config(), api.graph({ fresh: Boolean(adminKey.get()) })]);
    state.config = config;
    state.lastFetch = Date.now();
    document.title = config.siteName;
    els.siteTitle.textContent = config.siteName;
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
  } catch (err) {
    notice(`${err.message} `, {
      sticky: true,
      action: h('button', { type: 'button', class: 'link-button', text: 'Try again', onclick: () => location.reload() }),
    });
  }
}

// Exposed for automated checks; harmless for readers.
window.__flows = { map, state };

start();

// --- the herd ------------------------------------------------------------------------------

let herd = null;

function startHerd(config) {
  herd = createHerd({
    siteSalt: config.siteSalt,
    onChange: () => {
      renderHerdButton();
      map.shepherd.setHerd(herd.animals());
      if (!els.herdPanel.hidden) renderHerdPanel();
    },
  });
  map.shepherd.setHerd(herd.animals());
  // Back where the shepherd last stood (shown once the landscape is drawn).
  if (herd.at) map.shepherd.placeAt(herd.at);
  renderHerdButton();
}

function renderHerdButton() {
  const n = herd.count;
  els.herdCount.textContent = String(n);
  $('#drawer-herd-count').textContent = String(n);
  $('#drawer-herd').setAttribute('aria-label', `Your herd: ${n} ${n === 1 ? 'animal' : 'animals'}`);
  els.herdButton.setAttribute('aria-label', `Your herd: ${n} ${n === 1 ? 'animal' : 'animals'}${herd.linked ? ', linked' : ''}`);
  els.herdButton.classList.toggle('is-linked', herd.linked);
}

function renderHerdPanel() {
  clear(els.herdPanel);
  const n = herd.count;
  const status = h('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const kinds = herd.animals().reduce((m, a) => ((m[a.kind] = (m[a.kind] || 0) + 1), m), {});
  const tally = ['sheep', 'cow', 'goat'].filter((k) => kinds[k]).map((k) => `${kinds[k]} ${k === 'sheep' ? 'sheep' : `${k}${kinds[k] === 1 ? '' : 's'}`}`);
  append(
    els.herdPanel,
    h('h2', { text: 'Your herd' }),
    h('p', { class: 'herd-lede', text: n ? `${n} ${n === 1 ? 'animal' : 'animals'} (${tally.join(', ')}): one for every piece you have read to the end.` : 'Read a piece to the end and an animal joins your shepherd.' }),
    h('p', { class: 'hint', text: 'Your herd lives in this browser. The site does not see it unless you link it below.' }),
  );
  if (herd.linked) {
    append(
      els.herdPanel,
      h('p', { class: 'herd-linked', text: 'Linked: the pieces you have read are kept on the site under your passphrase, so your herd follows you to other devices.' }),
      h(
        'div',
        { class: 'herd-actions' },
        h('button', { type: 'button', class: 'button small', text: 'Unlink this device', onclick: () => herd.unlink() }),
        h('button', {
          type: 'button',
          class: 'button small danger',
          text: 'Delete it from the site',
          onclick: async () => {
            try {
              await herd.forgetOnSite();
              status.textContent = 'Deleted from the site. Your herd is still here, in this browser.';
            } catch (err) {
              status.textContent = err.message;
            }
          },
        }),
      ),
    );
  } else if (state.config.signing) {
    const pass = h('input', { type: 'password', id: 'herd-pass', autocomplete: 'off', spellcheck: 'false' });
    const form = h(
      'form',
      { class: 'herd-link' },
      h('label', { for: 'herd-pass', text: 'Keep it on other devices' }),
      h('p', { class: 'hint', text: 'Choose a long passphrase (12+ characters) and enter the same one on your other devices. Your browser sends only a key made from it; the site keeps the list of pieces you have read under that key. Anyone who guesses the passphrase could see the list.' }),
      h('div', { class: 'herd-row' }, pass, h('button', { type: 'submit', class: 'button small primary', text: 'Link' })),
    );
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (pass.value.trim().length < 12) {
        status.textContent = 'Use at least 12 characters.';
        return;
      }
      status.textContent = 'Linking…';
      try {
        await herd.link(pass.value);
        if (herd.at && !map.shepherd.placed) map.shepherd.placeAt(herd.at);
        status.textContent = '';
      } catch (err) {
        status.textContent = err.message;
      }
    });
    append(els.herdPanel, form);
  }
  append(
    els.herdPanel,
    status,
    h(
      'div',
      { class: 'herd-actions herd-reset' },
      h('button', {
        type: 'button',
        class: 'link-button',
        text: 'Start a new herd',
        onclick: () => {
          if (!window.confirm('Start a new herd? The animals in this browser go, and this device is unlinked.')) return;
          herd.reset();
          map.shepherd.clear();
          map.shepherd.setHerd([]);
        },
      }),
    ),
  );
}

function toggleHerdPanel(open = els.herdPanel.hidden) {
  if (open) renderHerdPanel();
  els.herdPanel.hidden = !open;
  els.herdButton.setAttribute('aria-expanded', String(open));
  if (open) toggleFilterPanel(false);
}
els.herdButton.addEventListener('click', () => toggleHerdPanel());
$('#drawer-herd').addEventListener('click', () => toggleHerdPanel());
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#herd-panel, #herd-button, #drawer-herd')) toggleHerdPanel(false);
});
