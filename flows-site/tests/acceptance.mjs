// End-to-end acceptance checks from the brief, run against `npm run dev`.
//
//   npm run setup && npm run dev          (in one terminal, on a fresh .wrangler state)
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
function bfs(start, dir) {
  const next = new Map();
  for (const [s, t] of SAMPLE_FLOWS) {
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
  const directPrior = await map.locator('.flows-up > .flow-items:not(.flow-more) .flow-link').allTextContents();
  const directOnward = await map.locator('.flows-down > .flow-items:not(.flow-more) .flow-link').allTextContents();
  check('Prior flows: direct parents listed with notes', JSON.stringify(directPrior) === JSON.stringify(['Follow the actors']) && (await map.locator('.flows-up .note').first().textContent()).includes('traced network'), directPrior.join(' | '));
  check('Onward flows: direct children listed', JSON.stringify([...directOnward].sort()) === JSON.stringify(['A small grammar of arrows', 'Notes that talk to each other']), directOnward.join(' | '));
  await map.locator('.flows-up .lineage-toggle').click();
  await map.locator('.flows-down .lineage-toggle').click();
  const upIds = await map.evaluate(() => [...document.querySelectorAll('.node.is-up')].map((n) => n.dataset.id).sort());
  const downIds = await map.evaluate(() => [...document.querySelectorAll('.node.is-down')].map((n) => n.dataset.id).sort());
  check('Map: ancestors highlighted (transitive, through the cycle)', JSON.stringify(upIds) === JSON.stringify(bfs('sample0003', 'up')), upIds.join(','));
  check('Map: descendants highlighted (transitive, through the cycle)', JSON.stringify(downIds) === JSON.stringify(bfs('sample0003', 'down')), downIds.join(','));
  const fullPrior = await map.locator('.flows-up .flow-link').count();
  const fullOnward = await map.locator('.flows-down .flow-link').count();
  check('Full lineage lists every ancestor and descendant once', fullPrior === bfs('sample0003', 'up').length && fullOnward === bfs('sample0003', 'down').length, `${fullPrior} prior, ${fullOnward} onward`);
  check('Loop is detected and noted', await map.locator('.loop-note').isVisible());
  const faded = await map.locator('.node.is-faded').count();
  check('Unrelated articles fade', faded === 12 - 1 - new Set([...upIds, ...downIds]).size, `${faded} faded`);
  check('Article has its own URL', map.url().endsWith('/a/sample0003'));
  await map.screenshot({ path: join(SHOTS, '2-lineage.png') });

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
  const PASS = 'a long acceptance passphrase one';
  await anon.fill('input[name=title]', 'Acceptance: walking the archive');
  await anon.fill('input[name=pen_name]', 'Tester');
  await anon.fill('input[name=passphrase]', PASS);
  await anon.fill('textarea[name=summary]', 'A test piece that builds on the street remembering.');
  await anon.fill('input[name=tags]', 'walking, memory');
  await anon.locator('.picker').first().locator('input[type=search]').fill('street');
  await anon.locator('.picker').first().locator('.picker-option').first().click();
  await anon.locator('.picker').first().locator('.note-input').fill('The archive is the street itself.');
  await anon.fill('textarea[name=body]', 'Walking as **reading**.');
  await anon.locator('button.link-button', { hasText: 'Preview my mark' }).click();
  await anon.waitForFunction(() => /◆[0-9A-Z]{8}/.test(document.querySelector('.mark-preview')?.textContent || ''));
  const previewMark = (await anon.locator('.mark-preview').textContent()).trim();
  await anon.waitForSelector('.turnstile-box .hint, .turnstile-box iframe', { timeout: 15000 });
  await anon.screenshot({ path: join(SHOTS, '3-submit-form.png'), fullPage: false });
  await anon.locator('button[type=submit]').click();
  await anon.waitForSelector('.form-done');
  const doneText = await anon.locator('.form-done').textContent();
  const newId = (await anon.locator('.form-done code').textContent()).split('/a/')[1];
  check('Anonymous submission is received as pending', doneText.includes('It will appear on the map once approved'), newId);
  const sigShown = (await anon.locator('.form-done .mark').textContent()).trim();
  check('Mark preview matches the mark the server assigned', sigShown === previewMark, `${previewMark} / ${sigShown}`);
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
  check('Its flow is drawn', newEdge === 14, `${newEdge} edges`);

  // ---------------------------------------------------------------- 4. signatures
  const marks = await anon.evaluate(async (PASS) => {
    const { computeSigKey } = await import('/js/tripcode.js');
    const sign = async (pen, pass) => (await (await fetch('/api/sign', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sig_key: await computeSigKey('thought-flows:v1', pen, pass) }) })).json()).signature;
    return { same: await sign('Tester', PASS), caseVariant: await sign('  tester ', PASS), other: await sign('Tester', PASS + '!') };
  }, PASS);
  check('Same pen name + passphrase gives the same mark', marks.same === sigShown.slice(1) && marks.caseVariant === marks.same, `◆${marks.same}`);
  check('A different passphrase gives a different mark', marks.other !== marks.same, `◆${marks.other}`);

  // ---------------------------------------------------------------- 5. author edit (passphrase) + admin approval
  await anon.goto(`${BASE}/a/${newId}`);
  await anon.waitForSelector('.reader-title');
  await anon.locator('button', { hasText: 'Edit or withdraw' }).click();
  await anon.waitForSelector('.article-form');
  await anon.waitForSelector('.turnstile-box .hint, .turnstile-box iframe', { timeout: 15000 });
  await anon.fill('input[name=passphrase]', 'wrong passphrase entirely');
  await anon.fill('input[name=title]', 'Acceptance: walking the archive (revised)');
  await anon.locator('button[type=submit]').click();
  await anon.waitForSelector('.form-errors:not([hidden])');
  const wrongText = await anon.locator('.form-errors').textContent();
  check('Author edit with the wrong passphrase is refused', wrongText.includes('don’t match'), wrongText);
  await anon.waitForTimeout(300);
  await anon.fill('input[name=passphrase]', PASS);
  await anon.locator('button[type=submit]').click();
  await anon.waitForSelector('.form-done');
  check('Author edit with the right passphrase waits for approval', (await anon.locator('.form-done').textContent()).includes('Edit received'));
  await admin.reload();
  await admin.waitForSelector('text=Proposed edits (1)');
  await admin.locator('.card', { hasText: 'Edit to' }).locator('button', { hasText: 'Apply edit' }).click();
  await admin.waitForSelector('text=Proposed edits (0)');
  check('Admin applies the edit', (await json(`/api/articles/${newId}`)).body.title === 'Acceptance: walking the archive (revised)');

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
  await owner.locator('.picker').nth(1).locator('input[type=search]').fill('grammar');
  await owner.locator('.picker').nth(1).locator('.picker-option').first().click();
  await owner.fill('textarea[name=body]', 'Published at once.');
  await owner.locator('button[type=submit]', { hasText: 'Publish' }).click();
  await owner.waitForURL(/\/a\/[0-9a-z]{10}$/);
  await owner.waitForSelector('.reader-title');
  const ownerId = owner.url().split('/a/')[1];
  check('Admin-key submission is published immediately and the map flies to it', (await owner.locator('.reader-title').textContent()) === 'Acceptance: the owner’s note' && (await owner.locator(`.node[data-id="${ownerId}"].is-selected`).count()) === 1);
  check('"Feeds into" creates a flow from the new piece', (await json('/api/graph?fresh=1')).body.flows.some((f) => f.source === ownerId && f.target === 'sample0012'));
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
    builds_on: [{ id: 'sample0001', note: '<img src=x onerror="window.__xss=9">' }],
  };
  const created = await adminPost('/api/articles', evil);
  const evilId = created.body?.id;
  check('HTML in tags is rejected server-side', (await adminPost('/api/articles', { ...evil, tags: ['<svg onload=alert(1)>'] })).status === 400);
  const xp = await ctx.newPage();
  watch(xp, 'xss');
  await xp.goto(`${BASE}/a/${evilId}`);
  await xp.waitForSelector('.prose h1, .prose p:not(.summary)');
  await xp.waitForTimeout(400);
  await xp.locator(`.node[data-id="${evilId}"] .node-dot`).hover();
  await xp.fill('#search', 'evil');
  await xp.waitForTimeout(200);
  const xss = await xp.evaluate(() => ({
    flag: window.__xss,
    title: document.querySelector('.reader-title').textContent,
    pen: document.querySelector('.byline .pen').textContent,
    dangerous: document.querySelectorAll('#drawer img, #drawer script, #drawer iframe, #drawer svg, #drawer [onerror], #drawer [onclick], #drawer [style], .tooltip img, .search-results img, .map img, .map script').length,
    hrefs: [...document.querySelectorAll('.prose a[href]')].map((a) => [a.getAttribute('href'), a.getAttribute('rel')]),
    note: document.querySelector('.flows-up .note')?.textContent,
    label: document.querySelector(`.node[data-id] .node-label`) && [...document.querySelectorAll('.node-label')].some((l) => l.textContent.startsWith('<img')),
  }));
  check('XSS in title, pen name, summary, body, notes renders as inert text', xss.flag === undefined && xss.dangerous === 0 && xss.title === evil.title && xss.pen === evil.pen_name && xss.note === evil.builds_on[0].note && xss.label, `flag=${xss.flag} dangerous=${xss.dangerous}`);
  check('Only https links survive, with rel="noopener nofollow ugc"', JSON.stringify(xss.hrefs) === JSON.stringify([['https://example.org/ok', 'noopener nofollow ugc']]), JSON.stringify(xss.hrefs));
  await xp.screenshot({ path: join(SHOTS, '6-xss.png') });
  await admin.reload();
  await admin.waitForSelector('text=Published');
  check('Admin page renders hostile content inertly', (await admin.evaluate(() => window.__xss)) === undefined && (await admin.locator('#admin img, #admin script').count()) === 0);
  await xp.close();

  // ---------------------------------------------------------------- 8. withdraw with passphrase
  const W_PASS = 'withdrawal passphrase that is long';
  const sigKey = await anon.evaluate(async (p) => (await import('/js/tripcode.js')).computeSigKey('thought-flows:v1', 'Leaver', p), W_PASS);
  const signed = await adminPost('/api/articles', { title: 'Acceptance: to be withdrawn', pen_name: 'Leaver', sig_key: sigKey, body: 'Bye.' });
  const del = await json(`/api/articles/${signed.body.id}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sig_key: sigKey, turnstile_token: 'XXXX.DUMMY.TOKEN.XXXX' }) });
  check('Author can withdraw a piece with their passphrase', del.status === 200 && (await json(`/api/articles/${signed.body.id}`)).status === 404);

  // ---------------------------------------------------------------- 9. phones, dark mode, reduced motion
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, colorScheme: 'dark', reducedMotion: 'reduce' });
  const mob = await phone.newPage();
  watch(mob, 'phone');
  await mob.goto(BASE + '/');
  await mob.waitForSelector('.node');
  await mob.screenshot({ path: join(SHOTS, '7-phone-dark-map.png') });
  const layout = await mob.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > window.innerWidth || document.body.scrollWidth > window.innerWidth,
    bg: getComputedStyle(document.body).backgroundColor,
    particles: getComputedStyle(document.querySelector('.edge-flow')).display,
    smallTargets: [...document.querySelectorAll('.topbar button, .topbar a, .topbar input, .map-controls button')].filter((el) => el.offsetParent !== null && el.getBoundingClientRect().height < 44).map((el) => el.id || el.textContent.trim()),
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
