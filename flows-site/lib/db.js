// All database access. Every query is parameterised.

import { SCHEMA } from './schema.js';
import { SAMPLE_ARTICLES, SAMPLE_FLOWS } from './samples.js';
import { HttpError, today } from './http.js';
import { base32, sha256 } from './crypto.js';

let ready = null;

/** Creates tables on first use and seeds the sample articles once. */
export function ensureSchema(env) {
  if (!env.DB) throw new HttpError(503, 'The database is not connected yet (no D1 binding named DB).');
  if (!ready) ready = init(env).catch((err) => ((ready = null), Promise.reject(err)));
  return ready;
}

async function init(env) {
  const db = env.DB;
  await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
  if (env.SEED_SAMPLES === 'false') return;
  const seeded = await db.prepare("SELECT value FROM meta WHERE key = 'samples_seeded'").first();
  if (seeded) return;
  const existing = await db.prepare('SELECT COUNT(*) AS n FROM articles').first('n');
  // Claim the seeding step atomically so two servers starting at once can't both seed.
  const claim = await db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('samples_seeded', ?)").bind(today()).run();
  if (claim.meta.changes === 1 && existing === 0) await insertSamples(db);
}

const parseJson = (text, fallback) => {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
};

const PUBLIC_COLUMNS = 'id, title, pen_name, signature, summary, tags, sample, created_at, updated_at';

function toArticle(row) {
  if (!row) return null;
  const { edit_hash, ...rest } = row;
  const article = { ...rest, tags: parseJson(row.tags, []), sample: Boolean(row.sample) };
  if ('edit_hash' in row) article.editable = Boolean(edit_hash);
  if ('has_link' in row) article.has_link = Boolean(row.has_link);
  return article;
}

export async function getGraph(db) {
  const [articles, flows] = await db.batch([
    db.prepare(
      `SELECT ${PUBLIC_COLUMNS}, (external_url IS NOT NULL) AS has_link FROM articles WHERE status = 'published' ORDER BY id`,
    ),
    db.prepare(
      `SELECT f.source_id AS source, f.target_id AS target, f.note
         FROM flows f
         JOIN articles s ON s.id = f.source_id AND s.status = 'published'
         JOIN articles t ON t.id = f.target_id AND t.status = 'published'
        ORDER BY f.source_id, f.target_id`,
    ),
  ]);
  return { articles: articles.results.map(toArticle), flows: flows.results };
}

/** The flows an article's own form declared, split into its two lists. */
export async function getDeclaredFlows(db, id) {
  const { results } = await db
    .prepare(
      `SELECT f.source_id, f.target_id, f.note, o.title AS other_title, o.status AS other_status
         FROM flows f
         JOIN articles o ON o.id = CASE WHEN f.source_id = ?1 THEN f.target_id ELSE f.source_id END
        WHERE f.declared_by = ?1
        ORDER BY o.title`,
    )
    .bind(id)
    .all();
  const builds_on = [];
  const feeds_into = [];
  for (const r of results) {
    if (r.target_id === id) builds_on.push({ id: r.source_id, note: r.note, title: r.other_title, status: r.other_status });
    else feeds_into.push({ id: r.target_id, note: r.note, title: r.other_title, status: r.other_status });
  }
  return { builds_on, feeds_into };
}

/** A full article (body included). `status` limits which ones can be seen. */
export async function getArticle(db, id, { status = 'published' } = {}) {
  const row = status
    ? await db.prepare('SELECT * FROM articles WHERE id = ? AND status = ?').bind(id, status).first()
    : await db.prepare('SELECT * FROM articles WHERE id = ?').bind(id).first();
  if (!row) return null;
  return { ...toArticle(row), ...(await getDeclaredFlows(db, id)) };
}

export async function getRevision(db, id) {
  const row = await db.prepare('SELECT * FROM revisions WHERE article_id = ?').bind(id).first();
  if (!row) return null;
  return { ...row, tags: parseJson(row.tags, []), flows: parseJson(row.flows, { builds_on: [], feeds_into: [] }) };
}

/** Throws a 400 unless every linked article exists and is published. */
export async function requirePublishedTargets(db, flows) {
  const ids = [...new Set([...flows.builds_on, ...flows.feeds_into].map((f) => f.id))];
  if (!ids.length) return;
  const { results } = await db
    .prepare(`SELECT id FROM articles WHERE status = 'published' AND id IN (${ids.map(() => '?').join(', ')})`)
    .bind(...ids)
    .all();
  const found = new Set(results.map((r) => r.id));
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length) {
    throw new HttpError(400, 'Some linked articles are no longer on the map. Remove them and try again.', {
      errors: [{ field: 'builds_on', message: `Not found: ${missing.join(', ')}` }],
    });
  }
}

