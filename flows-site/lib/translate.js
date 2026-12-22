// Machine translation of pieces between the site's languages (English and
// Turkish), so a reader can read everything in the language they chose.
//
// The translating is done by Cloudflare Workers AI through the `AI` binding,
// on the same host as the site: only the published text of pieces (titles,
// summaries, bodies, tags, notes) and the admin's theme names are sent, never
// anything about readers. Each translation is kept in the `translations` table,
// keyed by a hash of the source text, so a piece is translated once per
// language and again only when it is edited.
//
// Without the binding (local development, preview deployments) nothing is
// translated and readers see the original. The tests set TRANSLATOR=fake,
// which "translates" by marking the text, e.g. "TR·Follow the actors".

import { sha256 } from './crypto.js';

export const LANGS = ['en', 'tr'];
export const LANG_NAMES = { en: 'English', tr: 'Turkish' };
export const isLang = (x) => LANGS.includes(x);
export const pickLang = (x, fallback = 'en') => (isLang(x) ? x : fallback);

/**
 * Chat models tried in turn (TRANSLATE_MODEL first, when set): Google's Gemma 3
 * was trained on Turkish among 140 languages; Meta's Llama is the fallback.
 */
export const MODELS = ['@cf/google/gemma-3-12b-it', '@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/meta/llama-3.1-8b-instruct-fast'];
/** Last resort: Meta's dedicated translation model, one plain string at a time. */
const PLAIN_MODEL = '@cf/meta/m2m100-1.2b';

const CONTROL_RE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;
const MAX = { title: 240, summary: 480, tag: 48, note: 320, theme: 80 };
const CHUNK_CHARS = 3200; // Markdown is translated in pieces of about this size
const BATCH_CHARS = 5000; // short texts go to the model in lists of about this size
const BATCH_ITEMS = 40;

/** The translator this deployment has, or null. */
export function engineFor(env) {
  if (env.TRANSLATOR === 'fake') return { name: 'fake', fake: true };
  if (env.AI && typeof env.AI.run === 'function') {
    const first = env.TRANSLATE_MODEL ? [env.TRANSLATE_MODEL] : [];
    return { name: 'ai', ai: env.AI, models: [...new Set([...first, ...MODELS])] };
  }
  return null;
}

export const canTranslate = (env) => Boolean(engineFor(env));

const keyFor = async (engine, from, to, kind, text) => (await sha256hex(`${engine.name}|${from}|${to}|${kind}|${text}`)).slice(0, 40);

