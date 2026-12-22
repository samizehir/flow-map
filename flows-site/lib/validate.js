// Server-side validation for every user-supplied field. The browser validates
// too, but only this copy is trusted.

import { ID_RE } from './http.js';
import { normaliseSourceUrl } from '../public/js/sources.js';
import { CONNECTION_KINDS } from '../public/js/connections.js';
import { LANGS } from './translate.js';

export const LIMITS = {
  title: 160,
  penName: 40,
  summary: 300,
  bodyBytes: 100 * 1024,
  url: 500,
  tags: 8,
  tagLength: 32,
  flows: 20,
  note: 200,
  refs: 30,
  refTitle: 200,
};

// C0/C1 control characters except tab and newline, plus bidi overrides that
// can be used to disguise text.
const CONTROL_RE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F‪-‮⁦-⁩]/g;
const TAG_RE = /^[\p{L}\p{N}][\p{L}\p{N} -]*$/u;

/** Coerces to a trimmed, NFC-normalised string without control characters. */
export function cleanText(value, { multiline = false } = {}) {
  if (value === undefined || value === null) return '';
  let s = String(value).normalize('NFC').replace(/\r\n?/g, '\n').replace(CONTROL_RE, '');
  // Keep in step with normalisePenName() in public/js/tripcode.js: pen names are hashed into signatures.
  if (!multiline) s = s.replace(/\s+/g, ' ');
  return s.trim();
}

export function normaliseTag(raw) {
  return cleanText(raw).toLowerCase().replace(/^#+/, '').replace(/\s+/g, ' ').trim();
}

export function parseTags(input) {
  const list = Array.isArray(input) ? input : typeof input === 'string' ? input.split(',') : [];
  const seen = new Set();
  for (const raw of list) {
    const tag = normaliseTag(raw);
    if (tag) seen.add(tag);
  }
  return [...seen];
}

export function checkHttpsUrl(raw) {
  const s = cleanText(raw);
  if (!s) return { value: null };
  if (s.length > LIMITS.url) return { error: `The link must be at most ${LIMITS.url} characters.` };
  let url;
  try {
    url = new URL(s);
  } catch {
    return { error: 'The link is not a valid web address.' };
  }
  if (url.protocol !== 'https:') return { error: 'The link must start with https://' };
  if (url.username || url.password) return { error: 'The link must not contain a username or password.' };
  return { value: url.href };
}

/** Connections: [{ id, kind, note }]. A piece listed twice keeps its first row. */
function parseConnections(input, errors) {
  const field = 'connections';
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) {
    errors.push({ field, message: 'Connections must be a list.' });
    return [];
  }
  const out = [];
  const seen = new Set();
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || '').toLowerCase();
    if (!ID_RE.test(id)) {
      errors.push({ field, message: 'One of the connected pieces has an invalid id.' });
      continue;
    }
    if (!CONNECTION_KINDS.includes(item.kind)) {
      errors.push({ field, message: 'Choose a type for each connection.' });
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    const note = cleanText(item.note);
    if (note.length > LIMITS.note) errors.push({ field, message: `Each note must be at most ${LIMITS.note} characters.` });
    out.push({ id, kind: item.kind, note: note || null });
  }
  return out;
}

/**
 * References: [{ title, url, note }] -> [{ title, url (normalised), kind, note }].
 * Blank rows are skipped; a source listed twice is an error (it would shift the [n] numbers).
 */
