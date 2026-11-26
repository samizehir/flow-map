// POST /api/sign — preview the mark a pen name + passphrase will produce.
// The browser sends sig_key = SHA-256(salt + lower(pen name) + ":" + passphrase),
// never the passphrase itself.
import { SIG_KEY_RE, signatureFor } from '../../lib/crypto.js';
import { HttpError, json, readJson } from '../../lib/http.js';
import { rateLimit } from '../../lib/ratelimit.js';

export async function onRequestPost({ env, request }) {
  if (!env.SIGNING_SECRET) throw new HttpError(503, 'Signatures are not set up on this site yet.');
  await rateLimit(env, request, 'sign', 30);
  const { sig_key } = await readJson(request, 4096);
  if (!SIG_KEY_RE.test(String(sig_key || ''))) throw new HttpError(400, 'Invalid signature key.');
  return json({ signature: await signatureFor(env.SIGNING_SECRET, sig_key) });
}