async function sha256hex(text) {
  const bytes = await sha256(text);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Cleans a model's answer: no control characters, no wrapping quotes or code fences, a sane length. */
export function tidy(text, kind, to, source = '') {
  if (typeof text !== 'string') return null;
  let s = text.normalize('NFC').replace(/\r\n?/g, '\n').replace(CONTROL_RE, '');
  if (kind === 'body') {
    s = s.replace(/^\s*```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/i, '$1');
    s = s.trim();
    // A runaway answer is no translation.
    if (!s || s.length > source.length * 3 + 400) return null;
    return s;
  }
  s = s.replace(/\s+/g, ' ').trim().replace(/^["“”«»'‘’]+|["“”«»'‘’]+$/g, '').trim();
  if (kind === 'tag') s = s.toLocaleLowerCase(to).replace(/^#+/, '').trim();
  if (!s) return null;
  const max = MAX[kind] || 320;
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/**
 * Splits Markdown into chunks of whole paragraphs (never inside a ``` fence),
 * each about CHUNK_CHARS long, so long pieces go to the model in parts.
 */
export function chunkMarkdown(text, size = CHUNK_CHARS) {
  const blocks = [];
  let current = [];
  let fenced = false;
  for (const line of String(text).split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (!fenced && !line.trim() && current.length) {
      blocks.push(current.join('\n'));
      current = [];
    } else if (line.trim() || current.length) current.push(line);
  }
  if (current.length) blocks.push(current.join('\n'));
  const chunks = [];
  let chunk = '';
  for (const block of blocks) {
    if (chunk && chunk.length + block.length + 2 > size) {
      chunks.push(chunk);
      chunk = block;
    } else chunk = chunk ? `${chunk}\n\n${block}` : block;
  }
  if (chunk) chunks.push(chunk);
  return chunks;
}

/**
 * Translates `items` ([{ text, kind, from, owner }]) into `to`. Returns the
 * translations in the same order: a string, or null where there is none
 * (no translator, a failure, or nothing to translate). Kinds: 'title',
 * 'summary', 'tag', 'note', 'theme' (short, plain text) and 'body' (Markdown,
 * split into chunks). `owner` is the piece a text belongs to: its translations
 * are deleted with it. Text already in `to` comes back unchanged.
 */
export async function translateTexts(env, items, to) {
  const engine = engineFor(env);
  const out = items.map((it) => (it.from === to ? it.text : null));
  if (!engine || !isLang(to)) return out;

  // Every unit of work: a short text, or one chunk of a body.
  const units = [];
  const bodies = new Map(); // item index -> [unit indexes]
  items.forEach((it, i) => {
    if (it.from === to || !it.text || !isLang(it.from)) return;
    if (it.kind === 'body') {
      const parts = chunkMarkdown(it.text);
      bodies.set(i, parts.map((text) => units.push({ text, kind: 'body', from: it.from, owner: it.owner }) - 1));
    } else units.push({ text: it.text, kind: it.kind, from: it.from, owner: it.owner, item: i });
  });
  if (!units.length) return out;

  await Promise.all(units.map(async (u) => (u.key = await keyFor(engine, u.from, to, u.kind, u.text))));
  const cached = await lookup(env.DB, [...new Set(units.map((u) => u.key))]);
  const missing = units.filter((u) => !cached.has(u.key));
  if (missing.length) {
    const made = await translateUnits(engine, missing, to);
    const rows = [];
    missing.forEach((u, i) => {
      if (made[i] == null) return;
      cached.set(u.key, made[i]);
      rows.push(u);
    });
    await store(env.DB, rows, cached);
  }

  for (const u of units) if (u.item !== undefined) out[u.item] = cached.get(u.key) ?? null;
  for (const [i, parts] of bodies) {
    const done = parts.map((p) => cached.get(units[p].key));
    // A body is translated whole or not at all: half a translation would read badly.
    out[i] = done.every((x) => typeof x === 'string') ? done.join('\n\n') : null;
  }
  return out;
}

async function lookup(db, keys) {
  const found = new Map();
  for (let i = 0; i < keys.length; i += 90) {
    const part = keys.slice(i, i + 90);
    const { results } = await db.prepare(`SELECT key, text FROM translations WHERE key IN (${part.map(() => '?').join(', ')})`).bind(...part).all();
    for (const r of results) found.set(r.key, r.text);
  }
  return found;
}

async function store(db, units, made) {
  if (!units.length) return;
  const sql = 'INSERT OR REPLACE INTO translations (key, article_id, text) VALUES (?, ?, ?)';
  for (let i = 0; i < units.length; i += 50) {
    await db.batch(units.slice(i, i + 50).map((u) => db.prepare(sql).bind(u.key, u.owner || null, made.get(u.key))));
  }
}

// --- the translators -------------------------------------------------------------------

async function translateUnits(engine, units, to) {
  if (engine.fake) return units.map((u) => tidy(fakeTranslate(u.text, u.kind, to), u.kind, to, u.text));
  const results = new Array(units.length).fill(null);
  const jobs = [];
  // Bodies chunk by chunk; short texts in lists, grouped by source language.
  units.forEach((u, i) => u.kind === 'body' && jobs.push(async () => (results[i] = tidy(await translateMarkdown(engine, u.text, u.from, to), 'body', to, u.text))));
  for (const from of LANGS) {
    const short = units.map((u, i) => [u, i]).filter(([u]) => u.kind !== 'body' && u.from === from);
    let batch = [];
    let size = 0;
    const flush = () => {
      if (!batch.length) return;
      const group = batch;
      jobs.push(async () => {
        const made = await translateList(engine, group.map(([u]) => u.text), from, to);
        group.forEach(([u, i], k) => (results[i] = tidy(made[k], u.kind, to)));
      });
      batch = [];
      size = 0;
    };
    for (const pair of short) {
      if (batch.length >= BATCH_ITEMS || size + pair[0].text.length > BATCH_CHARS) flush();
      batch.push(pair);
      size += pair[0].text.length;
    }
    flush();
  }
  await runLimited(jobs, 4);
  return results;
}

async function runLimited(jobs, limit) {
  const queue = [...jobs];
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      while (queue.length) {
        try {
          await queue.shift()();
        } catch (err) {
          console.error('translation failed:', err?.message || err);
        }
      }
    }),
  );
}

