import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { answerText, chunkMarkdown, MODELS, parseKeyed, tidy, translateArticle, translateGraph, translateTexts } from '../lib/translate.js';
import { validateArticle } from '../lib/validate.js';
import { TR } from '../public/js/i18n-tr.js';
import { KINDS } from '../public/js/connections.js';
import { COLOURS, HATS, PARTS } from '../public/js/outfit.js';
import { ANIMALS } from '../public/js/herd.js';

/** Just enough of D1 for the translations table. */
function memoryDb() {
  const rows = new Map();
  const run = (sql, args) => {
    if (sql.startsWith('SELECT key, text, model FROM translations')) return { results: args.filter((k) => rows.has(k)).map((k) => ({ key: k, text: rows.get(k).text, model: rows.get(k).model })) };
    if (sql.startsWith('INSERT OR REPLACE INTO translations')) {
      rows.set(args[0], { article: args[1], text: args[2], model: args[3] });
      return { meta: { changes: 1 } };
    }
    throw new Error(`unexpected SQL: ${sql}`);
  };
  return {
    rows,
    prepare: (sql) => ({ bind: (...args) => ({ all: async () => run(sql, args), run: async () => run(sql, args) }) }),
    batch: async (statements) => Promise.all(statements.map((s) => s.run())),
  };
}

/**
 * A stand-in for Workers AI: lists come back as JSON objects (in a code fence,
 * as models like to; `drop` leaves keys out), single texts and bodies with words swapped.
 */
function mockAi({ missing = [], drop = [] } = {}) {
  const calls = [];
  return {
    calls,
    async run(model, input) {
      calls.push(model);
      if (missing.includes(model)) throw new Error(`no such model: ${model}`);
      if (model.includes('m2m100')) return { translated_text: `m2m:${input.text}` };
      const [system, user] = input.messages.map((m) => m.content);
      if (system.includes('JSON object')) {
        const sent = JSON.parse(user);
        const answer = Object.fromEntries(Object.entries(sent).filter(([k]) => !drop.some((d) => k.includes(d))).map(([k, v]) => [k, `tr:${v}`]));
        return { response: `Here you go:\n\`\`\`json\n${JSON.stringify(answer)}\n\`\`\`` };
      }
      if (system.startsWith('Translate the user')) return { choices: [{ message: { content: `one:${user}` } }] };
      return { response: user.replace(/Walking/g, 'Yürümek').replace(/the city/g, 'şehir') };
    },
  };
}

test('Markdown is split between paragraphs, never inside a code fence, and nothing is lost', () => {
  const para = (n) => `Paragraph ${n} ${'word '.repeat(60).trim()}.`;
  const fence = '```\nline one\n\nline two after a blank\n```';
  const text = [para(1), para(2), fence, para(3), para(4), para(5)].join('\n\n');
  const chunks = chunkMarkdown(text, 700);
  assert.ok(chunks.length > 1);
  assert.equal(chunks.join('\n\n'), text);
  assert.ok(chunks.some((c) => c.includes(fence)), 'the fence stays in one chunk');
  assert.deepEqual(chunkMarkdown('One.\n\n\n\nTwo.'), ['One.\n\nTwo.']);
});

test('a model’s numbered answer is read by key, even when it is not quite JSON', () => {
  const keys = ['1 title', '2 tag'];
  assert.deepEqual(parseKeyed('Sure! {"1 title": "Başlık", "2 tag": "etiket"} hope that helps', keys), { '1 title': 'Başlık', '2 tag': 'etiket' });
  assert.deepEqual(parseKeyed('{"1 title": "Başlık"}', keys), { '1 title': 'Başlık' }, 'a missing key is just missing');
  assert.deepEqual(parseKeyed('{"1 title": "Bir \\"alıntı\\" var", "2 tag": "etiket",}', keys), { '1 title': 'Bir "alıntı" var', '2 tag': 'etiket' }, 'a trailing comma does not lose the rest');
  assert.deepEqual(parseKeyed('no answer', keys), {});
  assert.equal(answerText({ response: 'a' }), 'a');
  assert.equal(answerText({ choices: [{ message: { content: 'b' } }] }), 'b');
  assert.equal(answerText({}), null);
});