function parseRefList(input, errors) {
  if (!Array.isArray(input)) {
    errors.push({ field: 'references', message: 'References must be a list.' });
    return [];
  }
  const out = [];
  const seen = new Map();
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const title = cleanText(item.title);
    const rawUrl = cleanText(item.url);
    const note = cleanText(item.note);
    if (!title && !rawUrl && !note) continue;
    const n = out.length + 1;
    const name = title || rawUrl || `#${n}`;
    if (!title) errors.push({ field: 'references', message: `Reference ${n} needs a title.` });
    if (title.length > LIMITS.refTitle) errors.push({ field: 'references', message: `Reference titles must be at most ${LIMITS.refTitle} characters.` });
    if (note.length > LIMITS.note) errors.push({ field: 'references', message: `Reference notes must be at most ${LIMITS.note} characters.` });
    const url = normaliseSourceUrl(rawUrl);
    if (url.error) {
      errors.push({ field: 'references', message: `Reference ${n} (“${name}”): ${url.error}` });
      out.push(null);
      continue;
    }
    if (seen.has(url.value)) errors.push({ field: 'references', message: `References ${seen.get(url.value)} and ${n} are the same source.` });
    seen.set(url.value, n);
    out.push({ title, url: url.value, kind: url.kind, note: note || null });
  }
  if (out.length > LIMITS.refs) errors.push({ field: 'references', message: `At most ${LIMITS.refs} references.` });
  return out.filter(Boolean);
}

/**
 * Validates an article payload. Returns { value, errors }.
 * `penName` false means the pen name is not taken from the input (author edits).
 * `selfId` rejects flows that point at the article itself.
 */
export function validateArticle(input, { penName = true, selfId = null } = {}) {
  const errors = [];
  const v = {};

  v.title = cleanText(input.title);
  if (!v.title) errors.push({ field: 'title', message: 'A title is required.' });
  else if (v.title.length > LIMITS.title) errors.push({ field: 'title', message: `The title must be at most ${LIMITS.title} characters.` });

  if (penName) {
    v.pen_name = cleanText(input.pen_name) || 'Anonymous';
    if (v.pen_name.length > LIMITS.penName) {
      errors.push({ field: 'pen_name', message: `The pen name must be at most ${LIMITS.penName} characters.` });
    }
  }

  // The language it is written in (English unless it says Turkish).
  v.lang = LANGS.includes(input.lang) ? input.lang : 'en';

  v.summary = cleanText(input.summary) || null;
  if (v.summary && v.summary.length > LIMITS.summary) {
    errors.push({ field: 'summary', message: `The summary must be at most ${LIMITS.summary} characters.` });
  }

  v.body = cleanText(input.body, { multiline: true });
  if (new TextEncoder().encode(v.body).length > LIMITS.bodyBytes) {
    errors.push({ field: 'body', message: 'The body must be at most 100 KB.' });
  }

  const url = checkHttpsUrl(input.external_url);
  if (url.error) errors.push({ field: 'external_url', message: url.error });
  v.external_url = url.value || null;

  if (!v.body && !v.external_url && !url.error) {
    errors.push({ field: 'body', message: 'Write the piece here, or give a link to where it lives.' });
  }

  v.tags = parseTags(input.tags);
  if (v.tags.length > LIMITS.tags) errors.push({ field: 'tags', message: `At most ${LIMITS.tags} tags.` });
  for (const tag of v.tags) {
    if (tag.length > LIMITS.tagLength) errors.push({ field: 'tags', message: `Each tag must be at most ${LIMITS.tagLength} characters.` });
    else if (!TAG_RE.test(tag)) errors.push({ field: 'tags', message: `Tags may use letters, numbers, spaces and hyphens (“${tag}”).` });
  }

  v.connections = parseConnections(input.connections, errors);
  if (v.connections.length > LIMITS.flows) errors.push({ field: 'connections', message: `At most ${LIMITS.flows} connections.` });
  // Left undefined when the payload has no references field, meaning "leave them as they are".
  v.references = input.references === undefined ? undefined : parseRefList(input.references, errors);

  if (selfId && v.connections.some((c) => c.id === selfId)) {
    errors.push({ field: 'connections', message: 'A piece can’t be connected to itself.' });
  }

  // Report each field once.
  const seen = new Set();
  const unique = errors.filter((e) => (seen.has(e.field + e.message) ? false : seen.add(e.field + e.message)));
  return { value: v, errors: unique };
}
