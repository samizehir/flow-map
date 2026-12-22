// GET /api/admin/pending — the moderation queue: new submissions and proposed edits.
import { getArticle, getRevision } from '../../../lib/db.js';
import { json } from '../../../lib/http.js';

export async function onRequestGet({ env }) {
  const db = env.DB;
  const pending = await db.prepare("SELECT id FROM articles WHERE status = 'pending' ORDER BY created_at, id").all();
  const revised = await db.prepare('SELECT article_id FROM revisions ORDER BY created_at, article_id').all();
  // The shepherd account that signed each piece, for the admin page (the public article never shows it).
  const accountOf = async (id) => db.prepare('SELECT account FROM articles WHERE id = ?').bind(id).first('account');
  const articles = await Promise.all(pending.results.map(async (r) => ({ ...(await getArticle(db, r.id, { status: null })), account: await accountOf(r.id) })));
  const revisions = await Promise.all(
    revised.results.map(async (r) => ({
      revision: await getRevision(db, r.article_id),
      current: await getArticle(db, r.article_id, { status: null }),
    })),
  );
  return json({ articles, revisions: revisions.filter((r) => r.current) });
}
