// DELETE /api/account — { username, key }: a shepherd deletes their account:
// the herd, outfit and stored passphrase go, and the username is free again.
// Pieces they signed stay up, still editable with the same name and passphrase.
import { authorise, deleteAccount } from '../../../lib/accounts.js';
import { json, readJson } from '../../../lib/http.js';
import { rateLimit } from '../../../lib/ratelimit.js';

export async function onRequestDelete({ env, request }) {
  await rateLimit(env, request, 'sync', 240);
  const row = await authorise(env, await readJson(request, 8192));
  await deleteAccount(env, row.id);
  return json({ deleted: true });
}
