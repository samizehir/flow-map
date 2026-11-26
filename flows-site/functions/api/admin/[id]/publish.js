// POST /api/admin/:id/publish
import { setStatus } from '../../../../lib/db.js';
import { json, requireId } from '../../../../lib/http.js';

export async function onRequestPost({ env, params }) {
  const id = requireId(params);
  await setStatus(env.DB, id, 'published');
  return json({ id, status: 'published' });
}
