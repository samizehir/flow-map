// /admin: the moderation queue, proposed edits, published and hidden pieces,
// and sample content. The admin key is kept in sessionStorage only.

import { api, adminKey } from './api.js';
import { h, clear, $, byline, formatDate, append } from './dom.js';
import { renderMarkdown } from './markdown.js';
import { mountArticleForm } from './form.js';
import { facets } from './graph.js';
import { describeSource } from './sources.js';
import { CONNECTION_KINDS, KINDS } from './connections.js';

const root = $('#admin');
const noticeEl = $('#notice');
let key = adminKey.get();
let config = null;
let graph = { articles: [], flows: [] };
let accounts = new Map(); // shepherd accounts by id, with their passphrases
let mapDoc = null; // themes, painted rivers, placed pieces (lib/mapdoc.js)

function notice(message) {
  clear(noticeEl);
  noticeEl.append(h('span', { text: message }));
  noticeEl.hidden = false;
  setTimeout(() => (noticeEl.hidden = true), 5000);
}

// --- sign in -----------------------------------------------------------------------

function showLogin(message = '') {
  clear(root);
  const input = h('input', { type: 'password', id: 'admin-key', autocomplete: 'current-password', spellcheck: 'false', required: true });
  const form = h(
    'form',
    { class: 'admin-login' },
    h('div', { class: 'field' }, h('label', { for: 'admin-key', text: 'Admin key' }), input),
    h('button', { type: 'submit', class: 'button primary', text: 'Open' }),
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    key = input.value.trim();
    try {
      await api.admin.status(key);
      adminKey.set(key);
      await load();
    } catch (err) {
      key = null;
      showLogin(err.message);
    }
  });
  append(
    root,
    h('h1', { text: 'Admin' }),
    h('p', { class: 'lede', text: 'Enter the ADMIN_KEY you set in Cloudflare. It is kept only in this browser tab and forgotten when the tab closes.' }),
    form,
    message ? h('p', { class: 'field-error', role: 'alert', text: message }) : null,
  );
  input.focus();
}

// --- dashboard ---------------------------------------------------------------------

