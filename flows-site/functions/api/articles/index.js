// POST /api/articles — a new submission.
//
// Anyone may submit (with a Turnstile token); the piece waits as 'pending'
// until the admin approves it. With a valid X-Admin-Key header it is
// published at once and needs no Turnstile token.
//
// Signing: with a passphrase (or a logged-in shepherd's key) the pen name is a
// shepherd's username. A new name creates the shepherd account; an existing one
// must match. See lib/accounts.js.

import { isAdmin } from '../../../lib/auth.js';
import { resolveSigner } from '../../../lib/accounts.js';
import { SIG_KEY_RE, editHashFor, randomId } from '../../../lib/crypto.js';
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

  if (input.sig_key && !SIG_KEY_RE.test(String(input.sig_key))) throw new HttpError(400, 'Invalid signature key.');
  await requirePublishedTargets(env.DB, value);
  const signer = await resolveSigner(env, { penName: value.pen_name, passphrase: input.passphrase, sigKey: input.sig_key });

  const id = randomId();
  const signature = signer?.signature || null;
  const edit_hash = signer ? await editHashFor(env.SIGNING_SECRET, id, signer.key) : null;
  if (signer) value.pen_name = signer.username;

  const status = admin ? 'published' : 'pending';
  await insertArticle(env.DB, { ...value, id, signature, edit_hash, status, account: signer?.accountId }, value);

  const shepherd = signer ? { username: signer.username, signature, key: signer.key, created: signer.created } : null;
  return json({ id, status, signature, shepherd }, { status: 201 });
}