test('answers are tidied: quotes, fences and control characters go; tags are lower case', () => {
  assert.equal(tidy('  “Kentte Yürümek”  ', 'title', 'tr'), 'Kentte Yürümek');
  assert.equal(tidy('#Şehirler', 'tag', 'tr'), 'şehirler');
  assert.equal(tidy('KIŞ', 'tag', 'tr'), 'kış', 'Turkish lower case: I becomes ı');
  assert.equal(tidy('```markdown\n# Başlık\n\nMetin.\n```', 'body', 'tr', '# Title\n\nText.'), '# Başlık\n\nMetin.');
  assert.equal(tidy('a\u202Eb\u0007c', 'note', 'tr'), 'abc');
  assert.equal(tidy('x'.repeat(5000), 'body', 'tr', 'short'), null, 'a runaway answer is no translation');
  assert.equal(tidy('   ', 'title', 'tr'), null);
  assert.equal(tidy('Yavaşlık bir başarısızlık değildir.Bu bir yöntemdir.', 'summary', 'tr'), 'Yavaşlık bir başarısızlık değildir. Bu bir yöntemdir.');
  assert.equal(tidy('Bkz. 10.1038/x ve U.S.A', 'summary', 'tr'), 'Bkz. 10.1038/x ve U.S.A', 'abbreviations and numbers are left alone');
});

test('translations are made once and then come from the cache', async () => {
  const db = memoryDb();
  const ai = mockAi();
  const env = { DB: db, AI: ai };
  const items = [
    { text: 'Walking the city', kind: 'title', from: 'en', owner: 'a1' },
    { text: 'Walking\n\nthe city', kind: 'body', from: 'en', owner: 'a1' },
    { text: 'cities', kind: 'tag', from: 'en' },
    { text: 'Zaten Türkçe', kind: 'title', from: 'tr', owner: 'a2' },
  ];
  const first = await translateTexts(env, items, 'tr');
  assert.deepEqual(first, ['tr:Walking the city', 'Yürümek\n\nşehir', 'tr:cities', 'Zaten Türkçe']);
  assert.equal(db.rows.size, 3, 'three new translations kept');
  assert.ok([...db.rows.values()].every((r) => r.model === MODELS[0]), 'with the model that made them');
  assert.ok([...db.rows.values()].filter((r) => r.article === 'a1').length === 2, 'kept with their piece');
  const callsBefore = ai.calls.length;
  assert.deepEqual(await translateTexts(env, items, 'tr'), first);
  assert.equal(ai.calls.length, callsBefore, 'the second time, no model is asked');
});

test('a missing model falls through to the next one; with no translator, the original stays', async () => {
  const ai = mockAi({ missing: [MODELS[0]] });
  const out = await translateTexts({ DB: memoryDb(), AI: ai }, [{ text: 'Walking', kind: 'title', from: 'en' }], 'tr');
  assert.deepEqual(out, ['tr:Walking']);
  assert.deepEqual(ai.calls.slice(0, 2), [MODELS[0], MODELS[1]]);
  const partial = mockAi({ drop: ['2 tag'] });
  const two = await translateTexts({ DB: memoryDb(), AI: partial }, [{ text: 'Walking', kind: 'title', from: 'en' }, { text: 'ant', kind: 'tag', from: 'en' }], 'tr');
  assert.deepEqual(two, ['tr:Walking', 'one:ant'], 'a text left out of the list is asked for on its own');
  const broken = { run: async (model, input) => (model.includes('m2m100') ? { translated_text: `m2m:${input.text}` } : { response: '' }) };
  assert.deepEqual(await translateTexts({ DB: memoryDb(), AI: broken }, [{ text: 'Walking', kind: 'title', from: 'en' }], 'tr'), ['m2m:Walking'], 'the plain model is the last resort');
  assert.deepEqual(await translateTexts({ DB: memoryDb() }, [{ text: 'Walking', kind: 'title', from: 'en' }], 'tr'), [null]);
});