async function load() {
  const [status, pending, published, rejected, g, shepherds] = await Promise.all([
    api.admin.status(key),
    api.admin.pending(key),
    api.admin.list(key, 'published'),
    api.admin.list(key, 'rejected'),
    api.graph({ fresh: true }),
    api.admin.accounts(key),
  ]);
  graph = g;
  mapDoc = g.map;
  accounts = new Map(shepherds.accounts.map((acc) => [acc.id, acc]));
  clear(root);

  const c = status.counts;
  root.append(
    h('h1', { text: 'Admin' }),
    h(
      'p',
      { class: 'counts' },
      `${c.published} published · ${c.pending} waiting · ${c.revisions} proposed edit${c.revisions === 1 ? '' : 's'} · ${c.rejected} hidden · ${c.sources} reference${c.sources === 1 ? '' : 's'} · ${c.shepherds} shepherd${c.shepherds === 1 ? '' : 's'} · `,
      h('button', {
        type: 'button',
        class: 'link-button',
        text: 'Forget key',
        onclick: () => {
          adminKey.clear();
          key = null;
          showLogin();
        },
      }),
    ),
    h('h2', { text: 'Setup' }),
    h('ul', { class: 'status-list' }, status.checks.map((ch) => h('li', { class: ch.ok ? '' : 'bad' }, h('strong', { text: `${ch.name}: ` }), ch.message))),
  );

  root.append(mapSection());

  root.append(h('h2', { text: `Waiting for approval (${pending.articles.length})` }));
  root.append(pending.articles.length ? h('div', { class: 'cards' }, pending.articles.map(pendingCard)) : h('p', { class: 'hint', text: 'Nothing waiting.' }));

  root.append(h('h2', { text: `Proposed edits (${pending.revisions.length})` }));
  root.append(pending.revisions.length ? h('div', { class: 'cards' }, pending.revisions.map(revisionCard)) : h('p', { class: 'hint', text: 'No edits waiting.' }));

  root.append(h('h2', { text: `Published (${published.articles.length})` }));
  root.append(
    published.articles.length
      ? h('ul', { class: 'row-list' }, published.articles.map((a) => row(a, [btn('Edit', () => openEditor(a.id)), btn('Unpublish', () => act(() => api.admin.reject(key, a.id), `Hide “${a.title}” from the map? You can publish it again later.`)), btn('Delete', () => act(() => api.admin.remove(key, a.id), `Delete “${a.title}” for good, with every flow touching it?`), 'danger')])))
      : h('p', { class: 'hint', text: 'Nothing published yet.' }),
  );

  root.append(h('h2', { text: `Hidden (${rejected.articles.length})` }));
  root.append(
    rejected.articles.length
      ? h('ul', { class: 'row-list' }, rejected.articles.map((a) => row(a, [btn('Publish', () => act(() => api.admin.publish(key, a.id))), btn('Edit', () => openEditor(a.id)), btn('Delete', () => act(() => api.admin.remove(key, a.id), `Delete “${a.title}” for good?`), 'danger')])))
      : h('p', { class: 'hint', text: 'Nothing hidden.' }),
  );

  root.append(h('h2', { text: `Shepherds (${shepherds.accounts.length})` }));
  root.append(
    h('p', { class: 'hint', text: 'Accounts readers created to sign pieces and keep their herd on several devices. Passphrases are stored encrypted; show one only to help its owner.' }),
    shepherds.accounts.length
      ? h(
          'ul',
          { class: 'row-list shepherd-list' },
          shepherds.accounts.map((acc) =>
            h(
              'li',
              {},
              h(
                'div',
                { class: 'row-title' },
                h('span', {}, acc.username, h('span', { class: 'mark', text: ` ◆${acc.signature}` })),
                h('div', { class: 'hint', text: `since ${formatDate(acc.created_at)} · ${acc.pieces} piece${acc.pieces === 1 ? '' : 's'} · ${acc.herd} in the herd` }),
                passphraseReveal(acc),
              ),
              [btn('Delete', () => act(() => api.admin.removeAccount(key, acc.id), `Delete the shepherd “${acc.username}”? Their herd, outfit and passphrase go; their pieces stay up.`), 'danger')],
            ),
          ),
        )
      : h('p', { class: 'hint', text: 'No shepherds yet.' }),
  );

  root.append(
    h('h2', { text: 'Sample articles' }),
    c.samples
      ? h('p', {}, `${c.samples} sample article${c.samples === 1 ? ' is' : 's are'} on the map. `, btn('Remove sample articles', () => act(() => api.admin.clearSamples(key), 'Remove every sample article and its flows?'), 'danger'))
      : h('p', {}, 'No sample articles. ', btn('Load sample articles', () => act(() => api.admin.loadSamples(key)))),
  );
}

// --- the map: themes, painted rivers, pieces placed by hand ---------------------------

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join('');

async function saveMapDoc(change, done = 'Saved.') {
  const next = JSON.parse(JSON.stringify(mapDoc));
  change(next);
  try {
    mapDoc = await api.admin.saveMap(key, next);
    notice(done);
    await load();
  } catch (err) {
    notice(err.message);
    if (err.status === 401) showLogin(err.message);
  }
}

