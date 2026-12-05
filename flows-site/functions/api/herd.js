// POST   /api/herd — link a reader's herd across devices: merge what this browser
//                    has with what the site has kept under the same key, and return it.
// DELETE /api/herd — forget the herd kept under that key.
//
// The browser sends key = SHA-256(SITE_SALT + "herd:" + passphrase), never the
// passphrase. The site files the herd under HMAC(SIGNING_SECRET, key), so the
// table alone can't be used to test guessed passphrases.

import { SIG_KEY_RE, hex, hmac } from '../../lib/crypto.js';
import { HttpError, json, readJson, today } from '../../lib/http.js';
import { cleanAt, cleanRead, mergeRead } from '../../lib/herd.js';
import { rateLimit } from '../../lib/ratelimit.js';

async function herdId(env, input) {
  if (!env.SIGNING_SECRET) throw new HttpError(503, 'Linking herds is not set up on this site yet.');
  const key = String(input.key || '');
  if (!SIG_KEY_RE.test(key)) throw new HttpError(400, 'Invalid herd key.');
  return hex(await hmac(env.SIGNING_SECRET, `herd|${key}`));
}

const parse = (text, fallback) => {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
};

export async function onRequestPost({ env, request }) {
  await rateLimit(env, request, 'herd', 120);
  const input = await readJson(request, 96 * 1024);
  const id = await herdId(env, input);
  const row = await env.DB.prepare('SELECT read, at FROM herds WHERE id = ?').bind(id).first();
  const read = mergeRead(parse(row?.read, []), cleanRead(input.read));
  const at = cleanAt(input.at) ?? cleanAt(parse(row?.at, null));
  await env.DB.prepare(
    `INSERT INTO herds (id, read, at, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET read = excluded.read, at = excluded.at, updated_at = excluded.updated_at`,
  )
    .bind(id, JSON.stringify(read), at ? JSON.stringify(at) : null, today())
    .run();
  return json({ read, at });
}

export async function onRequestDelete({ env, request }) {
  await rateLimit(env, request, 'herd', 120);
  const id = await herdId(env, await readJson(request, 4096));
  await env.DB.prepare('DELETE FROM herds WHERE id = ?').bind(id).run();
  return json({ forgotten: true });
}