test('the map in Turkish: titles, summaries and notes translated, tags and themes labelled, originals kept', async () => {
  const graph = () => ({
    articles: [
      { id: 'a1', title: 'Follow the actors', summary: 'On tracing.', tags: ['networks', 'method'], lang: 'en' },
      { id: 'a2', title: 'Yaylada bir gün', summary: '', tags: ['yayla'], lang: 'tr' },
    ],
    flows: [
      { source: 'a2', target: 'a1', kind: 'comment', note: 'A reply' },
      { source: 'a1', target: 'a2', kind: 'comment', note: 'Bir yanıt' },
    ],
    map: { themes: [{ id: 't1', name: 'networks' }] },
  });
  const env = { DB: memoryDb(), TRANSLATOR: 'fake' };
  const tr = await translateGraph(env, graph(), 'tr');
  const [a1, a2] = tr.articles;
  assert.equal(a1.title, 'TR·Follow the actors');
  assert.equal(a1.original_title, 'Follow the actors');
  assert.equal(a1.summary, 'TR·On tracing.');
  assert.deepEqual(a1.tags, ['networks', 'method'], 'tag names are kept: the map groups by them');
  assert.equal(a2.title, 'Yaylada bir gün', 'Turkish pieces stay as they are');
  assert.equal(a2.original_title, undefined);
  assert.deepEqual(tr.labels.tags, { networks: 'tr·networks', method: 'tr·method' });
  assert.deepEqual(tr.labels.themes, { networks: 'TR·networks' });
  assert.equal(tr.flows[0].note, 'TR·A reply');
  assert.equal(tr.flows[1].note, 'Bir yanıt', 'a note on a Turkish piece is Turkish');
  assert.deepEqual(tr.translation, { available: true, pending: 0, models: { fake: 6 } }, 'title, summary, two tags, a note and a theme');

  const en = await translateGraph(env, graph(), 'en');
  assert.equal(en.articles[1].title, 'EN·Yaylada bir gün');
  assert.equal(en.articles[0].title, 'Follow the actors');
  assert.deepEqual(en.labels.themes, {}, 'theme names are written in English');

  const none = await translateGraph({ DB: memoryDb() }, graph(), 'tr');
  assert.equal(none.articles[0].title, 'Follow the actors');
  assert.deepEqual(none.translation, { available: false, pending: 0, models: {} });
});

test('a slow translation finishes in the background and the map says so', async () => {
  const slow = { run: () => new Promise((resolve) => setTimeout(() => resolve({ response: '{"1 title": "x"}' }), 200)) };
  const later = [];
  const g = { articles: [{ id: 'a1', title: 'Slow', summary: '', tags: [], lang: 'en' }], flows: [] };
  const out = await translateGraph({ DB: memoryDb(), AI: slow }, g, 'tr', { waitMs: 20, waitUntil: (p) => later.push(p) });
  assert.equal(out.articles[0].title, 'Slow');
  assert.equal(out.translation.pending, 1);
  assert.equal(later.length, 1);
  await later[0];
});

test('a whole piece in Turkish keeps its original alongside', async () => {
  const article = {
    id: 'a1',
    title: 'Walking the city',
    summary: 'A walk.',
    body: '# Walking\n\nThrough the city [1].',
    tags: ['cities'],
    lang: 'en',
    connections: [{ id: 'a2', kind: 'comment', note: 'Replies to it' }],
    references: [{ n: 1, title: 'Bush (1945)', note: 'The memex', url: 'https://example.org' }],
  };
  const out = await translateArticle({ DB: memoryDb(), TRANSLATOR: 'fake' }, article, 'tr');
  assert.equal(out.translated, true);
  assert.equal(out.title, 'TR·Walking the city');
  assert.equal(out.body, 'TR·# Walking\n\nThrough the city [1].', 'a short body goes in one piece');
  assert.deepEqual(out.tag_labels, { cities: 'tr·cities' });
  assert.equal(out.connections[0].note, 'TR·Replies to it');
  assert.equal(out.references[0].note, 'TR·The memex');
  assert.equal(out.references[0].title, 'Bush (1945)', 'the titles of cited works stay as published');
  assert.equal(out.original.body, article.body);
  assert.equal(out.original.title, article.title);
  assert.equal(out.translation.model, 'fake');

  const same = await translateArticle({ DB: memoryDb(), TRANSLATOR: 'fake' }, article, 'en');
  assert.equal(same.translated, false);
  assert.equal(same.body, article.body);
});

test('a piece’s language is English unless it says Turkish', () => {
  const base = { title: 'T', body: 'B' };
  assert.equal(validateArticle(base).value.lang, 'en');
  assert.equal(validateArticle({ ...base, lang: 'tr' }).value.lang, 'tr');
  assert.equal(validateArticle({ ...base, lang: 'de' }).value.lang, 'en');
});

test('production repeats the local bindings and variables, and only it has Workers AI', () => {
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  // Each [section] (or [[table]]) with its settings, comments and blank lines dropped.
  const sections = {};
  let current = '';
  for (const raw of toml.split('\n')) {
    const line = raw.replace(/\s+#.*$|^#.*$/, '').trim();
    if (!line) continue;
    const header = line.match(/^\[\[?([^\]]+)\]\]?$/);
    if (header) current = header[1];
    else (sections[current] ||= []).push(line);
  }
  const sorted = (name) => [...(sections[name] || [])].sort();
  assert.ok(sorted('vars').some((l) => l.startsWith('SITE_NAME')));
  assert.deepEqual(sorted('env.production.vars'), sorted('vars'));
  assert.deepEqual(sorted('env.production.d1_databases'), sorted('d1_databases'));
  assert.equal(sections.ai, undefined, 'local development has no AI binding');
  assert.deepEqual(sections['env.production.ai'], ['binding = "AI"']);
});

