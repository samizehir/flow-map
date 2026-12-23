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
 * Chat models tried in turn (TRANSLATE_MODEL first, when set): Meta's Llama 3.3
 * (70 billion parameters) writes the most natural Turkish of those on Workers
 * AI; Google's Gemma 3 and a small Llama are the fallbacks.
 */
export const MODELS = ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/google/gemma-3-12b-it', '@cf/meta/llama-3.1-8b-instruct-fast'];
/** Part of every cache key: raised when the prompts change, so texts are translated afresh. */
const PROMPT_VERSION = 2;
/** Last resort: Meta's dedicated translation model, one plain string at a time. */
const PLAIN_MODEL = '@cf/meta/m2m100-1.2b';

const CONTROL_RE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;
const MAX = { title: 240, summary: 480, tag: 48, note: 320, theme: 80 };
const CHUNK_CHARS = 3200; // Markdown is translated in pieces of about this size
const BATCH_CHARS = 2400; // short texts go to the model in lists of about this size
const BATCH_ITEMS = 12;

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

const keyFor = async (engine, from, to, kind, text) => (await sha256hex(`${engine.name}|v${PROMPT_VERSION}|${from}|${to}|${kind}|${text}`)).slice(0, 40);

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
  // "değildir.Bu" -> "değildir. Bu": a space a model dropped after a sentence.
  if (kind === 'summary' || kind === 'note') s = s.replace(/([a-zçğıöşü][.!?…])(?=[A-ZÇĞİÖŞÜ])/gu, '$1 ');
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
  return (await translateDetailed(env, items, to)).map((r) => r?.text ?? null);
}

/** Like translateTexts, with the model that made each one: [{ text, model }] or null. */
export async function translateDetailed(env, items, to) {
  const engine = engineFor(env);
  const out = items.map((it) => (it.from === to ? { text: it.text, model: null } : null));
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
      if (made[i]?.text == null) return;
      cached.set(u.key, made[i]);
      rows.push(u);
    });
    await store(env.DB, rows, cached);
  }

  for (const u of units) if (u.item !== undefined) out[u.item] = cached.get(u.key) ?? null;
  for (const [i, parts] of bodies) {
    const done = parts.map((p) => cached.get(units[p].key));
    // A body is translated whole or not at all: half a translation would read badly.
    out[i] = done.every((x) => typeof x?.text === 'string') ? { text: done.map((x) => x.text).join('\n\n'), model: done[0].model } : null;
  }
  return out;
}

async function lookup(db, keys) {
  const found = new Map();
  for (let i = 0; i < keys.length; i += 90) {
    const part = keys.slice(i, i + 90);
    const { results } = await db.prepare(`SELECT key, text, model FROM translations WHERE key IN (${part.map(() => '?').join(', ')})`).bind(...part).all();
    for (const r of results) found.set(r.key, { text: r.text, model: r.model });
  }
  return found;
}

async function store(db, units, made) {
  if (!units.length) return;
  const sql = 'INSERT OR REPLACE INTO translations (key, article_id, text, model) VALUES (?, ?, ?, ?)';
  for (let i = 0; i < units.length; i += 50) {
    await db.batch(units.slice(i, i + 50).map((u) => db.prepare(sql).bind(u.key, u.owner || null, made.get(u.key).text, made.get(u.key).model || null)));
  }
}

// --- the translators -------------------------------------------------------------------

