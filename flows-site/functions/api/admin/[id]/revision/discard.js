// POST /api/admin/:id/revision/discard — drop an author's proposed edit.
import { json, requireId } from '../../../../../lib/http.js';

export async function onRequestPost({ env, params }) {
  const id = requireId(params);
  await env.DB.prepare('DELETE FROM revisions WHERE article_id = ?').bind(id).run();
  return json({ id, discarded: true });
}
