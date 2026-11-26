// Server-side validation for every user-supplied field. The browser validates
// too, but only this copy is trusted.

import { ID_RE } from './http.js';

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

function parseFlowList(input, field, errors) {
  if (input === undefined || input === null) return [];
  if (!Array.isArray(input)) {
    errors.push({ field, message: 'Must be a list of articles.' });
    return [];
  }
  const out = [];
  const seen = new Set();
  for (const item of input) {
    const id = String(item && typeof item === 'object' ? item.id : item || '').toLowerCase();
    if (!ID_RE.test(id)) {
      errors.push({ field, message: 'One of the linked articles has an invalid id.' });
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    const note = cleanText(item && typeof item === 'object' ? item.note : '');
    if (note.length > LIMITS.note) {
      errors.push({ field, message: `Each “how” note must be at most ${LIMITS.note} characters.` });
    }
    out.push({ id, note: note || null });
  }
  return out;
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

  v.builds_on = parseFlowList(input.builds_on, 'builds_on', errors);
  v.feeds_into = parseFlowList(input.feeds_into, 'feeds_into', errors);
  if (v.builds_on.length + v.feeds_into.length > LIMITS.flows) {
    errors.push({ field: 'builds_on', message: `At most ${LIMITS.flows} connections in total.` });
  }
  if (selfId && [...v.builds_on, ...v.feeds_into].some((f) => f.id === selfId)) {
    errors.push({ field: 'builds_on', message: 'An article cannot flow into itself.' });
  }

  // Report each field once.
  const seen = new Set();
  const unique = errors.filter((e) => (seen.has(e.field + e.message) ? false : seen.add(e.field + e.message)));
  return { value: v, errors: unique };
}
