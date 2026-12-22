// GET /api/admin/articles?status=published|rejected|pending — lists for the admin page.
import { HttpError, json } from '../../../lib/http.js';

export async function onRequestGet({ env, request }) {
  const status = new URL(request.url).searchParams.get('status') || 'published';
  if (!['published', 'rejected', 'pending'].includes(status)) throw new HttpError(400, 'Unknown status.');
  const { results } = await env.DB.prepare(
    `SELECT a.id, a.title, a.pen_name, a.signature, a.summary, a.status, a.sample, a.created_at, a.updated_at, a.account, a.lang,
            (a.edit_hash IS NOT NULL) AS editable,
            EXISTS (SELECT 1 FROM revisions r WHERE r.article_id = a.id) AS has_revision
       FROM articles a WHERE a.status = ? ORDER BY a.created_at DESC, a.id`,
  )
    .bind(status)
    .all();
  return json({
    articles: results.map((r) => ({ ...r, sample: !!r.sample, editable: !!r.editable, has_revision: !!r.has_revision })),
  });
}
