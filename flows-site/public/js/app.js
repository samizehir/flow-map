// The home page: the map, search, filters, the reading panel and the submit form.

import { api, adminKey } from './api.js';
import { h, clear, $, byline, storage } from './dom.js';
import { authorKey, buildIndex, facets, highlightFor, search } from './graph.js';
import { createMap } from './map.js';
import { renderReader } from './reader.js';
import { mountArticleForm } from './form.js';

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
  adminLink: $('#admin-link'),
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
};

const map = createMap(els.map, {
  onSelect: (id) => (id ? select(id) : state.drawer === 'reader' && closeDrawer()),
  insets: drawerInsets,
});

// --- drawer --------------------------------------------------------------------

const topbar = $('.topbar');
function drawerInsets() {
  // The map is drawn under the top bar; keep content out from beneath it.
  let top = topbar.getBoundingClientRect().bottom;
  if (!els.activeFilters.hidden) top = Math.max(top, els.activeFilters.getBoundingClientRect().bottom + 4);
  if (els.drawer.hidden) return { top, right: 0, bottom: 0 };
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
  updateLegend();
  syncInsets();
  if (push && location.pathname !== '/') history.pushState(null, '', '/');
  document.title = state.config?.siteName || 'Thought Flows';
  if (wasSelected && state.returnFocus === wasSelected) map.focusNode(wasSelected);
}

function syncInsets() {
  const inset = drawerInsets();
  document.documentElement.style.setProperty('--inset-bottom', `${inset.bottom}px`);
  document.documentElement.style.setProperty('--inset-right', `${inset.right}px`);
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
  const heading = renderReader(els.drawerBody, {
    article,
    index: state.index,
    hl,
    onSelect: (next) => select(next),
    onTag: (tag) => setFilter('tags', tag, true),
    onAuthor: (a) => setFilter('authors', authorKey(a), true),
    onEdit: (a) => openAuthorEdit(a),
  });
  els.drawerBody.scrollTop = 0;
  heading.focus({ preventScroll: true });
  updateLegend();
  if (push && location.pathname !== `/a/${id}`) history.pushState({ id }, '', `/a/${id}`);
  document.title = `${article.title} · ${state.config.siteName}`;
  if (fly) requestAnimationFrame(() => map.flyTo(id));
}

function openSubmit({ push = true } = {}) {
  state.selected = null;
  map.setState({ selected: null, highlight: null });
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
    els.activeFilters.append(h('button', { type: 'button', class: 'chip chip-on', 'aria-label': `Remove filter ${c.label}`, onclick: () => setFilter(c.kind, c.value, false) }, c.label, h('span', { 'aria-hidden': 'true', text: ' ×' })));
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

$('#theme-toggle').addEventListener('click', () => {
  const root = document.documentElement;
  const current = root.dataset.theme || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const next = current === 'dark' ? 'light' : 'dark';
  root.dataset.theme = next;
  local.set('tf-theme', next);
});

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
  els.notice.append(h('span', { text: message }), action);
  els.notice.hidden = false;
  clearTimeout(noticeTimer);
  if (!sticky) noticeTimer = setTimeout(() => (els.notice.hidden = true), 6000);
}

// --- data --------------------------------------------------------------------------------

function useGraph(graph, { animate = false } = {}) {
  const signature = JSON.stringify([graph.articles.map((a) => [a.id, a.title, a.updated_at, a.tags]), graph.flows]);
  if (signature === state.signature) return false;
  state.signature = signature;
  state.articles = graph.articles;
  state.index = buildIndex(graph.articles, graph.flows);
  state.facets = facets(graph.articles);
  map.setData(state.index, { animate });
  els.empty.hidden = graph.articles.length > 0;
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
    useGraph(graph);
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