/** Statements that insert an article's declared flows. Existing identical flows are kept. */
export function flowInserts(db, id, { builds_on, feeds_into }) {
  const sql = 'INSERT OR IGNORE INTO flows (source_id, target_id, note, declared_by) VALUES (?, ?, ?, ?)';
  return [
    ...builds_on.map((f) => db.prepare(sql).bind(f.id, id, f.note || null, id)),
    ...feeds_into.map((f) => db.prepare(sql).bind(id, f.id, f.note || null, id)),
  ];
}

export function replaceFlows(db, id, flows) {
  return [db.prepare('DELETE FROM flows WHERE declared_by = ?').bind(id), ...flowInserts(db, id, flows)];
}

export async function insertArticle(db, a, flows) {
  await db.batch([
    db
      .prepare(
        `INSERT INTO articles (id, title, pen_name, signature, edit_hash, body, summary, external_url, tags, status, sample, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      )
      .bind(
        a.id,
        a.title,
        a.pen_name,
        a.signature,
        a.edit_hash,
        a.body,
        a.summary,
        a.external_url,
        JSON.stringify(a.tags),
        a.status,
        today(),
      ),
    ...flowInserts(db, a.id, flows),
  ]);
}

/** Overwrites the editable fields of an article (and, optionally, its declared flows). */
export function updateStatements(db, id, v, { penName = false, flows = true } = {}) {
  const stmts = [
    db
      .prepare(
        `UPDATE articles SET title = ?, summary = ?, body = ?, external_url = ?, tags = ?, updated_at = ?${penName ? ', pen_name = ?' : ''} WHERE id = ?`,
      )
      .bind(v.title, v.summary, v.body, v.external_url, JSON.stringify(v.tags), today(), ...(penName ? [v.pen_name] : []), id),
  ];
  if (flows) stmts.push(...replaceFlows(db, id, v));
  return stmts;
}

export function saveRevision(db, id, v) {
  return db
    .prepare(
      `INSERT OR REPLACE INTO revisions (article_id, title, summary, body, external_url, tags, flows, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      v.title,
      v.summary,
      v.body,
      v.external_url,
      JSON.stringify(v.tags),
      JSON.stringify({ builds_on: v.builds_on, feeds_into: v.feeds_into }),
      today(),
    )
    .run();
}

export async function deleteArticle(db, id) {
  await db.batch([
    db.prepare('DELETE FROM flows WHERE source_id = ?1 OR target_id = ?1 OR declared_by = ?1').bind(id),
    db.prepare('DELETE FROM revisions WHERE article_id = ?').bind(id),
    db.prepare('DELETE FROM articles WHERE id = ?').bind(id),
  ]);
}

export async function setStatus(db, id, status) {
  const res = await db.prepare('UPDATE articles SET status = ? WHERE id = ?').bind(status, id).run();
  if (!res.meta.changes) throw new HttpError(404, 'No such article.');
}

// --- Samples -----------------------------------------------------------------

/** Sample marks are derived from the sample pen name, so sample authors still share a mark. */
const sampleSignature = async (pen) => (pen === 'Anonymous' ? null : base32(await sha256(`sample-mark|${pen}`)).slice(0, 8));

export async function insertSamples(db) {
  const stmts = [];
  for (const a of SAMPLE_ARTICLES) {
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO articles (id, title, pen_name, signature, body, summary, tags, status, sample, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'published', 1, ?)`,
        )
        .bind(a.id, a.title, a.pen_name, await sampleSignature(a.pen_name), a.body, a.summary, JSON.stringify(a.tags), a.created_at),
    );
  }
  for (const [source, target, note] of SAMPLE_FLOWS) {
    stmts.push(
      db
        .prepare('INSERT OR IGNORE INTO flows (source_id, target_id, note, declared_by) VALUES (?, ?, ?, ?)')
        .bind(source, target, note, target),
    );
  }
  await db.batch(stmts);
  return SAMPLE_ARTICLES.length;
}

export const CLEAR_SAMPLES_SQL = [
  'DELETE FROM flows WHERE source_id IN (SELECT id FROM articles WHERE sample = 1) OR target_id IN (SELECT id FROM articles WHERE sample = 1)',
  'DELETE FROM revisions WHERE article_id IN (SELECT id FROM articles WHERE sample = 1)',
  'DELETE FROM articles WHERE sample = 1',
];

export async function clearSamples(db) {
  const results = await db.batch(CLEAR_SAMPLES_SQL.map((sql) => db.prepare(sql)));
  return results[2].meta.changes;
}
