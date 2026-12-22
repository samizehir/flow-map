// POST /api/account/sync — { username, key, read, at, outfit? }: a logged-in
// browser sends its herd (and outfit, when it changed) and gets back the
// account's, merged with what other devices have read.
import { accountView, authorise, syncAccount } from '../../../lib/accounts.js';
import { json, readJson } from '../../../lib/http.js';
import { rateLimit } from '../../../lib/ratelimit.js';

export async function onRequestPost({ env, request }) {
  await rateLimit(env, request, 'sync', 240);
  const input = await readJson(request, 96 * 1024);
  const row = await authorise(env, input);
  return json(accountView(await syncAccount(env, row, input)));
}