function mapSection() {
  const doc = mapDoc;
  const uses = (name) => graph.articles.filter((a) => (a.tags || []).includes(name)).length;
  const riverFor = (id) => doc.rivers.some((r) => r.theme === id);
  const input = h('input', { type: 'text', maxlength: 32, placeholder: 'e.g. cities', 'aria-label': 'New theme' });
  const add = () => {
    const name = input.value.trim().toLowerCase().replace(/\s+/g, ' ');
    if (name) saveMapDoc((d) => d.themes.push({ id: newId(), name }), `Added the theme “${name}”.`);
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      add();
    }
  });
  const placed = Object.keys(doc.positions).length;
  return h(
    'section',
    { class: 'map-admin' },
    h('h2', { text: 'Map' }),
    h('p', {
      class: 'hint',
      text: 'Themes are offered to writers as tags. Each theme can have a river you paint in the map editor; pieces tagged with it settle in its valley. Only you can move pieces: those you place stay put for every reader.',
    }),
    // One map, two looks: /?edit opens in the look this browser uses (look.js), and
    // the 8-bit / Classic switch in the editor changes only how the same map is drawn.
    h('p', {}, h('a', { class: 'button small primary', href: '/?edit', text: 'Edit the map' })),
    h('p', { class: 'hint', text: 'Classic and 8-bit are two looks of this one map: pieces you place and rivers you paint show the same in both. Switch looks while editing with the 8-bit / Classic button.' }),
    h(
      'p',
      { class: 'hint' },
      `${placed} piece${placed === 1 ? '' : 's'} placed by hand · ${doc.rivers.length} painted river${doc.rivers.length === 1 ? '' : 's'} · `,
      h(
        'label',
        { class: 'inline-check' },
        h('input', {
          type: 'checkbox',
          checked: doc.autoRivers !== false,
          onchange: (e) => saveMapDoc((d) => (d.autoRivers = e.target.checked), e.target.checked ? 'The map draws its own rivers again.' : 'Only painted rivers now.'),
        }),
        ' the map’s own rivers too',
      ),
    ),
    h('h3', { text: `Themes (${doc.themes.length})` }),
    doc.themes.length
      ? h(
          'ul',
          { class: 'row-list theme-list' },
          doc.themes.map((t) => {
            const n = uses(t.name);
            return h(
              'li',
              {},
              h('div', { class: 'row-title' }, h('span', { text: t.name }), h('div', { class: 'hint', text: `${n} piece${n === 1 ? '' : 's'} · ${riverFor(t.id) ? 'has a river' : 'no river yet'}` })),
              [
                btn('Rename', () => {
                  const name = window.prompt(`Rename “${t.name}” to:`, t.name)?.trim().toLowerCase().replace(/\s+/g, ' ');
                  if (name && name !== t.name) saveMapDoc((d) => (d.themes.find((x) => x.id === t.id).name = name), `Renamed; pieces tagged “${t.name}” are now tagged “${name}”.`);
                }),
                btn(
                  'Remove',
                  () => {
                    if (!window.confirm(`Remove the theme “${t.name}”${riverFor(t.id) ? ' and its river' : ''}? Pieces keep the tag.`)) return;
                    saveMapDoc((d) => {
                      d.themes = d.themes.filter((x) => x.id !== t.id);
                      d.rivers = d.rivers.filter((r) => r.theme !== t.id);
                    }, `Removed the theme “${t.name}”.`);
                  },
                  'danger',
                ),
              ],
            );
          }),
        )
      : h('p', { class: 'hint', text: 'No themes yet.' }),
    h('div', { class: 'theme-add' }, input, btn('Add theme', add)),
  );
}

const btn = (text, onclick, kind = '') => h('button', { type: 'button', class: `button small ${kind}`, text, onclick });

async function act(fn, confirmText) {
  if (confirmText && !window.confirm(confirmText)) return;
  try {
    await fn();
    await load();
  } catch (err) {
    notice(err.message);
    if (err.status === 401) showLogin(err.message);
  }
}

function meta(a) {
  return h('p', { class: 'meta' }, byline(a), ` · ${formatDate(a.created_at)}`, a.tags?.length ? ` · ${a.tags.join(', ')}` : '', a.sample ? ' · sample' : '');
}

/** A shepherd's passphrase, hidden until asked for. */
function passphraseReveal(acc) {
  if (!acc) return null;
  const out = h('code', { class: 'passphrase', hidden: true, text: acc.passphrase ?? '(can’t be read: the signing secret has changed)' });
  const toggle = h('button', {
    type: 'button',
    class: 'link-button',
    text: 'Show passphrase',
    onclick: () => {
      out.hidden = !out.hidden;
      toggle.textContent = out.hidden ? 'Show passphrase' : 'Hide';
    },
  });
  return h('div', { class: 'hint passphrase-line' }, toggle, ' ', out);
}

/** Who signed a piece: the shepherd account, with its passphrase for the admin. */
function signedBy(a) {
  const acc = a.account ? accounts.get(a.account) : null;
  if (!acc) return null;
  return h('div', { class: 'meta' }, `Signed by the shepherd ${acc.username} · `, passphraseReveal(acc));
}