/** Translates units; returns [{ text, model }] (text null where nothing came out). */
async function translateUnits(engine, units, to) {
  if (engine.fake) return units.map((u) => ({ text: tidy(fakeTranslate(u.text, u.kind, to), u.kind, to, u.text), model: 'fake' }));
  const results = units.map(() => ({ text: null, model: null }));
  const jobs = [];
  // Bodies chunk by chunk; short texts in small numbered lists, grouped by source language.
  units.forEach((u, i) =>
    u.kind === 'body' &&
    jobs.push(async () => {
      const made = await translateMarkdown(engine, u.text, u.from, to);
      results[i] = { text: tidy(made.text, 'body', to, u.text), model: made.model };
    }),
  );
  for (const from of LANGS) {
    const short = units.map((u, i) => [u, i]).filter(([u]) => u.kind !== 'body' && u.from === from);
    let batch = [];
    let size = 0;
    const flush = () => {
      if (!batch.length) return;
      const group = batch;
      jobs.push(async () => {
        const made = await translateList(engine, group.map(([u]) => u), from, to);
        group.forEach(([u, i], k) => (results[i] = { text: tidy(made[k].text, u.kind, to), model: made[k].model }));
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

const ONLY = (to) =>
  `Write only ${LANG_NAMES[to]}: never leave words in English or any other language, except names, ` +
  'abbreviations and acronyms (such as ANT or DOI) and titles of works, which stay as they are. ';

const BODY_PROMPT = (from, to) =>
  `You are a careful literary translator. Translate the user's text from ${LANG_NAMES[from]} into ${LANG_NAMES[to]}, ` +
  `as a skilled ${LANG_NAMES[to]} essayist would write it: natural and idiomatic, not word for word. ` +
  ONLY(to) +
  'The text is Markdown from an essay. Keep every Markdown mark exactly (headings, *emphasis*, **bold**, > quotes, - lists, [links](https://…), line breaks) ' +
  'and every citation marker such as [1] or [2, 3] where it belongs. Never translate URLs or code. Keep the author’s tone and paragraphing. ' +
  'Reply with the translation only: no notes, no preamble, no quotation marks around it.';

const KIND_NAMES = { title: 'title', summary: 'summary', tag: 'tag', note: 'note', theme: 'theme' };

const LIST_PROMPT = (from, to) =>
  `You translate short texts for a writing site from ${LANG_NAMES[from]} into ${LANG_NAMES[to]}. ` +
  'The user sends a JSON object. Each key is a number and the kind of text: a "title" of an essay, a keyword "tag", ' +
  'a one-line "summary", a short "note" on how two essays connect, or a "theme" (a topic name). ' +
  `Translate each value into natural ${LANG_NAMES[to]}: a title as a ${LANG_NAMES[to]} title would read, not word for word; ` +
  'a tag or theme as one or two words in lower case, in their basic form (no case endings). ' +
  ONLY(to) +
  'Reply with only a JSON object with exactly the same keys and the translations as values, nothing else.';

const ONE_PROMPT = (kind, from, to) =>
  `Translate the user's ${KIND_NAMES[kind] || 'text'} (from a writing site) from ${LANG_NAMES[from]} into natural ${LANG_NAMES[to]}` +
  (kind === 'tag' || kind === 'theme' ? ', as one or two words in lower case, in their basic form. ' : '. ') +
  ONLY(to) +
  'Reply with the translation only.';

/** The text of a Workers AI answer, whichever shape the model gives it in. */
export function answerText(res) {
  if (typeof res === 'string') return res;
  if (typeof res?.response === 'string') return res.response;
  if (res?.response != null && typeof res.response === 'object') return JSON.stringify(res.response);
  const choice = res?.choices?.[0];
  if (typeof choice?.message?.content === 'string') return choice.message.content;
  if (typeof choice?.text === 'string') return choice.text;
  if (typeof res?.result?.response === 'string') return res.result.response;
  return null;
}

/** Runs a chat model, trying the next one when a model is missing or fails. Returns { text, model }. */
async function chat(engine, system, user, maxTokens, accept = () => true) {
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
      const text = answerText(res);
      if (text && text.trim() && accept(text)) return { text, model };
      lastError = new Error(`no usable answer from ${model}`);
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
  const tokens = Math.min(8000, Math.ceil(text.length * 0.8) + 400);
  try {
    return await chat(engine, BODY_PROMPT(from, to), text, tokens);
  } catch {
    // Paragraph by paragraph with the plain model: rougher, but something.
    const parts = await Promise.all(text.split(/\n{2,}/).map((p) => plain(engine, p, from, to).catch(() => null)));
    return { text: parts.every((p) => typeof p === 'string') ? parts.join('\n\n') : null, model: PLAIN_MODEL };
  }
}

/**
 * A short list in one go, as a JSON object keyed "1 title", "2 tag"…; any the
 * model leaves out are asked for one by one, and only then given to the plain
 * translation model. Returns [{ text, model }] in order.
 */
async function translateList(engine, units, from, to) {
  const keys = units.map((u, i) => `${i + 1} ${KIND_NAMES[u.kind] || 'text'}`);
  const request = JSON.stringify(Object.fromEntries(keys.map((k, i) => [k, units[i].text])));
  const out = units.map(() => ({ text: null, model: null }));
  try {
    const answer = await chat(engine, LIST_PROMPT(from, to), request, Math.min(4096, Math.ceil(request.length * 1.2) + 300), (text) => Object.keys(parseKeyed(text, keys)).length > 0);
    const found = parseKeyed(answer.text, keys);
    keys.forEach((k, i) => found[k] && (out[i] = { text: found[k], model: answer.model }));
  } catch {
    /* every one below, one by one */
  }
  await Promise.all(
    units.map(async (u, i) => {
      if (out[i].text) return;
      try {
        out[i] = await chat(engine, ONE_PROMPT(u.kind, from, to), u.text, Math.min(1024, Math.ceil(u.text.length * 1.5) + 60));
      } catch {
        const text = await plain(engine, u.text, from, to).catch(() => null);
        out[i] = { text, model: text ? PLAIN_MODEL : null };
      }
    }),
  );
  return out;
}

/** The answers in a model's JSON object, by key; lenient about fences, chatter and stray quotes. */
export function parseKeyed(answer, keys) {
  const found = {};
  const start = answer.indexOf('{');
  const end = answer.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const obj = JSON.parse(answer.slice(start, end + 1));
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) for (const k of keys) if (typeof obj[k] === 'string' && obj[k].trim()) found[k] = obj[k];
      return found;
    } catch {
      /* line by line below */
    }
  }
  for (const k of keys) {
    const m = answer.match(new RegExp(`"${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)"`));
    if (m) {
      try {
        found[k] = JSON.parse(`"${m[1]}"`);
      } catch {
        found[k] = m[1];
      }
    }
  }
  return found;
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
  const models = {};
  const apply = (results) =>
    items.forEach((it, i) => {
      const x = results[i]?.text;
      if (x == null) return;
      if (results[i].model) models[results[i].model] = (models[results[i].model] || 0) + 1;
      if (it.set) it.set(x);
      else if (it.tag) labels.tags[it.text] = labels.tags[it.text] || x;
      else if (it.theme) labels.themes[it.theme] = x;
    });

  let pending = 0;
  if (engine && items.length) {
    const work = translateDetailed(env, items, to);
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
  return { ...graph, lang: to, labels, translation: { available: Boolean(engine), pending, models } };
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
  const detailed = await translateDetailed(env, items, to);
  const results = detailed.map((r) => r?.text ?? null);
  const [title, summary, body] = results;
  const model = (article.body ? detailed[2] : detailed[0])?.model ?? null;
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
    translation: { available: true, model },
  };
}
