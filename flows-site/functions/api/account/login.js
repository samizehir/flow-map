// POST /api/account/login — { username, passphrase }: log a shepherd in on this
// device, merging what this browser has read into the account.
import { accountView, login, syncAccount } from '../../../lib/accounts.js';
import { json, readJson } from '../../../lib/http.js';
import { rateLimit } from '../../../lib/ratelimit.js';

export async function onRequestPost({ env, request }) {
  await rateLimit(env, request, 'login', 30);
  const input = await readJson(request, 96 * 1024);
  const { row, key } = await login(env, input);
  const merged = await syncAccount(env, row, { read: input.read, at: input.at });
  return json(accountView(merged, key));
}