// --- the interface in Turkish ----------------------------------------------------------

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const jsFiles = (dir) =>
  readdirSync(new URL(`../${dir}`, import.meta.url))
    .filter((f) => f.endsWith('.js') && !['admin.js', 'editor.js', 'i18n.js', 'i18n-tr.js'].includes(f))
    .map((f) => `${dir}/${f}`);
const unescape = (s) => s.replace(/\\'/g, "'").replace(/\\\\/g, '\\');

function interfaceStrings() {
  const keys = new Set();
  for (const file of [...jsFiles('public/js'), ...jsFiles('public/8bit/js')]) {
    const src = read(file);
    for (const m of src.matchAll(/\b(?:t|tn|T)\(\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(unescape(m[1]));
    for (const m of src.matchAll(/\btp\([^,]+,\s*'((?:[^'\\]|\\.)*)',\s*'((?:[^'\\]|\\.)*)'/g)) keys.add(unescape(m[1])).add(unescape(m[2]));
    for (const m of src.matchAll(/\[\s*'(\{n\} [^']*)',\s*'(\{n\} [^']*)'\s*\]/g)) keys.add(m[1]).add(m[2]);
  }
  for (const k of Object.values(KINDS)) for (const v of Object.values(k)) if (typeof v === 'string' && /[a-z]{3}/.test(v)) keys.add(v);
  for (const list of [HATS, COLOURS, PARTS]) for (const x of list) keys.add(x.label);
  for (const a of ANIMALS) keys.add(a);
  return keys;
}

/** The words of the static pages (text, titles, labels, placeholders), outside data-no-i18n blocks. */
function pageStrings(file) {
  const html = read(file)
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<div class="i18n-block"[^>]*data-no-i18n[\s\S]*?<\/main>/, '</main>');
  const out = new Set();
  const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ');
  for (const m of html.matchAll(/\b(?:title|aria-label|placeholder)="([^"]+)"/g)) out.add(decode(m[1]));
  for (const m of html.matchAll(/<meta name="description" content="([^"]+)"/g)) out.add(decode(m[1]));
  for (const m of html.matchAll(/>([^<>]+)</g)) {
    const text = decode(m[1]).trim();
    if (/[A-Za-z]{2}/.test(text) && !['EN', 'TR', '8-bit', 'Aa'].includes(text)) out.add(text);
  }
  return out;
}

test('every word the interface says has a Turkish translation, with the same placeholders', () => {
  const keys = [...interfaceStrings(), ...['public/index.html', 'public/8bit/index.html', 'public/about.html', 'public/8bit/about.html'].flatMap((f) => [...pageStrings(f)])];
  const missing = [...new Set(keys)].filter((k) => !(k in TR) && k !== 'Admin' && k !== 'Site');
  assert.deepEqual(missing, []);
  const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const [en, tr] of Object.entries(TR)) {
    assert.ok(tr && tr !== en || /^(Site|Admin)$/.test(en), `“${en}” has a Turkish text`);
    for (const hole of holes(tr)) assert.ok(holes(en).includes(hole), `“${tr}” uses only {placeholders} of “${en}”`);
    if (!['Translating into {language}…', 'This piece’s {animal} is already in your herd'].includes(en)) {
      assert.deepEqual(holes(tr), holes(en), `“${en}” keeps its placeholders in Turkish`);
    }
  }
});

test('both looks say the new name, carry the language switch and load the language first', () => {
  for (const file of ['public/index.html', 'public/8bit/index.html', 'public/about.html', 'public/8bit/about.html']) {
    const html = read(file);
    assert.doesNotMatch(html, /Thought Flows/, `${file}: the old name is gone`);
    assert.match(html, /Pondering on Plateaus/);
    assert.match(html, /data-lang-switch="other"/, `${file}: has the language switch`);
    assert.ok(html.indexOf('/js/lang.js') < html.indexOf('/js/look.js'), `${file}: lang.js runs first`);
  }
  for (const file of ['public/about.html', 'public/8bit/about.html']) {
    const html = read(file);
    assert.match(html, /class="i18n-block" lang="tr"/, `${file}: has the Turkish About`);
    assert.match(html, /Workers AI/, `${file}: says pieces are machine-translated`);
  }
  assert.equal(TR['Pondering on Plateaus'], 'Yaylalarda Düşünceler');
});