export function fakeTranslate(text, kind, to) {
  const mark = to.toUpperCase();
  return kind === 'tag' ? `${to}·${text}` : `${mark}·${text}`;
}

const BODY_PROMPT = (from, to) =>
  `You are a careful literary translator. Translate the user's text from ${LANG_NAMES[from]} into ${LANG_NAMES[to]}. ` +
  'The text is Markdown from an essay. Keep every Markdown mark exactly (headings, *emphasis*, **bold**, > quotes, - lists, [links](https://…), line breaks) ' +
  'and every citation marker such as [1] or [2, 3] where it belongs. Never translate URLs or code. Keep the author’s tone and paragraphing. ' +
  'Reply with the translation only: no notes, no preamble, no quotation marks around it.';

const LIST_PROMPT = (from, to) =>
  `You translate short texts for a writing site from ${LANG_NAMES[from]} into ${LANG_NAMES[to]}. ` +
  'The user sends a JSON array of strings: titles of essays, keyword tags, one-line summaries and short notes. ' +
  'Translate each one naturally; keep tags short and in lower case. ' +
  'Reply with only a JSON array of the translated strings: the same number of strings, in the same order, nothing else.';

/** Runs a chat model, trying the next one when a model is missing or fails. */
async function chat(engine, system, user, maxTokens) {
  let lastError = null;
  for (const model of engine.models) {
    try {
      const res = await engine.ai.run(model, {
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        max_tokens: maxTokens,
        temperature: 0.2,
      });
      const text = typeof res?.response === 'string' ? res.response : res?.response != null ? JSON.stringify(res.response) : null;
      if (text && text.trim()) return text;
      lastError = new Error(`empty answer from ${model}`);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('no model answered');
}

async function plain(engine, text, from, to) {
  const res = await engine.ai.run(PLAIN_MODEL, { text, source_lang: LANG_NAMES[from].toLowerCase(), target_lang: LANG_NAMES[to].toLowerCase() });
  return typeof res?.translated_text === 'string' ? res.translated_text : null;
}

async function translateMarkdown(engine, text, from, to) {
  const tokens = Math.min(8000, Math.ceil(text.length / 2) + 400);
  try {
    return await chat(engine, BODY_PROMPT(from, to), text, tokens);
  } catch {
    // Paragraph by paragraph with the plain model: rougher, but something.
    const parts = await Promise.all(text.split(/\n{2,}/).map((p) => plain(engine, p, from, to).catch(() => null)));
    return parts.every((p) => typeof p === 'string') ? parts.join('\n\n') : null;
  }
}

/** A list of short texts in one go; any the model drops are done one by one. */
async function translateList(engine, texts, from, to) {
  let made = [];
  try {
    const answer = await chat(engine, LIST_PROMPT(from, to), JSON.stringify(texts), Math.min(4000, Math.ceil(JSON.stringify(texts).length / 1.5) + 200));
    made = parseList(answer, texts.length) || [];
  } catch {
    made = [];
  }
  if (made.length === texts.length) return made;
  return Promise.all(texts.map((t) => plain(engine, t, from, to).catch(() => null)));
}

/** The JSON array in a model's answer, if it has the expected length. */
export function parseList(answer, length) {
  const start = answer.indexOf('[');
  const end = answer.lastIndexOf(']');
  if (start < 0 || end <= start) return null;
  try {
    const list = JSON.parse(answer.slice(start, end + 1));
    if (!Array.isArray(list) || list.length !== length) return null;
    return list.map((x) => (typeof x === 'string' ? x : null));
  } catch {
    return null;
  }
}

// --- whole pieces and the map ----------------------------------------------------------

/**
 * The graph in another language: titles, summaries, tags, connection notes
 * and theme names translated where they are in another language. Titles and
 * summaries are replaced (the originals stay as original_title and
 * original_summary); tags and themes keep their names, which the map's logic
 * uses, and get display labels in `labels`. Waits at most `waitMs` for new
 * translations; any still being made are finished in the background
 * (`waitUntil`) and counted in `translation.pending`.
 */
export async function translateGraph(env, graph, to, { waitUntil = null, waitMs = 9000 } = {}) {
  if (!isLang(to)) return graph;
  const engine = engineFor(env);
  const byId = new Map(graph.articles.map((a) => [a.id, a]));
  const items = [];
  const tagKeys = new Map();
  for (const a of graph.articles) {
    const from = pickLang(a.lang);
    if (from === to) continue;
    items.push({ text: a.title, kind: 'title', from, owner: a.id, set: (x) => ((a.original_title = a.title), (a.title = x)) });
    if (a.summary) items.push({ text: a.summary, kind: 'summary', from, owner: a.id, set: (x) => ((a.original_summary = a.summary), (a.summary = x)) });
    for (const tag of a.tags || []) {
      const k = `${from}|${tag}`;
      if (tagKeys.has(k)) continue;
      tagKeys.set(k, true);
      items.push({ text: tag, kind: 'tag', from, tag: true });
    }
  }
  for (const f of graph.flows) {
    const owner = byId.get(f.target);
    if (!f.note || !owner || pickLang(owner.lang) === to) continue;
    items.push({ text: f.note, kind: 'note', from: pickLang(owner.lang), owner: owner.id, set: (x) => ((f.original_note = f.note), (f.note = x)) });
  }
  const themes = graph.map?.themes || [];
  if (to !== 'en') for (const th of themes) items.push({ text: th.name, kind: 'theme', from: 'en', theme: th.name });

  const labels = { tags: {}, themes: {} };
  const apply = (results) =>
    items.forEach((it, i) => {
      const x = results[i];
      if (x == null) return;
      if (it.set) it.set(x);
      else if (it.tag) labels.tags[it.text] = labels.tags[it.text] || x;
      else if (it.theme) labels.themes[it.theme] = x;
    });

  let pending = 0;
  if (engine && items.length) {
    const work = translateTexts(env, items, to);
    let timer;
    const timeout = new Promise((resolve) => (timer = setTimeout(() => resolve(null), waitMs)));
    const results = await Promise.race([work.catch(() => items.map(() => null)), timeout]);
    clearTimeout(timer);
    if (results) apply(results);
    else {
      waitUntil?.(work.catch(() => {}));
      pending = items.length;
    }
  }
  return { ...graph, lang: to, labels, translation: { available: Boolean(engine), pending } };
}

/**
 * A full piece in another language: title, summary, body, tag labels and
 * notes. The originals stay under `original`. `translated` says whether the
 * body (or, without a body, the title) came out.
 */
export async function translateArticle(env, article, to) {
  const from = pickLang(article.lang);
  if (!isLang(to) || from === to) return { ...article, translated: false, translation: { available: canTranslate(env) } };
  const items = [
    { text: article.title, kind: 'title', from, owner: article.id },
    { text: article.summary || '', kind: 'summary', from, owner: article.id },
    { text: article.body || '', kind: 'body', from, owner: article.id },
    ...(article.tags || []).map((tag) => ({ text: tag, kind: 'tag', from })),
    ...(article.connections || []).map((c) => ({ text: c.note || '', kind: 'note', from, owner: article.id })),
    ...(article.references || []).map((r) => ({ text: r.note || '', kind: 'note', from, owner: article.id })),
  ];
  const results = await translateTexts(env, items, to);
  const [title, summary, body] = results;
  const nTags = (article.tags || []).length;
  const nConn = (article.connections || []).length;
  const tagLabels = results.slice(3, 3 + nTags);
  const connNotes = results.slice(3 + nTags, 3 + nTags + nConn);
  const refNotes = results.slice(3 + nTags + nConn);
  const translated = article.body ? body != null : title != null;
  if (!translated) return { ...article, translated: false, translation: { available: canTranslate(env) } };
  return {
    ...article,
    title: title ?? article.title,
    summary: article.summary ? summary ?? article.summary : article.summary,
    body: article.body ? body : article.body,
    tag_labels: Object.fromEntries((article.tags || []).map((tag, i) => [tag, tagLabels[i] ?? tag])),
    connections: (article.connections || []).map((c, i) => (c.note && connNotes[i] ? { ...c, note: connNotes[i] } : c)),
    references: (article.references || []).map((r, i) => (r.note && refNotes[i] ? { ...r, note: refNotes[i] } : r)),
    original: { title: article.title, summary: article.summary, body: article.body, references: article.references },
    translated: true,
    translation: { available: true },
  };
}
