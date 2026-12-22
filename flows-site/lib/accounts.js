// Shepherd accounts: a unique username and a passphrase. The same pair signs
// pieces, and carries a reader's herd and outfit between devices.

import { SIG_KEY_RE, accountKey, normalisePassphrase, openText, passCheckFor, safeEqual, sealText, signatureFor } from './crypto.js';
import { cleanAt, cleanRead, mergeRead } from './herd.js';
import { HttpError, today } from './http.js';
import { LIMITS, cleanText } from './validate.js';
import { cleanOutfit } from '../public/js/outfit.js';

export const PASSPHRASE_MIN = 8;
export const PASSPHRASE_MAX = 200;
const RESERVED = new Set(['anonymous', 'admin', 'administrator', 'moderator', 'thought flows']);

/** The account id for a name: cleaned the way pen names are, in lower case. */
export const nameId = (name) => cleanText(name).toLowerCase();

const fieldError = (status, field, message) => new HttpError(status, message, { errors: [{ field, message }] });

export function checkUsername(raw, field = 'username') {
  const value = cleanText(raw);
  if (value.length < 2) throw fieldError(400, field, 'Choose a name of at least 2 characters.');
  if (value.length > LIMITS.penName) throw fieldError(400, field, `The name must be at most ${LIMITS.penName} characters.`);
  if (!/[\p{L}\p{N}]/u.test(value)) throw fieldError(400, field, 'The name needs at least one letter or number.');
  if (RESERVED.has(value.toLowerCase())) throw fieldError(400, field, `“${value}” can’t be used as a username.`);
  return { value, id: value.toLowerCase() };
}

export function checkPassphrase(raw, field = 'passphrase') {
  const value = normalisePassphrase(raw);
  if (value.length < PASSPHRASE_MIN) throw fieldError(400, field, `The passphrase must be at least ${PASSPHRASE_MIN} characters.`);
  if (value.length > PASSPHRASE_MAX) throw fieldError(400, field, `The passphrase must be at most ${PASSPHRASE_MAX} characters.`);
  return value;
}

function requireSecret(env) {
  if (!env.SIGNING_SECRET) throw new HttpError(503, 'Shepherd accounts are not set up on this site yet.');
}

const salt = (env) => env.SITE_SALT || 'thought-flows:v1';

const parse = (text, fallback) => {
  try {
    return text == null ? fallback : JSON.parse(text);
  } catch {
    return fallback;
  }
};

export const getAccount = (db, id) => db.prepare('SELECT * FROM accounts WHERE id = ?').bind(id).first();

/** What the shepherd themselves may see of their account. */
export function accountView(row, key) {
  return {
    username: row.username,
    signature: row.signature,
    read: parse(row.read, []),
    at: parse(row.at, null),
    outfit: cleanOutfit(parse(row.outfit, null)),
    ...(key ? { key } : {}),
  };
}

/** Throws unless `key` opens this account. */
async function verify(env, row, key, message = 'That passphrase doesn’t match this shepherd.') {
  if (!SIG_KEY_RE.test(String(key || ''))) throw fieldError(403, 'passphrase', message);
  if (!(await safeEqual(await passCheckFor(env.SIGNING_SECRET, key), row.pass_check))) throw fieldError(403, 'passphrase', message);
  return row;
}