function connectionSummary(list) {
  if (!list?.length) return null;
  const sorted = [...list].sort((x, y) => CONNECTION_KINDS.indexOf(x.kind) - CONNECTION_KINDS.indexOf(y.kind));
  return h(
    'p',
    { class: 'meta' },
    'Connections: ',
    sorted.map((c, i) => [i ? '; ' : '', h('span', { class: `kind-chip kind-${c.kind}`, text: KINDS[c.kind]?.label || c.kind }), ' ', h('span', { text: c.title || c.id }), c.note ? h('em', { text: ` (${c.note})` }) : null]),
  );
}

function referenceSummary(refs) {
  if (!refs?.length) return null;
  return h(
    'details',
    {},
    h('summary', { text: `References (${refs.length})` }),
    h(
      'ol',
      { class: 'ref-list' },
      refs.map((r) =>
        h(
          'li',
          {},
          h('a', { class: 'ref-title', href: r.url, target: '_blank', rel: 'noopener nofollow ugc', referrerpolicy: 'no-referrer', text: r.title }),
          h('span', { class: `ref-kind kind-${r.kind}`, text: describeSource(r) }),
          r.note ? h('span', { class: 'note', text: r.note }) : null,
        ),
      ),
    ),
  );
}

function bodyDetails(a, label = 'Read the body') {
  const details = h('details', {}, h('summary', { text: label }));
  details.addEventListener('toggle', () => {
    if (details.open && details.children.length === 1) details.append(h('div', { class: 'prose' }, a.body ? renderMarkdown(a.body) : h('p', { class: 'hint', text: '(no body)' })));
  }, { once: false });
  return details;
}

function pendingCard(a) {
  return h(
    'article',
    { class: 'card' },
    h('h3', { text: a.title }),
    meta(a),
    signedBy(a),
    a.summary ? h('p', { text: a.summary }) : null,
    connectionSummary(a.connections),
    a.external_url ? h('p', { class: 'meta' }, 'Link: ', h('a', { href: a.external_url, rel: 'noopener nofollow ugc', target: '_blank', referrerpolicy: 'no-referrer', text: a.external_url })) : null,
    referenceSummary(a.references),
    bodyDetails(a),
    h(
      'div',
      { class: 'actions' },
      btn('Approve', () => act(() => api.admin.publish(key, a.id)), 'primary'),
      btn('Edit', () => openEditor(a.id)),
      btn('Reject', () => act(() => api.admin.reject(key, a.id))),
      btn('Delete', () => act(() => api.admin.remove(key, a.id), `Delete “${a.title}” for good?`), 'danger'),
    ),
  );
}

function revisionCard({ revision: r, current: a }) {
  const changes = [];
  const compare = (label, before, after) => {
    if ((before || '') !== (after || '')) changes.push(h('li', {}, h('strong', { text: `${label}: ` }), h('del', { text: before || '(empty)' }), ' → ', h('ins', { text: after || '(empty)' })));
  };
  compare('Title', a.title, r.title);
  compare('Summary', a.summary, r.summary);
  compare('Link', a.external_url, r.external_url);
  compare('Tags', a.tags.join(', '), r.tags.join(', '));
  const connText = (l) => l.map((c) => `${KINDS[c.kind]?.label || c.kind}: ${graph.articles.find((x) => x.id === c.id)?.title || c.title || c.id}`).sort().join('; ');
  compare('Connections', connText(a.connections), connText(r.flows.connections));
  if (r.refs) {
    const refText = (list) => list.map((x, i) => `[${i + 1}] ${x.title} (${x.url})`).join('\n');
    compare('References', refText(a.references || []), refText(r.refs));
  }

  const diff = (a.body || '') !== (r.body || '') ? h('details', {}, h('summary', { text: 'Body changes' }), renderDiff(a.body || '', r.body || '')) : null;

  return h(
    'article',
    { class: 'card' },
    h('h3', { text: `Edit to “${a.title}”` }),
    h('p', { class: 'meta' }, 'Proposed by ', byline(a), ` · ${formatDate(r.created_at)}`),
    changes.length ? h('ul', {}, changes) : null,
    diff,
    !changes.length && !diff ? h('p', { class: 'hint', text: 'No visible changes.' }) : null,
    h(
      'div',
      { class: 'actions' },
      btn('Apply edit', () => act(() => api.admin.approveRevision(key, a.id)), 'primary'),
      btn('Discard', () => act(() => api.admin.discardRevision(key, a.id), 'Discard this proposed edit?')),
      h('a', { class: 'button small', href: `/a/${a.id}`, text: 'View current' }),
    ),
  );
}

