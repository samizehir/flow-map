// End-to-end acceptance checks from the brief, run against `npm run dev`.
//
//   npm run setup && npm run dev:fake-translator   (in one terminal, on a fresh .wrangler state)
//   npm run test:e2e                      (in another; needs Playwright + Chromium)
//
// Screenshots go to $SHOTS (default: ./test-results).

import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { SAMPLE_FLOWS } from '../lib/samples.js';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('Playwright is not installed. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}

const BASE = process.env.BASE || 'http://127.0.0.1:8788';
const ADMIN = process.env.ADMIN_KEY || 'local-admin-key-change-me-0123456789';
const SHOTS = process.env.SHOTS || 'test-results';
const STATE = process.env.WRANGLER_STATE || '.wrangler/state';
mkdirSync(SHOTS, { recursive: true });

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
const json = async (path, init = {}) => {
  const res = await fetch(BASE + path, init);
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
};
const adminPost = (path, body, method = 'POST') =>
  json(path, { method, headers: { 'content-type': 'application/json', 'x-admin-key': ADMIN }, body: body ? JSON.stringify(body) : undefined });

// Expected lineage for "The map is a claim" (sample0003), computed independently of the app.
// Related ideas have no direction, so they are not part of anyone's lineage.
function bfs(start, dir, flows = SAMPLE_FLOWS) {
  const next = new Map();
  for (const [s, t, , kind] of flows) {
    if (kind === 'related') continue;
    const [a, b] = dir === 'up' ? [t, s] : [s, t];
    if (!next.has(a)) next.set(a, []);
    next.get(a).push(b);
  }
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) for (const n of next.get(queue.shift()) || []) if (!seen.has(n)) (seen.add(n), queue.push(n));
  seen.delete(start);
  return [...seen].sort();
}

const browser = await chromium.launch();
// Newcomers see the plateau layer. The checks in sections 1-12 were written for the
// network layer, so their contexts start there; section 13 checks the plateau layer
// with a context that keeps the default.
const freshContext = browser.newContext.bind(browser);
browser.newContext = async (opts) => {
  const c = await freshContext(opts);
  await c.addInitScript(() => {
    try {
      if (!localStorage.getItem('tf-layer')) localStorage.setItem('tf-layer', 'network');
    } catch {
      /* storage blocked */
    }
  });
  return c;
};
const errors = [];
const watch = (page, label) => {
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/challenges\.cloudflare\.com|ERR_TUNNEL|ERR_CONNECTION|Failed to load resource/.test(m.text()) && errors.push(`${label}: ${m.text()}`));
};

