// POST /api/admin/:id/reject — hides the article (pending or published). It can be deleted later.
import { setStatus } from '../../../../lib/db.js';
import { json, requireId } from '../../../../lib/http.js';

export async function onRequestPost({ env, params }) {
  const id = requireId(params);
  await setStatus(env.DB, id, 'rejected');
  return json({ id, status: 'rejected' });
}