function row(a, actions) {
  return h(
    'li',
    {},
    h(
      'div',
      { class: 'row-title' },
      a.status === 'published' ? h('a', { href: `/a/${a.id}`, text: a.title }) : h('span', { text: a.title }),
      ' ',
      a.sample ? h('span', { class: 'badge', text: 'sample' }) : null,
      ' ',
      a.has_revision ? h('span', { class: 'badge', text: 'edit waiting' }) : null,
      a.lang === 'tr' ? h('span', { class: 'badge', text: 'Turkish', title: 'Written in Turkish; English readers get a machine translation' }) : null,
      h('div', { class: 'hint' }, byline(a), ` · ${formatDate(a.created_at)}`),
      signedBy(a),
    ),
    actions,
  );
}

// --- line diff (for proposed edits) ----------------------------------------------------

function lineDiff(a, b) {
  const A = a.split('\n');
  const B = b.split('\n');
  if (A.length * B.length > 1_500_000) return null;
  const n = A.length;
  const m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) out.push([' ', A[i++], j++]);
    else if (dp[i + 1][j] >= dp[i][j + 1]) out.push(['-', A[i++]]);
    else out.push(['+', B[j++]]);
  }
  while (i < n) out.push(['-', A[i++]]);
  while (j < m) out.push(['+', B[j++]]);
  return out;
}

function renderDiff(before, after) {
  const ops = lineDiff(before, after);
  const pre = h('pre', { class: 'diff' });
  if (!ops) {
    pre.append('Too long to compare line by line. The proposed body:\n\n', after);
    return pre;
  }
  // Show changed lines with two lines of context; collapse long unchanged runs.
  const keep = ops.map(([op]) => op !== ' ');
  const near = ops.map((_, k) => keep.slice(Math.max(0, k - 2), k + 3).some(Boolean));
  let skipped = 0;
  ops.forEach(([op, text], k) => {
    if (!near[k]) return skipped++;
    if (skipped) pre.append(h('span', { class: 'hint', text: `  … ${skipped} unchanged line${skipped === 1 ? '' : 's'} …\n` }));
    skipped = 0;
    if (op === ' ') pre.append(`  ${text}\n`);
    else pre.append(h('span', { class: op === '+' ? 'add' : 'del', text: `${op} ${text}\n` }));
  });
  if (skipped) pre.append(h('span', { class: 'hint', text: `  … ${skipped} unchanged line${skipped === 1 ? '' : 's'} …` }));
  return pre;
}

// --- editor overlay ------------------------------------------------------------------------

async function openEditor(id) {
  try {
    const article = await api.admin.get(key, id);
    const sheet = h('div', { class: 'editor-sheet' });
    const overlay = h('div', { class: 'editor-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Edit article' }, sheet);
    const close = () => {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (e) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    document.body.append(overlay);
    const heading = mountArticleForm(sheet, {
      mode: 'admin-edit',
      article,
      articles: [...graph.articles].sort((a, b) => a.title.localeCompare(b.title)),
      tagCounts: facets(graph.articles).tags,
      themes: (mapDoc?.themes || []).map((t) => t.name),
      config,
      adminKey: key,
      onCancel: close,
      onDone: async () => {
        close();
        notice('Saved.');
        await load();
      },
    });
    heading?.focus();
  } catch (err) {
    notice(err.message);
  }
}

async function start() {
  try {
    config = await api.config();
  } catch (err) {
    clear(root);
    root.append(h('p', { class: 'error', text: err.message }));
    return;
  }
  if (!key) return showLogin();
  try {
    await load();
  } catch (err) {
    if (err.status === 401) adminKey.clear();
    showLogin(err.message);
  }
}

start();
