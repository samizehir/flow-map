// Browser checks for a blank site, as the official site starts: no pieces, the
// admin paints rivers on the empty map, publishes pieces and arranges them.
//
// Run against a fresh local server with no sample pieces, for instance the
// official site's copy (cd ../official && npm run dev), or this folder's:
//   rm -rf .wrangler && npx wrangler pages dev --port 8789 --binding SEED_SAMPLES=false
//   BASE=http://127.0.0.1:8789 node tests/blank-canvas.mjs
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8789';
const ADMIN = process.env.ADMIN_KEY || 'local-admin-key-change-me-0123456789';
const H = { 'content-type': 'application/json', 'x-admin-key': ADMIN };
let failed = 0;
let passed = 0;
const check = (ok, name, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const getJson = async (path, init) => (await fetch(BASE + path, init)).json();

const start = await getJson('/api/graph?fresh=1');
if (start.articles.length) {
  console.log(`This site already has ${start.articles.length} pieces: run these checks on a fresh, empty one.`);
  process.exit(1);
}
const browser = await chromium.launch();
const errors = [];
const page = async (admin = false, base = '') => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  if (admin) await ctx.addInitScript((k) => sessionStorage.setItem('tf-admin-key', k), ADMIN);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
};
const save = async (p) => {
  await p.locator('.map-editor button', { hasText: /^Save$/ }).click();
  await p.waitForFunction(() => /Saved/.test(document.querySelector('.map-editor .form-status')?.textContent || ''));
};

// A visitor sees the blank map and its invitation.
const visitor = await page();
await visitor.goto(BASE + '/');
await visitor.waitForSelector('#empty:not([hidden])');
check(true, 'A blank site shows the empty map and an invitation to submit');

// One map, two looks: the admin page offers a single editor.
const admin = await page(true);
await admin.goto(BASE + '/admin');
await admin.waitForSelector('text=Edit the map');
check((await admin.locator('a', { hasText: /^Edit/ }).count()) === 1, 'The admin page offers one map editor, for both looks');
await admin.context().close();

// The admin paints a river on the empty map; the invitation is out of the way.
const ed0 = await page(true);
const dialogs = [];
ed0.on('dialog', (d) => (dialogs.push(d.type()), d.accept()));
await ed0.goto(BASE + '/?edit');
await ed0.waitForSelector('.map-editor');
check(!(await ed0.locator('#empty').isVisible()), 'The editor hides the blank-map invitation');
await ed0.click('text=Paint a river');
await ed0.fill('.map-editor input[type=text], .map-editor input:not([type])', 'cities');
await ed0.click('text=Add theme');
await ed0.mouse.move(250, 250);
await ed0.mouse.down();
for (let y = 250; y <= 700; y += 12) await ed0.mouse.move(250 + Math.sin(y / 70) * 60, y);
await ed0.mouse.up();
await ed0.waitForSelector('.river.is-painted');
check((await ed0.locator('.river.is-painted').count()) === 1, 'The river shows on the empty map as it is painted');
// Switch to 8-bit mid-edit: the same map, unsaved river included, no warning.
await ed0.click('.topbar [data-look="8bit"]');
await ed0.waitForURL(/\/8bit\/\?edit/);
await ed0.waitForSelector('.map-editor');
await ed0.waitForSelector('.river.is-painted');
const carried = await ed0.locator('.map-editor .form-status').textContent();
check(dialogs.length === 0 && /still here/.test(carried), 'Switching to 8-bit while editing keeps the unsaved river, with no warning', `${carried} ${dialogs.join(',')}`);
check(/Paint a river/.test(await ed0.locator('.me-tool.is-on').textContent()), '…and the tool in hand');
await save(ed0);
await ed0.click('.topbar [data-look="classic"]');
await ed0.waitForURL((u) => !u.pathname.startsWith('/8bit'));
await ed0.waitForSelector('.river.is-painted');
check(/No changes/.test(await ed0.locator('.map-editor .form-status').textContent()), 'Back in classic: the saved river, nothing left unsaved');
await ed0.context().close();
const doc = await getJson('/api/admin/map', { headers: H });
check(doc.themes.length === 1 && doc.rivers.length === 1, 'The theme and its river are saved', `${doc.themes.length} theme, ${doc.rivers.length} river`);
// A new visitor (a browser keeps the map it was given for a minute).
const second = await page();
await second.goto(BASE + '/');
await second.waitForSelector('.river.is-painted');
check(await second.locator('#empty').isVisible(), 'Visitors see the river on the empty map, with the invitation');

// The admin publishes pieces; they settle on the map.
const body = 'A paragraph long enough to count as a piece of writing. '.repeat(12);
const ids = [];
for (const [title, tags] of [['First steps', ['cities', 'walking']], ['Second thoughts', ['cities']], ['Elsewhere', ['notes']]]) {
  const res = await fetch(BASE + '/api/articles', {
    method: 'POST',
    headers: H,
    body: JSON.stringify({ title, lang: 'en', summary: 'A summary.', tags, body, pen_name: 'Editor', connections: ids.length ? [{ id: ids[0], kind: 'builds_on' }] : [], references: [] }),
  });
  ids.push((await res.json()).id);
}
const third = await page();
await third.goto(BASE + '/');
await third.waitForSelector('.plateau');
check((await third.locator('.plateau').count()) === 3 && !(await third.locator('#empty').isVisible()), 'Published pieces appear as plateaus beside the river');

// The admin places a piece by hand, beside the editor's panel.
const ed = await page(true);
await ed.goto(BASE + '/?edit');
await ed.waitForSelector('.map-editor');
await ed.click('#layer-plateau');
await ed.waitForSelector('.plateau');
await ed.waitForTimeout(400);
const panel = await ed.locator('.map-editor').boundingBox();
const boxes = await ed.locator('.plateau .grass').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().right));
check(boxes.every((right) => right < panel.x), 'Opening the editor frames every piece beside its panel');
const box = await ed.locator('.plateau .grass').first().boundingBox();
await ed.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await ed.mouse.down();
await ed.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2 + 60, { steps: 8 });
await ed.mouse.up();
await save(ed);
const placed = await getJson('/api/admin/map', { headers: H });
check(Object.keys(placed.positions).length === 1, 'A piece dragged in the editor is saved where it was put');

check(errors.length === 0, 'No JavaScript errors', errors.join(' | '));
await browser.close();
console.log(`\n${passed}/${passed + failed} checks passed.`);
process.exit(failed ? 1 : 0);
