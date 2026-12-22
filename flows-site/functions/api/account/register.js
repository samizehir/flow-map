// POST /api/account/register — { username, passphrase, read?, at?, outfit? }:
// create a shepherd account, starting with this browser's herd and outfit.
import { accountView, createAccount } from '../../../lib/accounts.js';
import { json, readJson } from '../../../lib/http.js';
import { rateLimit } from '../../../lib/ratelimit.js';

export async function onRequestPost({ env, request }) {
  await rateLimit(env, request, 'register', 10);
  const input = await readJson(request, 96 * 1024);
  const { row, key } = await createAccount(env, input);
  return json(accountView(row, key), { status: 201 });
}
