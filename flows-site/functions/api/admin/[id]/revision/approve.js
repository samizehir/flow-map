// POST /api/admin/:id/revision/approve — apply an author's proposed edit.
// Connections to articles that have since left the map are dropped.
import { getRevision, updateStatements } from '../../../../../lib/db.js';
import { HttpError, json, requireId } from '../../../../../lib/http.js';

export async function onRequestPost({ env, params }) {
  const id = requireId(params);
  const db = env.DB;
  const revision = await getRevision(db, id);
  if (!revision) throw new HttpError(404, 'There is no pending edit for this article.');

  const wanted = revision.flows.connections.map((c) => c.id);
  const live = new Set();
  if (wanted.length) {
    const { results } = await db
      .prepare(`SELECT id FROM articles WHERE status = 'published' AND id IN (${wanted.map(() => '?').join(', ')})`)
      .bind(...wanted)
      .all();
    results.forEach((r) => live.add(r.id));
  }
  const value = {
    ...revision,
    connections: revision.flows.connections.filter((c) => live.has(c.id)),
    references: revision.refs ?? undefined, // null: the edit left references unchanged
  };
  await db.batch([...updateStatements(db, id, value), db.prepare('DELETE FROM revisions WHERE article_id = ?').bind(id)]);
  return json({ id, applied: true });
}
