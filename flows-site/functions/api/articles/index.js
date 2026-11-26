// POST /api/articles — a new submission.
//
// Anyone may submit (with a Turnstile token); the piece waits as 'pending'
// until the admin approves it. With a valid X-Admin-Key header it is
// published at once and needs no Turnstile token.

import { isAdmin } from '../../../lib/auth.js';
import { SIG_KEY_RE, editHashFor, randomId, signatureFor } from '../../../lib/crypto.js';
import { insertArticle, requirePublishedTargets } from '../../../lib/db.js';
import { HttpError, json, readJson } from '../../../lib/http.js';
import { rateLimit } from '../../../lib/ratelimit.js';
import { requireTurnstile } from '../../../lib/turnstile.js';
import { validateArticle } from '../../../lib/validate.js';

export async function onRequestPost({ env, request }) {
  const admin = await isAdmin(env, request);
  if (!admin) {
    if (env.SUBMISSIONS_OPEN === 'false') throw new HttpError(403, 'Submissions are closed at the moment.');
    await rateLimit(env, request, 'submit', Number(env.SUBMIT_LIMIT_PER_HOUR) || 5);
  }

  const input = await readJson(request);
  if (!admin) await requireTurnstile(env, input.turnstile_token);

  const { value, errors } = validateArticle(input);
  if (errors.length) throw new HttpError(400, 'Please fix the highlighted fields.', { errors });

  const id = randomId();
  let signature = null;
  let edit_hash = null;
  if (input.sig_key) {
    if (!SIG_KEY_RE.test(String(input.sig_key))) throw new HttpError(400, 'Invalid signature key.');
    if (!env.SIGNING_SECRET) throw new HttpError(503, 'Signatures are not set up on this site yet. Leave the passphrase empty to submit unsigned.');
    signature = await signatureFor(env.SIGNING_SECRET, input.sig_key);
    edit_hash = await editHashFor(env.SIGNING_SECRET, id, input.sig_key);
  }

  await requirePublishedTargets(env.DB, value);
  const status = admin ? 'published' : 'pending';
  await insertArticle(env.DB, { ...value, id, signature, edit_hash, status }, value);

  return json({ id, status, signature }, { status: 201 });
}
