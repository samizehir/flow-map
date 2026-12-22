// DELETE /api/admin/accounts/:name — remove a shepherd account (for example an
// offensive username). Pieces it signed stay up.
import { deleteAccount, getAccount, nameId } from '../../../../lib/accounts.js';
import { HttpError, json } from '../../../../lib/http.js';

export async function onRequestDelete({ env, params }) {
  const id = nameId(decodeURIComponent(String(params.name || '')));
  if (!id || !(await getAccount(env.DB, id))) throw new HttpError(404, 'No such shepherd.');
  await deleteAccount(env, id);
  return json({ id, deleted: true });
}
