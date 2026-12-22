// GET    /api/articles/:id — one published article, body included (?lang= translates it).
// PATCH  /api/articles/:id — the author proposes an edit (pen name + passphrase).
// DELETE /api/articles/:id — the author withdraws the piece.
//
// Authors prove ownership with sig_key (the browser-side hash of pen name and
// passphrase). Edits to a published piece wait for the admin's approval, so
// an approved article can't be swapped for something else behind the
// moderator's back. Withdrawal takes effect at once.

import { isAdmin } from '../../../lib/auth.js';
import { SIG_KEY_RE, editHashFor, safeEqual } from '../../../lib/crypto.js';
import { deleteArticle, getArticle, requirePublishedTargets, saveRevision, updateStatements } from '../../../lib/db.js';
import { HttpError, json, readJson, requireId } from '../../../lib/http.js';
import { rateLimit } from '../../../lib/ratelimit.js';
import { requireTurnstile } from '../../../lib/turnstile.js';
import { validateArticle } from '../../../lib/validate.js';
import { isLang, translateArticle } from '../../../lib/translate.js';

// With ?lang=tr (or en), a piece written in the other language comes machine-translated,
// with the original alongside (see lib/translate.js).
export async function onRequestGet({ env, params, request }) {
  let article = await getArticle(env.DB, requireId(params));
  if (!article) throw new HttpError(404, 'No such article.');
  const lang = new URL(request.url).searchParams.get('lang');
  if (isLang(lang)) article = await translateArticle(env, article, lang);
  const failed = isLang(lang) && article.lang !== lang && !article.translated;
  return json(article, { headers: { 'cache-control': failed ? 'no-store' : 'public, max-age=60' } });
}

/** Checks Turnstile, rate limit and the author's key; returns the stored article row. */
async function authorise(env, request, id, input, admin) {
  if (!admin) {
    await rateLimit(env, request, 'author', 10);
    await requireTurnstile(env, input.turnstile_token);
  }
  const row = await env.DB.prepare("SELECT id, edit_hash FROM articles WHERE id = ? AND status = 'published'").bind(id).first();
  if (!row) throw new HttpError(404, 'No such article.');
  if (admin) return row;
  if (!row.edit_hash) throw new HttpError(403, 'This piece was published without a passphrase, so only the site admin can change it.');
  if (!env.SIGNING_SECRET) throw new HttpError(503, 'Signatures are not set up on this site.');
  const sigKey = String(input.sig_key || '');
  if (!SIG_KEY_RE.test(sigKey)) throw new HttpError(400, 'Enter your pen name and passphrase.');
  const expected = await editHashFor(env.SIGNING_SECRET, id, sigKey);
  if (!(await safeEqual(expected, row.edit_hash))) {
    throw new HttpError(403, 'That pen name and passphrase don’t match this piece.');
  }
  return row;
}

export async function onRequestPatch({ env, request, params }) {
  const id = requireId(params);
  const input = await readJson(request);
  const admin = await isAdmin(env, request);
  await authorise(env, request, id, input, admin);

  const { value, errors } = validateArticle(input, { penName: false, selfId: id });
  if (errors.length) throw new HttpError(400, 'Please fix the highlighted fields.', { errors });
  await requirePublishedTargets(env.DB, value);

  if (admin) {
    await env.DB.batch(updateStatements(env.DB, id, value));
    return json({ id, status: 'published' });
  }
  await saveRevision(env.DB, id, value);
  return json({ id, status: 'revision_pending' }, { status: 202 });
}

export async function onRequestDelete({ env, request, params }) {
  const id = requireId(params);
  const input = await readJson(request, 8192);
  const admin = await isAdmin(env, request);
  await authorise(env, request, id, input, admin);
  await deleteArticle(env.DB, id);
  return json({ id, deleted: true });
}