/** Creates an account. Throws 409 if the name is taken. */
export async function createAccount(env, { username, passphrase, read = [], at = null, outfit = null }) {
  requireSecret(env);
  const name = checkUsername(username);
  const pass = checkPassphrase(passphrase);
  const key = await accountKey(salt(env), name.id, pass);
  const row = {
    id: name.id,
    username: name.value,
    pass_check: await passCheckFor(env.SIGNING_SECRET, key),
    pass_enc: await sealText(env.SIGNING_SECRET, pass),
    signature: await signatureFor(env.SIGNING_SECRET, key),
    read: JSON.stringify(cleanRead(read)),
    at: JSON.stringify(cleanAt(at)),
    outfit: JSON.stringify(cleanOutfit(outfit)),
    created_at: today(),
    updated_at: today(),
  };
  const res = await env.DB.prepare(
    `INSERT OR IGNORE INTO accounts (id, username, pass_check, pass_enc, signature, read, at, outfit, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(row.id, row.username, row.pass_check, row.pass_enc, row.signature, row.read, row.at, row.outfit, row.created_at, row.updated_at)
    .run();
  if (!res.meta.changes) throw fieldError(409, 'username', `The username “${name.value}” is taken. Log in with its passphrase, or choose another.`);
  // Pieces signed with this name and passphrase before accounts existed carry the same mark: they are this shepherd's.
  await env.DB.prepare('UPDATE articles SET account = ?1 WHERE account IS NULL AND signature = ?2').bind(row.id, row.signature).run();
  return { row, key };
}

/** Logs in with a username and passphrase. */
export async function login(env, { username, passphrase }) {
  requireSecret(env);
  const id = nameId(username);
  const row = id ? await getAccount(env.DB, id) : null;
  if (!row) throw fieldError(404, 'username', 'There is no shepherd by that name.');
  const key = await accountKey(salt(env), id, passphrase);
  await verify(env, row, key);
  return { row, key };
}

/** An already logged-in browser proving itself with the key it keeps. */
export async function authorise(env, { username, key }) {
  requireSecret(env);
  const row = await getAccount(env.DB, nameId(username));
  if (!row) throw new HttpError(404, 'That shepherd no longer exists. Log in again or create a new one.');
  return verify(env, row, key, 'Your login has expired. Log in again.');
}

/** Merges a device's herd into the account (and its outfit, if sent). */
export async function syncAccount(env, row, { read, at, outfit }) {
  const merged = {
    read: mergeRead(parse(row.read, []), cleanRead(read)),
    at: cleanAt(at) || parse(row.at, null),
    outfit: outfit === undefined ? cleanOutfit(parse(row.outfit, null)) : cleanOutfit(outfit),
  };
  await env.DB.prepare('UPDATE accounts SET read = ?, at = ?, outfit = ?, updated_at = ? WHERE id = ?')
    .bind(JSON.stringify(merged.read), JSON.stringify(merged.at), JSON.stringify(merged.outfit), today(), row.id)
    .run();
  return { ...row, read: JSON.stringify(merged.read), at: JSON.stringify(merged.at), outfit: JSON.stringify(merged.outfit) };
}

export async function deleteAccount(env, id) {
  await env.DB.batch([
    env.DB.prepare('UPDATE articles SET account = NULL WHERE account = ?').bind(id),
    env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(id),
  ]);
}

/** The passphrase, for the admin. */
export const revealPassphrase = (env, row) => openText(env.SIGNING_SECRET, row.pass_enc);

/**
 * Who signs a submission. With a passphrase (or a logged-in key) the pen name is
 * a shepherd's username: an existing account must match, a new name creates the
 * account. Without one the piece is unsigned, and may not borrow a shepherd's name.
 * Returns null (unsigned) or { key, accountId, signature, username, created }.
 */
export async function resolveSigner(env, { penName, passphrase, sigKey }) {
  const id = nameId(penName);
  const pass = normalisePassphrase(passphrase);
  if (!pass && !sigKey) {
    if (id !== 'anonymous' && (await getAccount(env.DB, id))) {
      throw fieldError(409, 'pen_name', `“${cleanText(penName)}” is a shepherd’s username. Enter its passphrase to sign as them, or use another pen name.`);
    }
    return null;
  }
  requireSecret(env);
  if (id === 'anonymous') throw fieldError(400, 'pen_name', 'Choose a pen name to sign with a passphrase: it becomes your shepherd’s username.');
  const existing = await getAccount(env.DB, id);
  if (existing) {
    const key = pass ? await accountKey(salt(env), id, pass) : String(sigKey);
    await verify(env, existing, key, `That passphrase doesn’t match the shepherd “${existing.username}”.`);
    return { key, accountId: id, signature: existing.signature, username: existing.username, created: false };
  }
  if (!pass) throw fieldError(403, 'passphrase', 'Your login has expired. Enter your passphrase.');
  const { row, key } = await createAccount(env, { username: penName, passphrase: pass }).catch((err) => {
    // Report problems against the form's own fields.
    if (err.extra?.errors) err.extra.errors = err.extra.errors.map((e) => ({ ...e, field: e.field === 'username' ? 'pen_name' : e.field }));
    throw err;
  });
  return { key, accountId: id, signature: row.signature, username: row.username, created: true };
}