try {
  // ---------------------------------------------------------------- 1. map, clustering, stability
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const map = await ctx.newPage();
  watch(map, 'map');
  const thirdParty = [];
  map.on('request', (r) => !r.url().startsWith(BASE) && thirdParty.push(r.url()));
  await map.goto(BASE + '/');
  await map.waitForSelector('.node');
  const nodeCount = await map.locator('.node').count();
  check('Map renders the seed articles', nodeCount >= 12, `${nodeCount} nodes, ${await map.locator('.edge').count()} edges`);
  await map.screenshot({ path: join(SHOTS, '1-map.png') });

  const positions = () => map.evaluate(() => window.__flows.map.positions());
  const p1 = await positions();
  await map.reload();
  await map.waitForSelector('.node');
  const p2 = await positions();
  const drift = Math.max(...p1.map((a) => {
    const b = p2.find((x) => x.id === a.id);
    return Math.hypot(a.x - b.x, a.y - b.y);
  }));
  check('Layout is identical between reloads', drift < 1e-6, `max drift ${drift}`);

  const clustering = await map.evaluate(async () => {
    const G = await import('/js/graph.js');
    const { index } = window.__flows.state;
    const pos = new Map(window.__flows.map.positions().map((p) => [p.id, p]));
    const d = (a, b) => Math.hypot(pos.get(a).x - pos.get(b).x, pos.get(a).y - pos.get(b).y);
    const ids = [...pos.keys()];
    const related = [...index.edges.map((e) => [e.source, e.target]), ...G.similarityPairs(index).map((p) => [p.source, p.target])];
    const isRelated = new Set(related.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
    let un = 0;
    let n = 0;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) if (!isRelated.has(`${ids[i]}|${ids[j]}`)) (un += d(ids[i], ids[j])), n++;
    const rel = related.reduce((s, [a, b]) => s + d(a, b), 0) / related.length;
    return { related: rel, unrelated: un / n };
  });
  check('Related articles cluster (linked or similar pairs sit much closer than unrelated ones)', clustering.related < 0.75 * clustering.unrelated, `related ${clustering.related.toFixed(0)} vs unrelated ${clustering.unrelated.toFixed(0)}`);
  check('Map page loads nothing from other origins', thirdParty.length === 0, thirdParty.join(', '));
  const headers = (await fetch(BASE + '/')).headers;
  check('Strict CSP header on pages', /default-src 'self'/.test(headers.get('content-security-policy') || ''), headers.get('content-security-policy'));

  // ---------------------------------------------------------------- 2. lineage with a cycle
  await map.locator('.node[data-id="sample0003"] .node-dot').click();
  await map.waitForSelector('.reader-title');
  await map.waitForSelector('.read-on');
  // Connected pieces are listed after the references, critiques first, then comments, building on, related ideas.
  const readOn = await map.evaluate(() =>
    [...document.querySelectorAll('.read-on li')].map((li) => ({
      kind: li.closest('.read-on-group').className.match(/kind-(\w+)/)[1],
      title: li.querySelector('.read-on-title').textContent,
      direction: li.dataset.direction,
      how: li.querySelector('.read-on-how').textContent,
    })),
  );
  check(
    'Flow on: the connected pieces, both ways, ordered by kind',
    JSON.stringify(readOn.map((r) => [r.kind, r.title, r.direction])) ===
      JSON.stringify([
        ['comment', 'A small grammar of arrows', 'response'],
        ['builds_on', 'Notes that talk to each other', 'response'],
        ['builds_on', 'Follow the actors', 'responds'],
      ]),
    readOn.map((r) => `${r.kind}:${r.title}:${r.direction}`).join(' | '),
  );
  check('Flow on says which way each connection runs', readOn[0].how.includes('comments on this piece') && readOn[2].how.includes('this piece builds on it'));
  check('Flow on comes after the references', await map.evaluate(() => {
    const refs = document.querySelector('#drawer-body .references');
    const more = document.querySelector('#drawer-body .read-on');
    return !refs || Boolean(refs.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING);
  }));
  check('No flow pop-ups on the map any more', (await map.locator('.flow-pop, .flow-popups').count()) === 0);
  const upIds = await map.evaluate(() => [...document.querySelectorAll('.node.is-up')].map((n) => n.dataset.id).sort());
  const downIds = await map.evaluate(() => [...document.querySelectorAll('.node.is-down')].map((n) => n.dataset.id).sort());
  check('Map: ancestors highlighted (transitive, through the cycle)', JSON.stringify(upIds) === JSON.stringify(bfs('sample0003', 'up')), upIds.join(','));
  check('Map: descendants highlighted (transitive, through the cycle)', JSON.stringify(downIds) === JSON.stringify(bfs('sample0003', 'down')), downIds.join(','));
  // Related ideas: a plain tie with no arrowhead, kept out of the lineage.
  const rel = await map.evaluate(() => ({
    ties: document.querySelectorAll('.edge.kind-related').length,
    heads: document.querySelectorAll('.edge.kind-related .edge-head, .edge.kind-related .edge-flow').length,
    arrows: document.querySelectorAll('.edge.kind-critique .edge-head, .edge.kind-comment .edge-head, .edge.kind-builds_on .edge-head').length,
  }));
  check('Related ideas are joined without an arrow; the other kinds have one', rel.ties === 1 && rel.heads === 0 && rel.arrows === SAMPLE_FLOWS.length - 1, JSON.stringify(rel));
  const split = await map.evaluate(() => document.querySelector('#drawer').getBoundingClientRect().width / innerWidth);
  check('An open piece takes two thirds of the width; the map keeps a third', Math.abs(split - 2 / 3) < 0.01, split.toFixed(3));
  const faded = await map.locator('.node.is-faded').count();
  check('Unrelated articles fade', faded === 12 - 1 - new Set([...upIds, ...downIds]).size, `${faded} faded`);
  check('Article has its own URL', map.url().endsWith('/a/sample0003'));
  await map.screenshot({ path: join(SHOTS, '2-lineage.png') });
  // Choosing a piece from the list opens it. (Taps just after opening a piece are ignored, so a tap
  // on the map can't fall through into the panel: wait as long as a person would.)
  await map.waitForTimeout(500);
  await map.locator('.read-on-title', { hasText: 'A small grammar of arrows' }).click();
  await map.waitForFunction(() => document.querySelector('.reader-title')?.textContent === 'A small grammar of arrows');
  check('Choosing a piece under “Flow on” opens it', map.url().endsWith('/a/sample0012'));
  await map.fill('#search', 'Desire paths');
  await map.press('#search', 'Enter');
  await map.waitForFunction(() => document.querySelector('.reader-title')?.textContent === 'Desire paths');
  const relatedLit = await map.evaluate(() => ({
    node: [...document.querySelectorAll('.node.is-related')].map((n) => n.dataset.id),
    tie: document.querySelectorAll('.edge.kind-related.is-related').length,
  }));
  check('Selecting a piece lights up its related ideas, apart from its lineage', JSON.stringify(relatedLit.node) === '["sample0007"]' && relatedLit.tie === 1, JSON.stringify(relatedLit));
  await map.locator('#drawer-close').click();

  // Deep link opens the map with the article selected.
  const deep = await ctx.newPage();
  watch(deep, 'deep');
  await deep.goto(BASE + '/a/sample0009');
  await deep.waitForSelector('.reader-title');
  check('Deep link /a/<id> opens with the article selected', (await deep.locator('.reader-title').textContent()) === 'The street remembers');
  await deep.goto(BASE + '/#a-sample0004');
  await deep.waitForSelector('.reader-title');
  check('Legacy /#a-<id> links work too', (await deep.locator('.reader-title').textContent()) === 'Reading slowly on purpose' && deep.url().endsWith('/a/sample0004'));
  await deep.close();

  // ---------------------------------------------------------------- 3. anonymous submission -> pending -> approve
  const anonCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const anon = await anonCtx.newPage();
  watch(anon, 'submit');
  await anon.goto(BASE + '/submit');
  await anon.waitForSelector('.article-form');
  check('No text beneath “Submit a piece” for the public', (await anon.locator('#drawer-body .lede').count()) === 0);
  check(
    'The passphrase hint asks people to note it down',
    (await anon.locator('[data-field="passphrase"] .hint').first().textContent()) === 'Use the same passphrase each time in order to edit or withdraw your pieces later. Please note it down somewhere.',
  );
  check('“Builds on” and “Feeds into” are replaced by Connections', (await anon.locator('[data-field="builds_on"], [data-field="feeds_into"]').count()) === 0 && (await anon.locator('fieldset.connections legend').textContent()) === 'Connections');
  const PASS = 'a long acceptance passphrase one';
  await anon.fill('input[name=title]', 'Acceptance: walking the archive');
  await anon.fill('input[name=pen_name]', 'Tester');
  await anon.fill('input[name=passphrase]', PASS);
  await anon.fill('textarea[name=summary]', 'A test piece that builds on the street remembering.');
  await anon.fill('input[name=tags]', 'walking, memory');
  // Connections: "Add +", then a type and a piece found with the map's search.
  await anon.locator('button.conn-add').click();
  const connKinds = await anon.locator('.conn-row').first().locator('select.conn-kind option').allTextContents();
  check('Types of connection, in order', JSON.stringify(connKinds.slice(1)) === JSON.stringify(['Critique', 'Comment', 'Builds on', 'Related ideas']), connKinds.join(', '));
  await anon.locator('.conn-row').first().locator('select.conn-kind').selectOption('critique');
  await anon.locator('.conn-row').first().locator('input.conn-search').fill('street');
  await anon.locator('.conn-row').first().locator('.picker-option').first().click();
  await anon.locator('.conn-row').first().locator('.note-input').fill('The archive is the street itself.');
  // A second row left with a search but no piece chosen is caught before sending.
  await anon.locator('button.conn-add').click();
  await anon.locator('.conn-row').nth(1).locator('input.conn-search').fill('zzz no such piece');
  await anon.fill('textarea[name=body]', 'Walking as **reading**.');
  await anon.locator('button[type=submit]').click();
  check('A connection row without a piece is caught', (await anon.locator('[data-field="connections"] .field-error').textContent()).includes('Choose a piece'));
  await anon.locator('.conn-row').nth(1).locator('.conn-remove').click();
  await anon.waitForSelector('.turnstile-box .hint, .turnstile-box iframe', { timeout: 15000 });
  await anon.screenshot({ path: join(SHOTS, '3-submit-form.png'), fullPage: false });
  await anon.locator('button[type=submit]').click();
  await anon.waitForSelector('.form-done');
  const doneText = await anon.locator('.form-done').textContent();
  const newId = (await anon.locator('.form-done code').textContent()).split('/a/')[1];
  check('Anonymous submission is received as pending', doneText.includes('It will appear on the map once approved'), newId);
  const sigShown = (await anon.locator('.form-done .mark').textContent()).trim();
  check('Signing with a passphrase creates a shepherd under the pen name', doneText.includes('new shepherd') && doneText.includes('Tester'), doneText.slice(0, 160));
  await anon.waitForFunction(() => document.querySelector('#shepherd-button .sp-name')?.textContent === 'Tester');
  check('…and logs this browser in as that shepherd', true);
  check('Pending piece is not public yet', (await json(`/api/articles/${newId}`)).status === 404 && !(await json('/api/graph?fresh=1')).body.articles.some((a) => a.id === newId));

  const admin = await anonCtx.newPage();
  watch(admin, 'admin');
  await admin.goto(BASE + '/admin');
  await admin.fill('#admin-key', ADMIN);
  await admin.locator('button[type=submit]').click();
  await admin.waitForSelector('text=Waiting for approval');
  await admin.screenshot({ path: join(SHOTS, '4-admin.png'), fullPage: true });
  const card = admin.locator('.card', { hasText: 'Acceptance: walking the archive' });
  await card.locator('button', { hasText: 'Approve' }).click();
  await admin.waitForSelector('text=Waiting for approval (0)');
  check('Admin approval publishes the piece', (await json(`/api/articles/${newId}`)).status === 200);

  // Back on the open map tab: returning to it re-reads the graph and the map re-settles.
  const before = await positions();
  await map.evaluate(() => {
    window.__flows.state.lastFetch = 0;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await map.waitForSelector(`.node[data-id="${newId}"]`, { timeout: 10000 });
  await map.waitForTimeout(1500);
  const after = await positions();
  const moved = before.filter((a) => {
    const b = after.find((x) => x.id === a.id);
    return b && Math.hypot(a.x - b.x, a.y - b.y) > 1;
  }).length;
  check('Approved piece appears on the open map and the layout re-settles', moved > 0, `${moved} nodes moved`);
  const newEdge = await map.locator(`.edge`).count();
  check('Its connection is drawn', newEdge === 14, `${newEdge} edges`);
  check('…as a critique, with an arrow from the piece it critiques', (await map.locator(`.edge.kind-critique .edge-head`).count()) === 2 && (await json('/api/graph?fresh=1')).body.flows.some((f) => f.source === 'sample0009' && f.target === newId && f.kind === 'critique'));

  // ---------------------------------------------------------------- 4. signatures
  const marks = await anon.evaluate(async (PASS) => {
    const { computeSigKey } = await import('/js/tripcode.js');
    const sign = async (pen, pass) => (await (await fetch('/api/sign', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sig_key: await computeSigKey('thought-flows:v1', pen, pass) }) })).json()).signature;
    return { same: await sign('Tester', PASS), caseVariant: await sign('  tester ', PASS), other: await sign('Tester', PASS + '!') };
  }, PASS);
  check('Same pen name + passphrase gives the same mark', marks.same === sigShown.slice(1) && marks.caseVariant === marks.same, `◆${marks.same}`);
  check('A different passphrase gives a different mark', marks.other !== marks.same, `◆${marks.other}`);
  const post = (path, body) => json(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const tester = await post('/api/account/login', { username: 'tester', passphrase: PASS });
  check('The shepherd can log in by username and passphrase (any case)', tester.status === 200 && tester.body.username === 'Tester' && tester.body.signature === sigShown.slice(1), JSON.stringify(tester.body).slice(0, 120));
  check('A wrong passphrase is refused', (await post('/api/account/login', { username: 'Tester', passphrase: `${PASS}!` })).status === 403);
  check('Usernames are unique', (await post('/api/account/register', { username: 'TESTER', passphrase: 'another long passphrase' })).status === 409);
  const borrowed = await adminPost('/api/articles', { title: 'Acceptance: borrowed name', pen_name: 'Tester', body: 'Not really Tester.' });
  check('An unsigned piece can’t borrow a shepherd’s name', borrowed.status === 409, borrowed.body?.error);
  const anonymous = await adminPost('/api/articles', { title: 'Acceptance: anonymous', body: 'Anyone.' });
  check('Anonymous stays open to everyone', anonymous.status === 201);
  await adminPost(`/api/admin/${anonymous.body.id}`, null, 'DELETE');
  const shepherds = await json('/api/admin/accounts', { headers: { 'x-admin-key': ADMIN } });
  check('The admin can read a shepherd’s passphrase', shepherds.body.accounts.find((a) => a.username === 'Tester')?.passphrase === PASS);
  check('…and no one else can', (await json('/api/admin/accounts')).status === 401);

  // ---------------------------------------------------------------- 5. author edit (passphrase) + admin approval
  const strangerCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const stranger = await strangerCtx.newPage();
  watch(stranger, 'stranger');
  await stranger.goto(`${BASE}/a/${newId}`);
  await stranger.waitForSelector('.reader-title');
  await stranger.locator('button', { hasText: 'Edit or withdraw' }).click();
  await stranger.waitForSelector('.article-form');
  await stranger.waitForSelector('.turnstile-box .hint, .turnstile-box iframe', { timeout: 15000 });
  await stranger.fill('input[name=passphrase]', 'wrong passphrase entirely');
  await stranger.fill('input[name=title]', 'Acceptance: hijacked');
  await stranger.locator('button[type=submit]').click();
  await stranger.waitForSelector('.form-errors:not([hidden])');
  const wrongText = await stranger.locator('.form-errors').textContent();
  check('Author edit with the wrong passphrase is refused', wrongText.includes('don’t match'), wrongText);
  await strangerCtx.close();

  // The author, logged in as their shepherd, needs no passphrase to edit.
  await anon.goto(`${BASE}/a/${newId}`);
  await anon.waitForSelector('.reader-title');
  await anon.locator('button', { hasText: 'Edit or withdraw' }).click();
  await anon.waitForSelector('.article-form');
  await anon.waitForSelector('.turnstile-box .hint, .turnstile-box iframe', { timeout: 15000 });
  check('Logged in as the shepherd who signed it, the author edits without a passphrase', (await anon.locator('input[name=passphrase]').count()) === 0 && (await anon.locator('.lede').textContent()).includes('logged in as Tester'));
  check('The edit form shows the piece’s connections', (await anon.locator('.conn-row select.conn-kind').inputValue()) === 'critique' && (await anon.locator('.conn-row .conn-chosen .picked-title').textContent()) === 'The street remembers');
  await anon.fill('input[name=title]', 'Acceptance: walking the archive (revised)');
  await anon.locator('button', { hasText: '+ Add a reference' }).click();
  await anon.locator('.ref-rows li').last().locator('.ref-title-input').fill('An archive of streets');
  await anon.locator('.ref-rows li').last().locator('.ref-url-input').fill('https://example.org/streets-archive');
  await anon.locator('button[type=submit]').click();
  await anon.waitForSelector('.form-done');
  check('Author edit waits for approval', (await anon.locator('.form-done').textContent()).includes('Edit received'));
  await admin.reload();
  await admin.waitForSelector('text=Proposed edits (1)');
  await admin.locator('.card', { hasText: 'Edit to' }).locator('button', { hasText: 'Apply edit' }).click();
  await admin.waitForSelector('text=Proposed edits (0)');
  const edited = (await json(`/api/articles/${newId}`)).body;
  check('Admin applies the edit', edited.title === 'Acceptance: walking the archive (revised)');
  check('An author’s edit can add references (applied on approval)', edited.references?.length === 1 && edited.references[0].url === 'https://example.org/streets-archive', JSON.stringify(edited.references));

  // ---------------------------------------------------------------- 6. admin-key submission publishes immediately
  const ownerCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const owner = await ownerCtx.newPage();
  watch(owner, 'owner');
  await owner.goto(BASE + '/');
  await owner.evaluate((k) => sessionStorage.setItem('tf-admin-key', k), ADMIN);
  await owner.goto(BASE + '/submit');
  await owner.waitForSelector('.article-form');
  check('Submit form knows the admin key is present', (await owner.locator('.lede').textContent()).includes('published straight away'));
  await owner.fill('input[name=title]', 'Acceptance: the owner’s note');
  await owner.fill('input[name=pen_name]', 'Owner');
  await owner.fill('input[name=tags]', 'method');
  await owner.locator('button.conn-add').click();
  await owner.locator('.conn-row select.conn-kind').selectOption('related');
  await owner.locator('.conn-row input.conn-search').fill('grammar');
  await owner.locator('.conn-row .picker-option').first().click();
  await owner.fill('textarea[name=body]', 'Published at once.');
  await owner.locator('button[type=submit]', { hasText: 'Publish' }).click();
  await owner.waitForURL(/\/a\/[0-9a-z]{10}$/);
  await owner.waitForSelector('.reader-title');
  const ownerId = owner.url().split('/a/')[1];
  check('Admin-key submission is published immediately and the map flies to it', (await owner.locator('.reader-title').textContent()) === 'Acceptance: the owner’s note' && (await owner.locator(`.node[data-id="${ownerId}"].is-selected`).count()) === 1);
  check('“Related ideas” joins the two pieces, with no arrow', (await json('/api/graph?fresh=1')).body.flows.some((f) => f.source === 'sample0012' && f.target === ownerId && f.kind === 'related') && (await owner.locator('.edge.kind-related .edge-head').count()) === 0);
  await owner.waitForTimeout(1300); // let the map glide into place
  const inView = await owner.evaluate((id) => {
    const r = document.querySelector(`.node[data-id="${id}"] .node-dot`).getBoundingClientRect();
    const drawer = document.querySelector('#drawer').getBoundingClientRect();
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    return cx > 0 && cx < drawer.left && cy > 60 && cy < innerHeight;
  }, ownerId);
  check('The map flies to the new piece, clear of the reading panel', inView);
  await owner.screenshot({ path: join(SHOTS, '5-owner-published.png') });

  // ---------------------------------------------------------------- 7. XSS
  const evil = {
    title: '<img src=x onerror="window.__xss=1">Evil <b>title</b>',
    pen_name: '<script>window.__xss=2</script>',
    summary: '<svg onload="window.__xss=3">',
    tags: ['xss test'],
    body: [
      '# Heading <img src=x onerror="window.__xss=4">',
      '<script>window.__xss=5</script>',
      '<iframe src="https://example.org"></iframe>',
      '[js link](javascript:window.__xss=6) and [ok link](https://example.org/ok) and [http](http://example.org)',
      '<a href="javascript:window.__xss=7">raw anchor</a>',
      '![remote image](https://example.org/pixel.png)',
      '<div style="background:url(javascript:alert(1))" onclick="window.__xss=8">div</div>',
    ].join('\n\n'),
    connections: [{ id: 'sample0001', kind: 'comment', note: '<img src=x onerror="window.__xss=9">' }],
  };
  const created = await adminPost('/api/articles', evil);
  const evilId = created.body?.id;
  check('HTML in tags is rejected server-side', (await adminPost('/api/articles', { ...evil, tags: ['<svg onload=alert(1)>'] })).status === 400);
  const xp = await ctx.newPage();
  watch(xp, 'xss');
  await xp.goto(`${BASE}/a/${evilId}`);
  await xp.waitForSelector('.read-on');
  await xp.waitForTimeout(400);
  await xp.locator(`.node[data-id="${evilId}"] .node-dot`).hover();
  await xp.fill('#search', 'evil');
  await xp.waitForTimeout(200);
  const xss = await xp.evaluate(() => ({
    flag: window.__xss,
    title: document.querySelector('.reader-title').textContent,
    pen: document.querySelector('.byline .pen').textContent,
    dangerous: document.querySelectorAll('#drawer-body img, #drawer-body script, #drawer-body iframe, #drawer-body svg, #drawer [onerror], #drawer [onclick], #drawer-body [style], .tooltip img, .search-results img, .map img, .map script, .read-on img').length,
    hrefs: [...document.querySelectorAll('.prose a[href]')].map((a) => [a.getAttribute('href'), a.getAttribute('rel')]),
    note: document.querySelector('.read-on .note')?.textContent,
    label: document.querySelector(`.node[data-id] .node-label`) && [...document.querySelectorAll('.node-label')].some((l) => l.textContent.startsWith('<img')),
  }));
  check('XSS in title, pen name, summary, body, notes renders as inert text', xss.flag === undefined && xss.dangerous === 0 && xss.title === evil.title && xss.pen === evil.pen_name && xss.note === evil.connections[0].note && xss.label, `flag=${xss.flag} dangerous=${xss.dangerous}`);
  check('Only https links survive, with rel="noopener nofollow ugc"', JSON.stringify(xss.hrefs) === JSON.stringify([['https://example.org/ok', 'noopener nofollow ugc']]), JSON.stringify(xss.hrefs));
  await xp.screenshot({ path: join(SHOTS, '6-xss.png') });
  await admin.reload();
  await admin.waitForSelector('text=Published');
  check('Admin page renders hostile content inertly', (await admin.evaluate(() => window.__xss)) === undefined && (await admin.locator('#admin img, #admin script').count()) === 0);
  await xp.close();

  // ---------------------------------------------------------------- 8. withdraw with passphrase
  const W_PASS = 'withdrawal passphrase that is long';
  const sigKey = await anon.evaluate(async (p) => (await import('/js/tripcode.js')).computeSigKey('thought-flows:v1', 'Leaver', p), W_PASS);
  const signed = await adminPost('/api/articles', { title: 'Acceptance: to be withdrawn', pen_name: 'Leaver', passphrase: W_PASS, body: 'Bye.' });
  const del = await json(`/api/articles/${signed.body.id}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sig_key: sigKey, turnstile_token: 'XXXX.DUMMY.TOKEN.XXXX' }) });
  check('Author can withdraw a piece with their passphrase', del.status === 200 && (await json(`/api/articles/${signed.body.id}`)).status === 404);

  // ---------------------------------------------------------------- 9. phones, dark mode, reduced motion
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: 'dark', reducedMotion: 'reduce' });
  await phone.clock.setFixedTime(new Date(2026, 11, 22, 22, 30)); // night by the device's clock
  const mob = await phone.newPage();
  watch(mob, 'phone');
  await mob.goto(BASE + '/');
  await mob.waitForSelector('.node');
  await mob.screenshot({ path: join(SHOTS, '7-phone-dark-map.png') });
  const layout = await mob.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > window.innerWidth || document.body.scrollWidth > window.innerWidth,
    bg: getComputedStyle(document.body).backgroundColor,
    particles: getComputedStyle(document.querySelector('.edge-flow')).display,
    smallTargets: [...document.querySelectorAll('.topbar button, .topbar a, .topbar input, .map-controls button, #shepherd-button')].filter((el) => el.offsetParent !== null && el.getBoundingClientRect().height < 44).map((el) => el.id || el.textContent.trim()),
  }));
  check('360px wide: no horizontal scrolling', !layout.overflow);
  check('360px wide: tap targets are at least 44px', layout.smallTargets.length === 0, layout.smallTargets.join(','));
  check('Dark mode applies', layout.bg === 'rgb(17, 19, 21)', layout.bg);
  check('Reduced motion: no drifting particles', layout.particles === 'none', layout.particles);
  await mob.locator('.node[data-id="sample0006"] .node-dot').tap();
  await mob.waitForSelector('.reader-title');
  const sheet = await mob.evaluate(() => {
    const r = document.querySelector('#drawer').getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, width: r.width, h: innerHeight };
  });
  check('Phones: the reader is a bottom sheet', sheet.bottom === sheet.h && sheet.top > 100 && sheet.width === 360, JSON.stringify(sheet));
  await mob.waitForTimeout(500);
  check('Phones: tapping a node doesn\'t also tap whatever opens beneath the finger', await mob.locator('#active-filters').isHidden());
  await mob.screenshot({ path: join(SHOTS, '8-phone-dark-reader.png') });
  await mob.goto(BASE + '/submit');
  await mob.waitForSelector('.article-form');
  check('Phones: the submit form fits', !(await mob.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
  await mob.screenshot({ path: join(SHOTS, '9-phone-submit.png') });

  const motion = await browser.newContext({ viewport: { width: 800, height: 600 } });
  const mo = await motion.newPage();
  await mo.goto(BASE + '/');
  await mo.waitForSelector('.edge-flow');
  check('Particles animate when motion is allowed', (await mo.evaluate(() => getComputedStyle(document.querySelector('.edge-flow')).animationName)) === 'flow');

  // ---------------------------------------------------------------- 12. references: the sub-layer
  const rctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  // Stand-ins for the outside sites, so we can see a click really opens the right address.
  await rctx.route(/^https:\/\/(en\.wikipedia\.org|arxiv\.org|doi\.org|www\.theatlantic\.com|example\.org)\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stub</title>stub' }),
  );
  const rp = await rctx.newPage();
  watch(rp, 'refs');
  const graphNow = (await json('/api/graph?fresh=1')).body;
  const antSource = graphNow.sources.find((x) => x.title === 'Actor–network theory');
  await rp.goto(BASE + '/');
  await rp.waitForSelector('.ref');
  check('Every cited source is a small mark with dotted ties to the pieces citing it', (await rp.locator('.ref').count()) === graphNow.sources.length && (await rp.locator('.ref-link').count()) === graphNow.citations.length, `${graphNow.sources.length} marks, ${graphNow.citations.length} ties`);
  check('A source cited by several pieces is one shared mark', (await rp.locator(`.ref.is-shared[data-ref="${antSource.id}"]`).count()) === 1 && graphNow.citations.filter((c) => c.source === antSource.id).length === 3);
  const markSize = await rp.evaluate(() => Math.max(...[...document.querySelectorAll('.ref .ref-mark')].map((m) => m.getBoundingClientRect().width)));
  const nodeSize = await rp.evaluate(() => Math.min(...[...document.querySelectorAll('.node .node-dot')].map((m) => m.getBoundingClientRect().width)));
  check('Reference marks are smaller than the smallest article', markSize < nodeSize, `${markSize.toFixed(1)}px vs ${nodeSize.toFixed(1)}px`);
  // The layout is computed from articles and flows only: redo it without any references and compare.
  const unmoved = await rp.evaluate(async () => {
    const G = await import('/js/graph.js');
    const L = await import('/js/layout.js');
    const T = await import('/js/terrain.js');
    const { articles, flows } = await (await fetch('/api/graph?fresh=1')).json();
    const index = G.buildIndex(articles, flows);
    // Each piece keeps the room its plateau needs, from its word count.
    const nodes = articles.map((a) => ({ id: a.id, r: G.nodeRadius(G.degree(index, a.id)), room: T.plateauRoom(a.words) })).sort((a, b) => (a.id < b.id ? -1 : 1));
    const wrap = document.querySelector('.map-wrap');
    const aspect = wrap.clientWidth / wrap.clientHeight;
    L.settle(L.createSimulation(nodes, index, { portrait: aspect < 1, aspect }));
    const drawn = new Map(window.__flows.map.positions().map((p) => [p.id, p]));
    return nodes.every((n) => Math.abs(n.x - drawn.get(n.id).x) < 1e-9 && Math.abs(n.y - drawn.get(n.id).y) < 1e-9);
  });
  check('References never move the articles: the layout is identical with them stripped out', unmoved);

  await rp.locator(`.ref[data-ref="${antSource.id}"]`).hover();
  await rp.waitForSelector('.ref-card:not([hidden])');
  const refCard = await rp.evaluate(() => {
    const c = document.querySelector('.ref-card');
    const a = c.querySelector('.rc-open');
    return { text: c.innerText, href: a?.getAttribute('href'), rel: a?.getAttribute('rel'), target: a?.getAttribute('target'), citers: c.querySelectorAll('.rc-cited button').length };
  });
  check('Hovering a mark shows the source, who cites it, and a link to open it', refCard.href === antSource.url && refCard.rel === 'noopener nofollow ugc' && refCard.target === '_blank' && refCard.citers === 3 && !/\bnull\b/.test(refCard.text), JSON.stringify(refCard));
  await rp.locator('.ref-card .rc-open').hover();
  await rp.waitForTimeout(400);
  check('The card stays open while the pointer is on it', await rp.locator('.ref-card').isVisible());
  await rp.mouse.move(5, 400);
  await rp.waitForTimeout(500);
  check('…and closes when the pointer leaves', await rp.locator('.ref-card').isHidden());
  const [popup] = await Promise.all([rctx.waitForEvent('page'), rp.locator(`.ref[data-ref="${antSource.id}"]`).click()]);
  await popup.waitForLoadState();
  check('Clicking a mark opens the source in a new tab', popup.url() === antSource.url, popup.url());
  const opener = await popup.evaluate(() => window.opener === null);
  check('…without giving it a handle on this page (noopener)', opener);
  await popup.close();
  await rp.locator(`.ref[data-ref="${antSource.id}"]`).hover();
  await rp.waitForSelector('.ref-card:not([hidden])');
  await rp.locator('.ref-card .rc-cited button').first().click();
  await rp.waitForSelector('.reader-title');
  check('The card’s “cited by” list leads to those pieces', antSource && (await rp.locator('.reader-title').textContent()).length > 0 && /\/a\/sample000[123]$/.test(rp.url()), rp.url());

  await rp.goto(BASE + '/a/sample0006');
  await rp.waitForSelector('.ref-list li');
  const reading = await rp.evaluate(() => ({
    cites: [...document.querySelectorAll('.prose .cite a')].map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('rel'), a.getAttribute('target')]),
    list: [...document.querySelectorAll('.ref-list li')].map((li) => li.querySelector('a')?.getAttribute('href')),
    numbers: [...document.querySelectorAll('.ref.is-active .ref-num')].map((t) => t.textContent).sort(),
    text: document.querySelector('#drawer').innerText,
  }));
  const refs6 = (await json('/api/articles/sample0006')).body.references;
  check('[n] markers in the text link straight to each reference', JSON.stringify(reading.cites) === JSON.stringify(refs6.map((r) => [String(r.n), r.url, 'noopener nofollow ugc', '_blank'])), JSON.stringify(reading.cites));
  check('A numbered reference list closes the piece', JSON.stringify(reading.list) === JSON.stringify(refs6.map((r) => r.url)));
  check('On the map, the selected piece’s marks show their [n] numbers', JSON.stringify(reading.numbers) === '["1","2","3"]', reading.numbers.join(','));
  check('No stray "null" text in the reader', !/\bnull\b/.test(reading.text));
  const cite2 = rp.locator('.prose .cite a').nth(1);
  const cite2Source = await cite2.getAttribute('data-source');
  await cite2.hover();
  check('Hovering a citation lights up its mark on the map', (await rp.locator(`.ref.is-pulse[data-ref="${cite2Source}"]`).count()) === 1);
  const [popup2] = await Promise.all([rctx.waitForEvent('page'), cite2.click()]);
  await popup2.waitForLoadState();
  check('Pressing a citation opens that reference', popup2.url() === refs6[1].url, popup2.url());
  await popup2.close();

  // Zoomed far out, only the selected piece's references stay on the map.
  await rp.evaluate(() => {
    for (let i = 0; i < 12 && window.__flows.map.transform.k > 0.4; i++) document.querySelector('#zoom-out').click();
  });
  await rp.waitForTimeout(200);
  const far = await rp.evaluate(() => ({
    k: window.__flows.map.transform.k,
    shown: [...document.querySelectorAll('.ref')].filter((r) => getComputedStyle(r).display !== 'none').length,
    active: document.querySelectorAll('.ref.is-active').length,
  }));
  check('Zoomed out, the layer thins to the selected piece’s references', far.k < 0.55 && far.shown === far.active, JSON.stringify(far));
  await rp.screenshot({ path: join(SHOTS, '10-refs-zoomed-out.png') });

  // The switch hides the whole layer, and the choice sticks in this browser.
  await rp.goto(BASE + '/');
  await rp.waitForSelector('.ref');
  await rp.click('#filter-button');
  await rp.locator('.layer-switch input[type=checkbox]').uncheck();
  check('The layer can be switched off', await rp.locator('.refs').isHidden());
  await rp.reload();
  await rp.waitForSelector('.node');
  check('…and stays off after a reload', await rp.locator('.refs').isHidden());
  await rp.click('#filter-button');
  await rp.locator('.layer-switch input[type=checkbox]').check();
  check('…and back on', await rp.locator('.refs').isVisible());
  await rp.keyboard.press('Escape');

  // Submitting with references: one shared with an existing piece (as a DOI), one new PDF.
  await rp.evaluate((k) => sessionStorage.setItem('tf-admin-key', k), ADMIN);
  await rp.goto(BASE + '/submit');
  await rp.waitForSelector('.article-form');
  await rp.fill('input[name=title]', 'Acceptance: a piece with references');
  await rp.fill('input[name=pen_name]', 'Citer');
  await rp.fill('textarea[name=body]', 'Small worlds [1], and a new paper [2]. Not a citation: [9].');
  await rp.locator('button', { hasText: '+ Add a reference' }).click();
  await rp.locator('.ref-rows li').nth(0).locator('.ref-title-input').fill('Watts & Strogatz');
  await rp.locator('.ref-rows li').nth(0).locator('.ref-url-input').fill('https://doi.org/10.1038/30918');
  await rp.locator('button', { hasText: '+ Add a reference' }).click();
  await rp.locator('.ref-rows li').nth(1).locator('.ref-title-input').fill('A new paper');
  await rp.locator('.ref-rows li').nth(1).locator('.ref-url-input').fill('https://example.org/new-paper.pdf?utm_source=mail');
  await rp.locator('.ref-rows li').nth(1).locator('.note-input').fill('Where the second claim comes from.');
  const kinds = await rp.locator('.ref-rows .ref-kind').allTextContents();
  check('The form recognises DOIs and PDFs as you type', kinds[0] === 'DOI 10.1038/30918' && kinds[1] === 'PDF · example.org', kinds.join(' | '));
  await rp.locator('.tab', { hasText: 'Preview' }).click();
  check('The preview links [1] and [2] but leaves [9] alone', (await rp.locator('.body-preview .cite a').count()) === 2 && (await rp.locator('.body-preview').innerText()).includes('[9]'));
  await rp.locator('.tab', { hasText: 'Write' }).click();
  await rp.locator('button[type=submit]', { hasText: 'Publish' }).click();
  await rp.waitForURL(/\/a\/[0-9a-z]{10}$/);
  await rp.waitForSelector('.ref-list li');
  const citerId = rp.url().split('/a/')[1];
  const graphAfter = (await json('/api/graph?fresh=1')).body;
  const watts = graphAfter.sources.find((x) => x.url === 'https://doi.org/10.1038/30918');
  const fresh = graphAfter.sources.find((x) => x.url === 'https://example.org/new-paper.pdf');
  check('Citing a source another piece cites joins the existing mark', graphAfter.citations.filter((c) => c.source === watts.id).map((c) => c.article).includes(citerId) && graphAfter.sources.length === graphNow.sources.length + 1, `${graphAfter.sources.length} sources`);
  check('A new source gets its own mark, kind PDF, tracking parameters dropped', fresh?.kind === 'pdf' && (await rp.locator(`.ref.kind-pdf[data-ref="${fresh.id}"]`).count()) === 1);
  await rp.waitForTimeout(1200);
  await rp.screenshot({ path: join(SHOTS, '11-refs-new-piece.png') });

  await rp.goto(BASE + '/submit');
  await rp.waitForSelector('.article-form');
  await rp.fill('input[name=title]', 'Acceptance: insecure reference');
  await rp.fill('textarea[name=body]', 'x');
  await rp.locator('button', { hasText: '+ Add a reference' }).click();
  await rp.locator('.ref-rows li').nth(0).locator('.ref-title-input').fill('Insecure');
  await rp.locator('.ref-rows li').nth(0).locator('.ref-url-input').fill('http://insecure.example.org/paper');
  await rp.locator('button[type=submit]').click();
  await rp.waitForSelector('.form-errors:not([hidden])');
  check('An http:// reference is refused before sending', (await rp.locator('.references-field .field-error').textContent()).includes('https://'));
  check('…and by the server too', (await adminPost('/api/articles', { title: 'x', body: 'y', references: [{ title: 'js', url: 'javascript:alert(1)' }] })).status === 400);

  const evilRef = await adminPost('/api/articles', {
    title: 'Acceptance: hostile reference',
    body: 'See [1].',
    references: [{ title: '<img src=x onerror="window.__xss=21">Evil source', url: 'https://example.org/evil', note: '<script>window.__xss=22</script>' }],
  });
  await rp.goto(`${BASE}/a/${evilRef.body.id}`);
  await rp.waitForSelector('.ref-list li');
  const evilSource = (await json('/api/graph?fresh=1')).body.sources.find((x) => x.url === 'https://example.org/evil');
  await rp.locator(`.ref[data-ref="${evilSource.id}"]`).hover();
  await rp.waitForSelector('.ref-card:not([hidden])');
  const inert = await rp.evaluate(() => ({
    flag: window.__xss,
    bad: document.querySelectorAll('.ref-card img, .ref-card script, .ref-list img, .ref-list script').length,
    shown: document.querySelector('.ref-list .ref-title').textContent.startsWith('<img'),
  }));
  check('HTML in a reference title or note shows as plain text', inert.flag === undefined && inert.bad === 0 && inert.shown, JSON.stringify(inert));
  await rctx.close();

  // ---------------------------------------------------------------- 13. the plateau layer
  const pctx = await freshContext({ viewport: { width: 1280, height: 800 } });
  await pctx.route(/^https:\/\/(en\.wikipedia\.org|arxiv\.org|doi\.org|www\.theatlantic\.com|example\.org)\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stub</title>stub' }),
  );
  const pl = await pctx.newPage();
  watch(pl, 'plateau');
  await pl.goto(BASE + '/');
  await pl.waitForSelector('.plateau');
  const g13 = (await json('/api/graph?fresh=1')).body;
  check('Newcomers see the plateau layer', (await pl.locator('svg.map.layer-plateau').count()) === 1 && (await pl.locator('#layer-plateau[aria-pressed="true"]').count()) === 1);
  const counts = await pl.evaluate(() => ({
    plateaus: document.querySelectorAll('.plateau').length,
    trails: document.querySelectorAll('.trail').length,
    rivers: document.querySelectorAll('.river').length,
    villages: document.querySelectorAll('.village').length,
    animals: document.querySelectorAll('.animal').length,
    mountains: document.querySelectorAll('.mtn, .hill').length,
    bridges: document.querySelectorAll('.bridge').length,
    villageSizes: [...document.querySelectorAll('.village')].map((v) => [Number(v.dataset.citers), v.querySelectorAll(':scope > g').length]),
  }));
  check(
    'Every piece is a plateau, every flow a footpath, every reference a village',
    counts.plateaus === g13.articles.length && counts.trails === g13.flows.length && counts.villages === g13.sources.length && counts.animals >= 2 * counts.plateaus,
    JSON.stringify(counts),
  );
  const bySize = (n) => counts.villageSizes.filter(([c]) => c === n).map(([, b]) => b);
  check(
    'A village grows with the number of pieces citing its reference',
    Math.max(...bySize(1)) < Math.min(...bySize(2)) && Math.max(...bySize(2)) < Math.min(...bySize(3)),
    JSON.stringify(counts.villageSizes),
  );

  const terrainOk = (page = pl) =>
    page.evaluate(() => {
      const land = window.__flows.map.landscape();
      const inside = (poly, x, y) => {
        let hit = false;
        for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
          const a = poly[i];
          const b = poly[j];
          if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
        }
        return hit;
      };
      const nearRim = (x, y) => Math.min(...land.plateaus.map((p) => Math.min(...p.rim.map((q) => Math.hypot(q.x - x, q.y - y)))));
      let onPlateau = 0;
      let inValley = 0;
      for (const m of land.mountains) {
        // Feet: off every plateau and footpath. (A peak may lean in front of a plateau's lower edge.)
        for (const [x, y] of [
          [m.x, m.y],
          [m.x - m.size * 0.75, m.y],
          [m.x + m.size * 0.75, m.y],
        ]) {
          if (land.plateaus.some((p) => inside(p.rim, x, y))) onPlateau++;
          if (land.trails.some((t) => t.points.some((q) => Math.hypot(q.x - x, q.y - y) < 6))) inValley++;
          if (land.rivers.some((r) => r.points.some((q) => Math.hypot(q.x - x, q.y - y) < 6))) inValley++;
        }
      }
      // Nestled: a mountain's foot within 10 units of the plateau's edge.
      const feetNear = (p, m) => Math.min(...[m.x, m.x - m.size * 0.75, m.x + m.size * 0.75].map((x) => Math.min(...p.rim.map((q) => Math.hypot(q.x - x, q.y - m.y)))));
      const hugged = land.plateaus.filter((p) => land.mountains.some((m) => feetNear(p, m) < 10)).length;
      // Rivers: never on or right up against a plateau, and running past the outer plateaus at both ends.
      const riverOnPlateau = land.rivers.reduce((n, r) => n + r.points.filter((q) => land.plateaus.some((p) => inside(p.rim, q.x, q.y)) || nearRim(q.x, q.y) < 9).length, 0);
      const rims = land.plateaus.flatMap((p) => p.rim);
      const span = { minY: Math.min(...rims.map((q) => q.y)), maxY: Math.max(...rims.map((q) => q.y)), minX: Math.min(...rims.map((q) => q.x)), maxX: Math.max(...rims.map((q) => q.x)) };
      const edgeToEdge = land.rivers.every((r) => {
        const a = r.points[0];
        const b = r.points[r.points.length - 1];
        return (a.y < span.minY && b.y > span.maxY) || (a.x < span.minX && b.x > span.maxX);
      });
      // Where footpaths cross rivers, worked out here from the drawn lines: each needs a bridge, and each bridge a crossing.
      const cross = (p, q, r, t) => {
        const d = (q.x - p.x) * (t.y - r.y) - (q.y - p.y) * (t.x - r.x);
        if (!d) return null;
        const u = ((r.x - p.x) * (t.y - r.y) - (r.y - p.y) * (t.x - r.x)) / d;
        const v = ((r.x - p.x) * (q.y - p.y) - (r.y - p.y) * (q.x - p.x)) / d;
        return u >= 0 && u <= 1 && v >= 0 && v <= 1 ? { x: p.x + u * (q.x - p.x), y: p.y + u * (q.y - p.y) } : null;
      };
      const crossings = [];
      for (const t of land.trails) for (const r of land.rivers) for (let i = 1; i < t.points.length; i++) for (let j = 1; j < r.points.length; j++) {
        const c = cross(t.points[i - 1], t.points[i], r.points[j - 1], r.points[j]);
        if (c) crossings.push(c);
      }
      const unbridged = crossings.filter((c) => !land.bridges.some((b) => Math.hypot(b.x - c.x, b.y - c.y) < 12)).length;
      const stray = land.bridges.filter((b) => !crossings.some((c) => Math.hypot(b.x - c.x, b.y - c.y) < 12)).length;
      return { mountains: land.mountains.length, onPlateau, inValley, hugged, plateaus: land.plateaus.length, rivers: land.rivers.length, riverOnPlateau, edgeToEdge, bridges: land.bridges.length, crossings: crossings.length, unbridged, stray, json: JSON.stringify(land.mountains) };
    });
  const land1 = await terrainOk();
  check('Mountains fill the gaps but never stand on a plateau, a footpath or a river', land1.mountains > 30 && land1.onPlateau === 0 && land1.inValley === 0, `${land1.mountains} mountains`);
  check('Plateaus sit nestled among mountains (no cliff band)', land1.hugged >= land1.plateaus * 0.75 && (await pl.locator('.cliff').count()) === 0, `${land1.hugged} of ${land1.plateaus}`);
  check('Rivers run along the long valleys, edge to edge, never touching a plateau', land1.rivers >= 1 && land1.riverOnPlateau === 0 && land1.edgeToEdge && counts.rivers === land1.rivers, JSON.stringify({ rivers: land1.rivers, riverOnPlateau: land1.riverOnPlateau, edgeToEdge: land1.edgeToEdge }));
  check(
    'A stone arch bridge wherever a footpath crosses a river (and nowhere else)',
    land1.unbridged === 0 && land1.stray === 0 && counts.bridges === land1.bridges && (await pl.locator('.bridge .bridge-arch').count()) === land1.bridges,
    `${land1.crossings} crossings, ${land1.bridges} bridges`,
  );
  await pl.screenshot({ path: join(SHOTS, '12-plateau-map.png') });
  await pl.reload();
  await pl.waitForSelector('.plateau');
  const land2 = await terrainOk();
  check('The landscape is the same on every visit', land1.json === land2.json);

  // Clicking a plateau selects its piece, with the same lineage as the network.
  const plateauBox = await pl.locator('.plateau[data-id="sample0003"] .grass').boundingBox();
  await pl.mouse.click(plateauBox.x + plateauBox.width / 2, plateauBox.y + plateauBox.height * 0.25);
  await pl.waitForSelector('.reader-title');
  const pSel = await pl.evaluate(() => ({
    title: document.querySelector('.reader-title').textContent,
    selected: [...document.querySelectorAll('.plateau.is-selected')].map((p) => p.dataset.id),
    up: [...document.querySelectorAll('.plateau.is-up')].map((p) => p.dataset.id).sort(),
    down: [...document.querySelectorAll('.plateau.is-down')].map((p) => p.dataset.id).sort(),
    trailsUp: document.querySelectorAll('.trail.is-up').length,
    edgesUp: window.__flows.state.index && document.querySelectorAll('.edge.is-up').length,
  }));
  check('Clicking a plateau opens its piece', pSel.title === 'The map is a claim' && JSON.stringify(pSel.selected) === '["sample0003"]');
  // By now earlier sections have added pieces of their own, so expect the lineage of the live graph.
  const liveFlows = g13.flows.map((x) => [x.source, x.target, x.note, x.kind]);
  check('Plateaus upstream and downstream light up like the network', JSON.stringify(pSel.up) === JSON.stringify(bfs('sample0003', 'up', liveFlows)) && JSON.stringify(pSel.down) === JSON.stringify(bfs('sample0003', 'down', liveFlows)) && pSel.trailsUp === pSel.edgesUp, JSON.stringify(pSel));
  await pl.waitForTimeout(700);
  await pl.screenshot({ path: join(SHOTS, '13-plateau-selected.png') });
  await pl.locator('#drawer-close').click();

  // Villages behave like reference marks.
  const antId = g13.sources.find((x) => x.title === 'Actor–network theory').id;
  await pl.evaluate(() => window.__flows.map.fit({ duration: 0 }));
  await pl.locator(`.ref[data-ref="${antId}"] .village`).hover();
  await pl.waitForSelector('.ref-card:not([hidden])');
  check('Hovering a village shows its reference', (await pl.locator('.ref-card .rc-open').getAttribute('href')) === g13.sources.find((x) => x.id === antId).url);
  const [pPop] = await Promise.all([pctx.waitForEvent('page'), pl.locator(`.ref[data-ref="${antId}"] .village`).click()]);
  await pPop.waitForLoadState();
  check('Clicking a village opens the reference', pPop.url() === g13.sources.find((x) => x.id === antId).url, pPop.url());
  await pPop.close();
  await pl.mouse.move(5, 400);

  // Only the admin moves pieces: for a reader, dragging a plateau pans the whole map.
  const beforeDrag = await terrainOk();
  const dragBox = await pl.locator('.plateau[data-id="sample0009"] .grass').boundingBox();
  await pl.mouse.move(dragBox.x + dragBox.width / 2, dragBox.y + dragBox.height * 0.25);
  await pl.mouse.down();
  await pl.mouse.move(dragBox.x + dragBox.width / 2 + 60, dragBox.y + dragBox.height * 0.25 + 40, { steps: 8 });
  await pl.mouse.up();
  await pl.waitForTimeout(300);
  const pannedBox = await pl.locator('.plateau[data-id="sample0009"] .grass').boundingBox();
  check(
    'A reader dragging a plateau pans the map; the plateau stays where it is on the land',
    (await terrainOk()).json === beforeDrag.json && Math.abs(pannedBox.x - dragBox.x - 60) < 3 && Math.abs(pannedBox.y - dragBox.y - 40) < 3,
    `moved ${(pannedBox.x - dragBox.x).toFixed(0)},${(pannedBox.y - dragBox.y).toFixed(0)}`,
  );

  // The admin, in the map editor: dragging places the piece, and the land regrows around it.
  const ectx = await freshContext({ viewport: { width: 1280, height: 800 } });
  await ectx.addInitScript((k) => sessionStorage.setItem('tf-admin-key', k), ADMIN);
  const ed = await ectx.newPage();
  watch(ed, 'editor');
  await ed.goto(BASE + '/?edit');
  await ed.waitForSelector('.map-editor');
  await ed.click('#layer-plateau');
  await ed.waitForSelector('.plateau');
  await ed.waitForTimeout(400);
  const edBefore = await terrainOk(ed);
  const edBox = await ed.locator('.plateau[data-id="sample0009"] .grass').boundingBox();
  await ed.mouse.move(edBox.x + edBox.width / 2, edBox.y + edBox.height * 0.25);
  await ed.mouse.down();
  await ed.mouse.move(edBox.x + edBox.width / 2 - 70, edBox.y + edBox.height * 0.25 + 50, { steps: 8 });
  await ed.mouse.up();
  await ed.waitForFunction(() => !document.querySelector('svg.map').classList.contains('landscape-moving'), null, { timeout: 15000 });
  const edAfter = await terrainOk(ed);
  check('In the map editor, dragging a plateau regrows the land around it, still clear of plateaus and paths', edAfter.json !== edBefore.json && edAfter.onPlateau === 0 && edAfter.inValley === 0);
  check('…and the editor counts it as placed by hand, not yet saved', (await ed.locator('.me-count').textContent()).startsWith('1 placed') && /Unsaved/.test(await ed.locator('.map-editor .form-status').textContent()));
  await ectx.close();

  // The switch, remembered across visits.
  await pl.click('#layer-network');
  check('The switch shows the network', (await pl.locator('svg.map.layer-network').count()) === 1 && (await pl.locator('.ground').isHidden()));
  await pl.reload();
  await pl.waitForSelector('.node');
  check('…and the choice is remembered', (await pl.locator('svg.map.layer-network').count()) === 1);
  await pl.click('#layer-plateau');
  check('…and switches back', (await pl.locator('svg.map.layer-plateau').count()) === 1 && (await pl.locator('.ground').isVisible()));
  await pctx.close();

  // Night, phones, reduced motion.
  const pnight = await freshContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: 'dark', reducedMotion: 'reduce' });
  await pnight.clock.setFixedTime(new Date(2026, 11, 22, 23, 15));
  const pn = await pnight.newPage();
  watch(pn, 'plateau-phone');
  await pn.goto(BASE + '/');
  await pn.waitForSelector('.plateau');
  await pn.waitForTimeout(300);
  const pPhone = await pn.evaluate(() => {
    const box = (el) => el.getBoundingClientRect();
    const overlap = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const toggle = document.querySelector('.layer-toggle');
    return {
      bg: getComputedStyle(document.querySelector('.map-wrap')).backgroundColor,
      overflow: document.documentElement.scrollWidth > innerWidth,
      buttons: [...toggle.querySelectorAll('button')].map((b) => Math.round(box(b).height)),
      keyClash: overlap(box(toggle), box(document.querySelector('.legend'))) || overlap(box(toggle), box(document.querySelector('.map-controls'))),
      grazing: getComputedStyle(document.querySelector('.animal .head')).animationName,
      ripples: document.querySelector('.river-ripples') ? getComputedStyle(document.querySelector('.river-ripples')).animationName : 'none',
      travellers: getComputedStyle(document.querySelector('.trail-travellers')).display,
    };
  });
  check('Plateau layer at night', pPhone.bg === 'rgb(27, 40, 38)', pPhone.bg);
  check('Plateau layer at 360px: no sideways scrolling, switch clear of the key and zoom, 44px targets', !pPhone.overflow && !pPhone.keyClash && pPhone.buttons.every((b) => b >= 44), JSON.stringify(pPhone));
  check('Reduced motion: animals, water and travellers keep still', pPhone.grazing === 'none' && pPhone.ripples === 'none' && pPhone.travellers === 'none', JSON.stringify(pPhone));
  await pn.screenshot({ path: join(SHOTS, '14-plateau-phone-night.png') });
  await pnight.close();

  // ---------------------------------------------------------------- 14. the shepherd and the herd
  const sctx = await freshContext({ viewport: { width: 1280, height: 800 } });
  await sctx.route(/^https:\/\/(en\.wikipedia\.org|arxiv\.org|doi\.org|www\.theatlantic\.com|example\.org)\//, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>stub</title>stub' }),
  );
  const sp = await sctx.newPage();
  watch(sp, 'shepherd');
  const scrollTo = (share) =>
    sp.evaluate((share) => {
      const b = document.querySelector('#drawer-body');
      b.scrollTop = (b.scrollHeight - b.clientHeight) * share;
    }, share);
  const shepherdAt = () => sp.evaluate(() => window.__flows.map.shepherd.position);
  const plateauOf = (id) => sp.evaluate((id) => window.__flows.map.landscape().plateaus.find((p) => p.id === id), id);
  const herdCount = async () => Number(await sp.locator('#herd-count').textContent());
  await sp.goto(BASE + '/a/sample0003');
  await sp.waitForSelector('.reader-title');
  await sp.waitForFunction(() => window.__flows.map.shepherd.placed);
  await sp.waitForTimeout(600);
  const home = await plateauOf('sample0003');
  const s0 = await shepherdAt();
  check('Opening a piece puts the reader’s shepherd on its plateau', Math.hypot(s0.x - home.x, s0.y - home.y) < home.R && (await herdCount()) === 0);
  // The reading rail: the shepherd at the top, the piece's animal waiting at the bottom.
  const railState = () =>
    sp.evaluate(() => {
      const rail = document.querySelector('.read-rail').getBoundingClientRect();
      const thumb = document.querySelector('.rail-thumb').getBoundingClientRect();
      const goal = document.querySelector('.rail-goal');
      return { at: (thumb.top - rail.top) / rail.height, goal: goal.className, label: goal.textContent, scrollbar: getComputedStyle(document.querySelector('#drawer-body')).scrollbarWidth };
    });
  const r0 = await railState();
  check('The article’s scroll rail has the shepherd at the top and “+1” at the bottom', r0.at < 0.1 && r0.label.startsWith('+1') && !r0.goal.includes('is-reached') && r0.scrollbar === 'none', JSON.stringify(r0));
  check('The shepherd on the rail wears the reader’s outfit', (await sp.locator('.rail-thumb .shepherd-avatar .sh-hat').count()) > 0);
  // Straight to the bottom is faster than 333 words a minute: no animal yet.
  await scrollTo(1);
  await sp.waitForTimeout(1500);
  const rushed = await sp.evaluate(() => ({ herd: document.querySelector('#herd-count').textContent, goal: document.querySelector('.rail-goal').className, notice: document.querySelector('#notice')?.textContent || '' }));
  check('Skimming to the end too fast (over 333 words a minute) earns no animal yet', rushed.herd === '0' && rushed.goal.includes('is-waiting') && rushed.notice.includes('333'), JSON.stringify(rushed));
  // A minute of reading later (the piece is 163 words), the animal joins.
  const spendMinute = () => sp.evaluate(() => (window.__flows.state.reading.activeMs += 60000));
  await spendMinute();
  await sp.waitForFunction(() => document.querySelector('#herd-count').textContent === '1');
  const lit = await sp.evaluate(() => ({
    goal: document.querySelector('.rail-goal').className,
    chip: document.querySelector('#shepherd-button').className,
    plus: document.querySelector('.sp-plus').textContent,
    rising: document.querySelector('.sp-plus').classList.contains('is-rising'),
    said: document.querySelector('#herd-announce').textContent,
  }));
  check('Reaching the end lights up the +1 on the rail', lit.goal.includes('is-reached'), lit.goal);
  check('…and at the same time the map’s counter shows “+1” with the new animal', lit.chip.includes('is-plus') && lit.rising && /^\+1 (sheep|cow|goat)$/.test(lit.plus), JSON.stringify(lit));
  check('Reading to the end adds an animal to the herd', lit.said.includes('joins your herd') && (await sp.locator('.shepherd-herd .follower').count()) === 1);
  check('The +1 shows on the map, not in the article', (await sp.locator('#drawer .sp-plus, #drawer #shepherd').count()) === 0 && (await sp.evaluate(() => document.querySelector('.sp-plus').getBoundingClientRect().right <= document.querySelector('#drawer').getBoundingClientRect().left)));
  await sp.screenshot({ path: join(SHOTS, '14-plus-one.png') });

  // Next piece: chosen from the Flow on list. Scrolling walks the shepherd there.
  await sp.locator('.read-on-title', { hasText: 'Notes that talk' }).click();
  await sp.waitForFunction(() => document.querySelector('.reader-title')?.textContent === 'Notes that talk to each other');
  await sp.waitForTimeout(400);
  const target = await plateauOf('sample0006');
  const trail = await sp.evaluate(() => window.__flows.map.landscape().trails.find((t) => t.key === 'sample0003>sample0006').points);
  const start = await shepherdAt();
  await scrollTo(0.5);
  await sp.waitForTimeout(500);
  const mid = await shepherdAt();
  const nearTrail = Math.min(...trail.map((q) => Math.hypot(q.x - mid.x, q.y - mid.y)));
  check(
    'Halfway through the piece, the shepherd is out on the footpath between the plateaus',
    nearTrail < 6 && Math.hypot(mid.x - start.x, mid.y - start.y) > 15 && Math.hypot(mid.x - target.x, mid.y - target.y) > target.R * 0.6,
    `${nearTrail.toFixed(1)} from the path`,
  );
  const rMid = await railState();
  check('Halfway through, the shepherd is halfway down the rail', rMid.at > 0.3 && rMid.at < 0.65, rMid.at.toFixed(2));
  // Clicking the rail jumps through the article.
  const railBox = await sp.locator('.read-rail').boundingBox();
  await sp.mouse.click(railBox.x + railBox.width / 2, railBox.y + 18 + (railBox.height - 72) * 0.25);
  const jumped = await sp.evaluate(() => {
    const b = document.querySelector('#drawer-body');
    return b.scrollTop / (b.scrollHeight - b.clientHeight);
  });
  check('Clicking the rail scrolls the article to that point', Math.abs(jumped - 0.25) < 0.12, jumped.toFixed(2));
  await scrollTo(0.1);
  await sp.waitForTimeout(400);
  const back = await shepherdAt();
  check('Scrolling back up walks the shepherd back', Math.hypot(back.x - start.x, back.y - start.y) < Math.hypot(mid.x - start.x, mid.y - start.y));
  await spendMinute();
  await scrollTo(1);
  await sp.waitForFunction(() => document.querySelector('#herd-count').textContent === '2');
  const arrived = await shepherdAt();
  check('At the end of the piece the shepherd reaches its plateau, and a second animal joins', Math.hypot(arrived.x - target.x, arrived.y - target.y) < target.R);
  await sp.waitForTimeout(1200);
  const herdNear = await sp.evaluate(() => {
    const p = window.__flows.map.shepherd.position;
    return [...document.querySelectorAll('.shepherd-herd .follower')].map((f) => {
      const m = new DOMMatrix(getComputedStyle(f).transform);
      return Math.hypot(m.e - p.x, m.f - p.y);
    });
  });
  check('The herd follows the shepherd', herdNear.length === 2 && herdNear.every((d) => d < 30), herdNear.map((d) => d.toFixed(0)).join(','));
  check('The map keeps the shepherd in view while they walk', await sp.evaluate(() => {
    const r = document.querySelector('.shepherd').getBoundingClientRect();
    return r.right > 0 && r.left < document.querySelector('#drawer').getBoundingClientRect().left && r.top > 0 && r.bottom < innerHeight;
  }));
  await sp.screenshot({ path: join(SHOTS, '15-shepherd.png') });

  // A reference: the shepherd heads straight for its village.
  const cite = sp.locator('.prose .cite a').first();
  const citeSource = await cite.getAttribute('data-source');
  const [refTab] = await Promise.all([sctx.waitForEvent('page'), cite.click()]);
  await refTab.close();
  const reached = await sp
    .waitForFunction(
      (id) => {
        const v = document.querySelector(`.ref[data-ref="${id}"]`);
        const p = window.__flows.map.shepherd.position;
        if (!v || !p) return false;
        const t = v.transform.baseVal.consolidate().matrix;
        return Math.hypot(t.e - p.x, t.f - p.y) < 6;
      },
      citeSource,
      { timeout: 5000 },
    )
    .then(() => true, () => false);
  check('Opening a reference sends the shepherd to its village', reached);

  // Kept in the browser: after a reload the herd and the shepherd's place are still there.
  await sp.goto(BASE + '/');
  await sp.waitForFunction(() => window.__flows.map.shepherd.placed);
  const remembered = await sp.evaluate((id) => {
    const t = document.querySelector(`.ref[data-ref="${id}"]`).transform.baseVal.consolidate().matrix;
    const p = window.__flows.map.shepherd.position;
    return { d: Math.hypot(t.e - p.x, t.f - p.y), herd: document.querySelector('#herd-count').textContent };
  }, citeSource);
  check('The herd and the shepherd’s place are remembered in this browser', remembered.herd === '2' && remembered.d < 6, JSON.stringify(remembered));

  // A shepherd account: the herd and outfit follow the reader to another device.
  const HERD_PASS = 'a herd passphrase that is long enough';
  const openPanel = async (page) => {
    if (await page.locator('#shepherd-card').isHidden()) await page.click('#shepherd-button');
    await page.waitForSelector('#shepherd-card:not([hidden])');
  };
  await openPanel(sp);
  check('The shepherd panel sits at the top right of the map', await sp.evaluate(() => {
    const r = document.querySelector('#shepherd-button').getBoundingClientRect();
    return r.top < 120 && innerWidth - r.right < 40;
  }));
  await sp.locator('.sp-tabs button', { hasText: 'Create a shepherd' }).click();
  check('Creating a shepherd shows the passphrase note', (await sp.locator('#shepherd-card .sp-note').textContent()).includes('Please note it down somewhere'));
  await sp.fill('#sp-username', 'Ewe Tester');
  await sp.fill('#sp-pass', HERD_PASS);
  await sp.locator('#shepherd-card form button[type=submit]').click();
  await sp.waitForFunction(() => document.querySelector('#shepherd-button .sp-name')?.textContent === 'Ewe Tester');
  check('A reader can create a shepherd with a username and passphrase', (await sp.locator('#herd-count').textContent()) === '2');
  const byKind = await sp.$$eval('#shepherd-card .sp-herd .sp-animal', (els) => els.map((el) => ({ svg: Boolean(el.querySelector('svg')), n: Number(el.querySelector('.sp-times').textContent.replace('×', '')) })));
  check('The shepherd panel shows each kind of animal with “×n”', byKind.length >= 3 && byKind.every((k) => k.svg) && byKind.reduce((sum, k) => sum + k.n, 0) === 2, JSON.stringify(byKind));
  // The outfit: a flat cap and a loch-blue tunic, on the map and in the panel.
  await sp.locator('.sp-hat', { hasText: 'Flat cap' }).click();
  await sp.locator('.sp-swatch[aria-label="Tunic: Loch blue"]').click();
  const worn = await sp.evaluate(() => ({
    tunic: document.querySelector('.shepherd').style.getPropertyValue('--sh-tunic'),
    cap: document.querySelector('.shepherd .sh-hat').getAttribute('d').includes('4.4'),
    chip: document.querySelector('#shepherd-button .shepherd-avatar').style.getPropertyValue('--sh-tunic'),
    pressed: document.querySelector('.sp-hat[aria-pressed="true"]').textContent,
  }));
  check('The hat and clothes can be changed, and the shepherd on the map wears them', worn.tunic === '#3f6f9f' && worn.cap && worn.chip === '#3f6f9f' && worn.pressed.includes('Flat cap'), JSON.stringify(worn));
  await sp.screenshot({ path: join(SHOTS, '16-shepherd-panel.png') });
  await sp.waitForTimeout(1200); // the outfit is sent to the site after a moment
  const other = await freshContext({ viewport: { width: 1280, height: 800 } });
  const op = await other.newPage();
  watch(op, 'other-device');
  await op.goto(BASE + '/');
  await op.waitForSelector('.plateau');
  check('A new device starts with no herd', (await op.locator('#herd-count').textContent()) === '0');
  await openPanel(op);
  await op.locator('.sp-tabs button', { hasText: 'Log in' }).click();
  await op.fill('#sp-username', 'ewe tester');
  await op.fill('#sp-pass', 'not the passphrase');
  await op.locator('#shepherd-card form button[type=submit]').click();
  await op.waitForFunction(() => /doesn’t match/.test(document.querySelector('#shepherd-card .form-status')?.textContent || ''));
  check('Logging in with the wrong passphrase is refused', true);
  await op.fill('#sp-pass', HERD_PASS);
  await op.locator('#shepherd-card form button[type=submit]').click();
  await op.waitForFunction(() => document.querySelector('#herd-count').textContent === '2');
  await op.waitForFunction(() => window.__flows.map.shepherd.placed);
  const there = await op.evaluate(() => ({ name: document.querySelector('#shepherd-button .sp-name').textContent, tunic: document.querySelector('.shepherd').style.getPropertyValue('--sh-tunic'), followers: document.querySelectorAll('.shepherd-herd .follower').length }));
  check('Logging in on another device brings the herd, the outfit and the shepherd over', there.name === 'Ewe Tester' && there.tunic === '#3f6f9f' && there.followers === 2, JSON.stringify(there));
  op.on('dialog', (d) => d.accept());
  await openPanel(op);
  await op.locator('#shepherd-card button', { hasText: 'Log out' }).click();
  await op.waitForFunction(() => document.querySelector('#herd-count').textContent === '0');
  check('Logging out leaves nothing of the shepherd on that device', (await op.locator('#shepherd-button .sp-name').textContent()) === 'Shepherd' && (await op.evaluate(() => localStorage.getItem('tf-shepherd'))) === null);
  await op.locator('.sp-tabs button', { hasText: 'Log in' }).click();
  await op.fill('#sp-username', 'Ewe Tester');
  await op.fill('#sp-pass', HERD_PASS);
  await op.locator('#shepherd-card form button[type=submit]').click();
  await op.waitForFunction(() => document.querySelector('#herd-count').textContent === '2');
  await op.locator('#shepherd-card button', { hasText: 'Delete this shepherd' }).click();
  await op.waitForFunction(() => document.querySelector('#shepherd-button .sp-name')?.textContent === 'Shepherd');
  const gone = await json('/api/account/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'Ewe Tester', passphrase: HERD_PASS }) });
  check('A shepherd can delete their account', gone.status === 404, JSON.stringify(gone.body));
  await openPanel(op);
  await op.locator('#shepherd-card button', { hasText: 'Start a new herd' }).click();
  check('“Start a new herd” clears the herd in this browser', (await op.locator('#herd-count').textContent()) === '0' && (await op.locator('.shepherd-herd .follower').count()) === 0);
  await other.close();

  // The network view: no shepherd on the map, but reading still earns animals.
  await sp.keyboard.press('Escape');
  await sp.click('#layer-network');
  await sp.goto(BASE + '/a/sample0001');
  await sp.waitForSelector('.read-on');
  check('In the network view the shepherd stays off the map', await sp.locator('.shepherd-layer').isHidden());
  await spendMinute();
  await sp.evaluate(() => {
    const b = document.querySelector('#drawer-body');
    b.scrollTop = b.scrollHeight;
  });
  await sp.waitForFunction(() => document.querySelector('#herd-count').textContent === '3');
  check('Reading to the end in the network view still adds an animal', true);
  await sctx.close();

  // ---------------------------------------------------------------- 15. day and night, the key, the admin's map
  const dctx = await freshContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' });
  await dctx.clock.setFixedTime(new Date(2026, 11, 22, 12, 0));
  const dn = await dctx.newPage();
  watch(dn, 'day-night');
  await dn.goto(BASE + '/');
  await dn.waitForSelector('.node');
  const themeNow = () => dn.evaluate(() => ({ theme: document.documentElement.dataset.theme, label: document.querySelector('#theme-toggle').textContent, stored: localStorage.getItem('tf-theme') }));
  const noon = await themeNow();
  check('At noon on the device’s clock the map is in day mode (whatever the system setting)', noon.theme === 'light' && noon.label === 'Night' && !noon.stored, JSON.stringify(noon));
  await dn.click('#theme-toggle');
  const switched = await themeNow();
  const until = JSON.parse(switched.stored || '{}').until;
  check('Switching to night lasts until the next change on the clock (19:00)', switched.theme === 'dark' && switched.label === 'Day' && until === new Date(2026, 11, 22, 19, 0).getTime(), JSON.stringify(switched));
  await dctx.clock.setFixedTime(new Date(2026, 11, 22, 19, 30));
  await dn.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const evening = await themeNow();
  check('…and at 19:30 the clock is in charge again: night, with no switch remembered', evening.theme === 'dark' && !evening.stored, JSON.stringify(evening));
  await dctx.clock.setFixedTime(new Date(2026, 11, 23, 7, 5));
  await dn.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  check('At 07:05 the next morning it is day again', (await themeNow()).theme === 'light');
  // The key starts closed.
  const keyState = () => dn.evaluate(() => ({ expanded: document.querySelector('#legend-toggle').getAttribute('aria-expanded'), hidden: document.querySelector('#legend-body').hidden }));
  const key0 = await keyState();
  await dn.click('#legend-toggle');
  const key1 = await keyState();
  check('The key is closed at first and opens when pressed', key0.expanded === 'false' && key0.hidden && key1.expanded === 'true' && !key1.hidden, JSON.stringify([key0, key1]));
  // A piece read to the end is toned down on the map, plateau and title.
  await dn.goto(BASE + '/a/sample0004');
  await dn.waitForSelector('.reader-title');
  await dn.evaluate(() => (window.__flows.state.reading.activeMs += 60000));
  await dn.evaluate(() => {
    const b = document.querySelector('#drawer-body');
    b.scrollTop = b.scrollHeight;
  });
  await dn.waitForFunction(() => document.querySelector('#herd-count').textContent === '1');
  check('…but not while it is the piece being read', (await dn.locator('.node.is-read').count()) === 0);
  await dn.keyboard.press('Escape');
  await dn.click('#layer-plateau');
  await dn.waitForSelector('.plateau.is-read');
  const dulled = await dn.evaluate(() => ({
    plateaus: [...document.querySelectorAll('.plateau.is-read')].map((el) => el.dataset.id),
    filter: getComputedStyle(document.querySelector('.plateau.is-read')).filter,
    title: getComputedStyle(document.querySelector('.node.is-read .node-label')).fillOpacity,
    other: getComputedStyle(document.querySelector('.node:not(.is-read) .node-label')).fillOpacity,
  }));
  check('A piece read to the end keeps its plateau colour, and its name fades', dulled.plateaus.join() === 'sample0004' && dulled.filter === 'none' && Number(dulled.title) < Number(dulled.other), JSON.stringify(dulled));
  // The reader's animals carry a thin black outline.
  await dn.click('#shepherd-button');
  check('The herd row has no sentence above it, and its animals are outlined', (await dn.locator('.sp-head p').count()) === 0 && (await dn.$eval('.sp-animal svg', (el) => getComputedStyle(el).filter)).includes('drop-shadow'));
  await dn.click('#shepherd-button');
  // Classic or 8-bit: a switch in the top bar, remembered in this browser.
  await dn.click('.look-toggle');
  await dn.waitForURL((u) => u.pathname === '/8bit/');
  await dn.waitForSelector('.node');
  check('The 8-bit switch opens the 8-bit map, and the read piece’s name is faded there too', (await dn.locator('.plateau.is-read[data-id="sample0004"]').count()) === 1);
  await dn.goto(BASE + '/a/sample0001');
  await dn.waitForURL((u) => u.pathname === '/8bit/a/sample0001');
  check('…a classic address then opens in 8-bit, on the same piece', (await dn.locator('.reader-title').textContent()) === 'Follow the actors');
  await dn.goto(BASE + '/8bit/about');
  await dn.click('.look-toggle');
  await dn.waitForURL((u) => u.pathname === '/about');
  await dn.goto(BASE + '/');
  await dn.waitForSelector('.node');
  check('…and the Classic switch brings it back for good', new URL(dn.url()).pathname === '/' && (await dn.evaluate(() => localStorage.getItem('tf-look'))) === 'classic');
  await dctx.close();

  // The admin's map: themes, a painted river, placed pieces.
  const mapNow = async () => (await json('/api/admin/map', { headers: { 'x-admin-key': ADMIN } })).body;
  const m0 = await mapNow();
  const noKey = await json('/api/admin/map', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(m0) });
  check('Only the admin can change the map', noKey.status === 401, String(noKey.status));
  const riverPts = Array.from({ length: 30 }, (_, i) => [-300 + i * 20, 40 * Math.sin(i / 4)]);
  const saved = await adminPost('/api/admin/map', { ...m0, themes: [{ id: 'th0cities', name: 'Cities' }, { id: 'th0maps', name: 'maps' }], rivers: [{ id: 'rv0cities', theme: 'th0cities', points: riverPts }], positions: { sample0002: [200, -150] } }, 'PUT');
  check('The admin saves themes, a painted river and a placed piece', saved.status === 200 && saved.body.rev === m0.rev + 1 && saved.body.themes[0].name === 'cities', JSON.stringify(saved.body).slice(0, 200));
  const stale = await adminPost('/api/admin/map', m0, 'PUT');
  check('A save from an out-of-date copy is refused, not overwritten', stale.status === 409, String(stale.status));
  const badRiver = await adminPost('/api/admin/map', { ...saved.body, rivers: [{ id: 'rv0x', theme: 'nope', points: riverPts }] }, 'PUT');
  check('A river must belong to a theme', badRiver.status === 400);
  const mctx = await freshContext({ viewport: { width: 1280, height: 800 } });
  const mp = await mctx.newPage();
  watch(mp, 'painted');
  await mp.goto(BASE + '/?fresh');
  await mp.click('#layer-plateau');
  await mp.waitForSelector('.river.is-painted');
  const painted = await mp.evaluate(() => {
    const pos = Object.fromEntries(window.__flows.map.positions().map((p) => [p.id, p]));
    return { name: document.querySelector('.river-name-text')?.textContent, placed: pos.sample0002, painted: document.querySelectorAll('.river.is-painted').length };
  });
  check('Readers see the painted river, named after its theme', painted.painted === 1 && painted.name === 'cities', JSON.stringify(painted));
  check('…and the placed piece exactly where the admin put it', painted.placed.pinned && painted.placed.x === 200 && painted.placed.y === -150, JSON.stringify(painted.placed));
  const nearRiver = await mp.evaluate(async (pts) => {
    const { nearestOnPath } = await import('/js/terrain.js');
    const river = pts.map(([x, y]) => ({ x, y }));
    return window.__flows.map.positions().map((p) => ({ id: p.id, cities: window.__flows.state.index.byId.get(p.id).tags.includes('cities'), d: nearestOnPath(river, p.x, p.y).d }));
  }, riverPts);
  const themed = nearRiver.filter((n) => n.cities);
  check('Pieces tagged with the theme settle in its valley, beside the river', themed.length === 4 && themed.every((n) => n.d > 30 && n.d < 140), themed.map((n) => n.d.toFixed(0)).join(','));
  check('No piece sits on the water', nearRiver.every((n) => n.id === 'sample0002' || n.d > 30), nearRiver.map((n) => n.d.toFixed(0)).join(','));
  await mp.goto(BASE + '/submit');
  await mp.waitForSelector('.theme-picker');
  await mp.click('.theme-chip:has-text("maps")');
  const tagsWithTheme = await mp.inputValue('input[name=tags]');
  await mp.click('.theme-chip:has-text("maps")');
  check('Writers pick themes as tags in the form (and can take them off again)', tagsWithTheme === 'maps, ' && (await mp.inputValue('input[name=tags]')) === '', JSON.stringify(tagsWithTheme));
  await mctx.close();
  const renamed = await adminPost('/api/admin/map', { ...saved.body, themes: [{ id: 'th0cities', name: 'city life' }, { id: 'th0maps', name: 'maps' }] }, 'PUT');
  const afterRename = (await json('/api/graph?fresh=1')).body.articles;
  check('Renaming a theme renames the tag on its pieces', renamed.status === 200 && afterRename.filter((a) => a.tags.includes('city life')).length === 4 && !afterRename.some((a) => a.tags.includes('cities')));
  // Put the map back as it was.
  const back1 = await adminPost('/api/admin/map', { ...renamed.body, themes: [{ id: 'th0cities', name: 'cities' }, { id: 'th0maps', name: 'maps' }] }, 'PUT');
  await adminPost('/api/admin/map', { rev: back1.body.rev, autoRivers: true, themes: [], rivers: [], positions: {} }, 'PUT');

  // ---------------------------------------------------------------- 16. English and Turkish
  // The dev server runs with TRANSLATOR=fake: "translations" are the text marked TR·.
  const cfg = (await json('/api/config')).body;
  check('The site is called Pondering on Plateaus, and says it can translate', cfg.siteName === 'Pondering on Plateaus' && cfg.translation === true && cfg.languages.join() === 'en,tr', JSON.stringify([cfg.siteName, cfg.translation]));
  const lctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  const lp = await lctx.newPage();
  watch(lp, 'languages');
  await lp.goto(`${BASE}/`);
  await lp.waitForSelector('.node');
  check('English by default, under the new name', (await lp.getAttribute('html', 'lang')) === 'en' && (await lp.title()) === 'Pondering on Plateaus' && (await lp.textContent('#site-title')).trim() === 'Pondering on Plateaus');
  const switchBox = await lp.locator('.lang-toggle').boundingBox();
  check('The language switch sits at the top right', switchBox && switchBox.x > 1000 && switchBox.y < 60, JSON.stringify(switchBox));
  await Promise.all([lp.waitForNavigation(), lp.click('.lang-toggle')]);
  await lp.waitForSelector('.node');
  check('The switch turns the page Turkish, title included', (await lp.getAttribute('html', 'lang')) === 'tr' && (await lp.title()) === 'Yaylalarda Düşünceler' && (await lp.textContent('#site-title')).trim() === 'Yaylalarda Düşünceler', await lp.title());
  const trNav = await lp.$$eval('.topnav > *', (els) => els.map((e) => e.textContent.trim()));
  const trBits = await lp.evaluate(() => [document.querySelector('#search').placeholder, document.querySelector('#filter-button').textContent.trim(), document.querySelector('.legend-toggle, .legend summary, [aria-controls="legend-body"]')?.textContent.trim() || '']);
  check('The top bar, search and key speak Turkish', trNav.includes('Gönder') && trNav.includes('Hakkında') && /Bir yazı/.test(trBits[0]) && trBits[1].startsWith('Süz') && trBits[2] === 'Lejant', JSON.stringify([trNav, trBits]));
  const trLabels = await lp.$$eval('.node-label', (els) => els.map((e) => e.textContent));
  check('Piece titles on the map come translated', trLabels.length > 0 && trLabels.every((t) => t.startsWith('TR·')), trLabels.slice(0, 3).join(' | '));
  await lp.fill('#search', 'Follow the actors');
  await lp.waitForSelector('#search-results:not([hidden]) li');
  check('Search still finds a piece by its original title', (await lp.textContent('#search-results')).includes('TR·Follow the actors'));
  await lp.fill('#search', '');
  await lp.goto(`${BASE}/a/sample0001`);
  await lp.waitForSelector('.original-lang .ol-toggle');
  const trTitle = await lp.textContent('.reader-title');
  const trLine = await lp.textContent('.original-lang');
  const filedThen = await lp.evaluate(() => document.querySelector('.filed').nextElementSibling?.className);
  check('A piece opens translated, title and body', trTitle.startsWith('TR·') && (await lp.textContent('.prose')).includes('TR·'), trTitle);
  check('After "filed under", the piece says it was first published in English', filedThen === 'original-lang' && trLine.includes('İlk olarak İngilizce yayımlandı.') && trLine.includes('Makine çevirisi'), trLine);
  check('Tags show translated labels', (await lp.textContent('.filed')).includes('tr·'));
  await lp.click('.ol-toggle');
  check('"Show the original" brings back the text as written', !(await lp.textContent('.reader-title')).startsWith('TR·') && (await lp.getAttribute('.ol-toggle', 'aria-pressed')) === 'true');
  await lp.click('.ol-toggle');
  check('…and back to the translation', (await lp.textContent('.reader-title')).startsWith('TR·'));
  await lp.goto(`${BASE}/submit`);
  await lp.waitForSelector('select[name=lang]');
  check('The form speaks Turkish and asks which language the piece is in', (await lp.textContent('.form-title')) === 'Bir yazı gönderin' && (await lp.inputValue('select[name=lang]')) === 'tr');
  // A Turkish piece, published by the admin, reads translated in English.
  const trPiece = await adminPost('/api/articles', { title: 'Yaylada bir gün', pen_name: 'Ayşe', body: 'Sabah erkenden yola çıktık.', tags: ['yayla'], lang: 'tr' });
  check('A piece can be published as Turkish', trPiece.status === 201 && trPiece.body.status === 'published', JSON.stringify(trPiece.body).slice(0, 120));
  const enView = (await json(`/api/articles/${trPiece.body.id}?lang=en`)).body;
  const trView = (await json(`/api/articles/${trPiece.body.id}?lang=tr`)).body;
  check('…English readers get it translated, Turkish readers as written', enView.title === 'EN·Yaylada bir gün' && enView.original.title === 'Yaylada bir gün' && trView.title === 'Yaylada bir gün' && !trView.translated, JSON.stringify([enView.title, trView.title]));
  await lp.goto(`${BASE}/about`);
  check('The About page is in Turkish, and says pieces are machine-translated', (await lp.textContent('main h1:visible')) === 'Hakkında' && (await lp.textContent('main')).includes('Workers AI') && !(await lp.isVisible('.i18n-block[lang=en]')));
  await lp.goto(`${BASE}/8bit/`);
  await lp.waitForSelector('.node, .plateau');
  check('The 8-bit look keeps the language', (await lp.getAttribute('html', 'lang')) === 'tr' && (await lp.textContent('#site-title')).trim() === 'Yaylalarda Düşünceler');
  await Promise.all([lp.waitForNavigation(), lp.click('.lang-toggle')]);
  check('…and switches back to English', (await lp.getAttribute('html', 'lang')) === 'en' && (await lp.textContent('#site-title')).trim() === 'Pondering on Plateaus');
  await lp.screenshot({ path: `${SHOTS}/16-8bit-english.png` });
  await lctx.close();
  await adminPost(`/api/admin/${trPiece.body.id}`, null, 'DELETE');

  // ---------------------------------------------------------------- 10. rate limit (not stored in D1)
  let limited = false;
  for (let i = 0; i < 8 && !limited; i++) {
    const r = await json('/api/articles', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: `spam ${i}`, body: 'x', turnstile_token: 'XXXX.DUMMY.TOKEN.XXXX' }) });
    limited = r.status === 429;
  }
  check('Public submissions are rate-limited', limited);

  // ---------------------------------------------------------------- 11. no IP / user agent in D1
  const needles = ['127.0.0.1', '::1', 'Mozilla', 'HeadlessChrome', 'Chrome/', 'AppleWebKit', 'node-fetch', 'undici'];
  const d1 = join(STATE, 'v3', 'd1');
  const files = [];
  const walk = (dir) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f);
      if (statSync(p).isDirectory()) walk(p);
      else files.push(p);
    }
  };
  walk(d1);
  const hits = [];
  for (const f of files) {
    const bytes = readFileSync(f).toString('latin1');
    for (const n of needles) if (bytes.includes(n)) hits.push(`${f}: ${n}`);
  }
  check('No IP address or user agent anywhere in the D1 files (incl. WAL)', files.length > 0 && hits.length === 0, `${files.length} files scanned${hits.length ? `; ${hits.join('; ')}` : ''}`);

  check('No JavaScript errors in any page', errors.length === 0, errors.join(' | '));
  await phone.close();
  await motion.close();
  await ownerCtx.close();
  await anonCtx.close();
  await ctx.close();
} catch (err) {
  check('Acceptance run completed', false, err.stack || String(err));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);
