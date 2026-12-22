// All database access. Every query is parameterised.

import { CLEANUP, MIGRATIONS, SCHEMA } from './schema.js';
import { SAMPLE_ARTICLES, SAMPLE_FLOWS, SAMPLE_REFERENCES } from './samples.js';
import { HttpError, today } from './http.js';
import { base32, randomId, sha256 } from './crypto.js';
import { normaliseSourceUrl } from '../public/js/sources.js';
import { normaliseKind } from '../public/js/connections.js';
import { countWords } from '../public/js/words.js';
import { getMap } from './mapdoc.js';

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
  for (const m of MIGRATIONS) {
    try {
      await db.prepare(m.check).all();
    } catch {
      await db.prepare(m.apply).run();
    }
  }
  for (const sql of CLEANUP) await db.prepare(sql).run();
  await countMissingWords(db);
  if (env.SEED_SAMPLES === 'false') return;
  const seeded = await db.prepare("SELECT value FROM meta WHERE key = 'samples_seeded'").first();
  if (seeded) return;
  const existing = await db.prepare('SELECT COUNT(*) AS n FROM articles').first('n');
  // Claim the seeding step atomically so two servers starting at once can't both seed.
  const claim = await db.prepare("INSERT OR IGNORE INTO meta (key, value) VALUES ('samples_seeded', ?)").bind(today()).run();
  if (claim.meta.changes === 1 && existing === 0) await insertSamples(db);
}

/** Pieces from before word counts were kept (or samples): count them once. */
async function countMissingWords(db) {
  for (let round = 0; round < 40; round++) {
    const { results } = await db.prepare('SELECT id, body FROM articles WHERE words IS NULL LIMIT 250').all();
    if (!results.length) return;
    await db.batch(results.map((r) => db.prepare('UPDATE articles SET words = ? WHERE id = ?').bind(countWords(r.body), r.id)));
  }
}

const parseJson = (text, fallback) => {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
};

const PUBLIC_COLUMNS = 'id, title, pen_name, signature, summary, tags, sample, created_at, updated_at, words, lang';

function toArticle(row) {
  if (!row) return null;
  const { edit_hash, account, ...rest } = row;
  const article = { ...rest, tags: parseJson(row.tags, []), sample: Boolean(row.sample) };
  if ('edit_hash' in row) article.editable = Boolean(edit_hash);
  if ('has_link' in row) article.has_link = Boolean(row.has_link);
  return article;
}

export async function getGraph(db) {
  const [articles, flows, citations, sources] = await db.batch([
    db.prepare(
      `SELECT ${PUBLIC_COLUMNS}, (external_url IS NOT NULL) AS has_link FROM articles WHERE status = 'published' ORDER BY id`,
    ),
    db.prepare(
      `SELECT f.source_id AS source, f.target_id AS target, f.note, f.kind
         FROM flows f
         JOIN articles s ON s.id = f.source_id AND s.status = 'published'
         JOIN articles t ON t.id = f.target_id AND t.status = 'published'
        ORDER BY f.source_id, f.target_id`,
    ),
    db.prepare(
      `SELECT c.article_id AS article, c.source_id AS source, c.position AS n
         FROM citations c
         JOIN articles a ON a.id = c.article_id AND a.status = 'published'
        ORDER BY c.article_id, c.position`,
    ),
    db.prepare(
      `SELECT s.id, s.title, s.url, s.kind
         FROM sources s
        WHERE EXISTS (SELECT 1 FROM citations c JOIN articles a ON a.id = c.article_id AND a.status = 'published' WHERE c.source_id = s.id)
        ORDER BY s.id`,
    ),
  ]);
  // The admin's themes, painted rivers and placed pieces travel with the graph.
  const map = await getMap(db);
  return { articles: articles.results.map(toArticle), flows: flows.results, sources: sources.results, citations: citations.results, map };
}

/** An article's references, in citation order. */
export async function getReferences(db, id) {
  const { results } = await db
    .prepare(
      `SELECT c.position AS n, c.title, c.note, s.id AS source_id, s.url, s.kind
         FROM citations c JOIN sources s ON s.id = c.source_id
        WHERE c.article_id = ? ORDER BY c.position`,
    )
    .bind(id)
    .all();
  return results;
}

/** Removes sources that no article cites any more. */
const collectSources = (db) => db.prepare('DELETE FROM sources WHERE NOT EXISTS (SELECT 1 FROM citations c WHERE c.source_id = sources.id)');

/**
 * Statements that replace an article's references. A source is matched by its
 * normalised address, so citing something another article already cites links
 * both articles to the same reference.
 */
export function citationStatements(db, articleId, refs) {
  const stmts = [db.prepare('DELETE FROM citations WHERE article_id = ?').bind(articleId)];
  refs.forEach((r, i) => {
    stmts.push(
      db.prepare('INSERT OR IGNORE INTO sources (id, url, title, kind, created_at) VALUES (?, ?, ?, ?, ?)').bind(randomId(), r.url, r.title, r.kind, today()),
      db
        .prepare('INSERT OR IGNORE INTO citations (article_id, source_id, position, title, note) SELECT ?, id, ?, ?, ? FROM sources WHERE url = ?')
        .bind(articleId, i + 1, r.title, r.note || null, r.url),
    );
  });
  stmts.push(collectSources(db));
  return stmts;
}

/** The connections an article's own form declared: [{ id, kind, note, title, status }]. */
export async function getDeclaredFlows(db, id) {
  const { results } = await db
    .prepare(
      `SELECT f.source_id, f.note, f.kind, o.title AS other_title, o.status AS other_status
         FROM flows f
         JOIN articles o ON o.id = f.source_id
        WHERE f.declared_by = ?1 AND f.target_id = ?1
        ORDER BY f.rowid`,
    )
    .bind(id)
    .all();
  return { connections: results.map((r) => ({ id: r.source_id, kind: normaliseKind(r.kind), note: r.note, title: r.other_title, status: r.other_status })) };
}

/** Revisions saved before connections had types listed "builds on" and "feeds into". */
const revisionConnections = (flows) =>
  Array.isArray(flows?.connections) ? flows.connections : (flows?.builds_on || []).map((f) => ({ ...f, kind: 'builds_on' }));

/** A full article (body included). `status` limits which ones can be seen. */
export async function getArticle(db, id, { status = 'published' } = {}) {
  const row = status
    ? await db.prepare('SELECT * FROM articles WHERE id = ? AND status = ?').bind(id, status).first()
    : await db.prepare('SELECT * FROM articles WHERE id = ?').bind(id).first();
  if (!row) return null;
  return { ...toArticle(row), ...(await getDeclaredFlows(db, id)), references: await getReferences(db, id) };
}

export async function getRevision(db, id) {
  const row = await db.prepare('SELECT * FROM revisions WHERE article_id = ?').bind(id).first();
  if (!row) return null;
  return {
    ...row,
    tags: parseJson(row.tags, []),
    flows: { connections: revisionConnections(parseJson(row.flows, {})) },
    refs: row.refs == null ? null : parseJson(row.refs, null),
  };
}

/** Throws a 400 unless every connected article exists and is published. */
export async function requirePublishedTargets(db, { connections }) {
  const ids = [...new Set(connections.map((c) => c.id))];
  if (!ids.length) return;
  const { results } = await db
    .prepare(`SELECT id FROM articles WHERE status = 'published' AND id IN (${ids.map(() => '?').join(', ')})`)
    .bind(...ids)
    .all();
  const found = new Set(results.map((r) => r.id));
  const missing = ids.filter((id) => !found.has(id));
  if (missing.length) {
    throw new HttpError(400, 'Some connected pieces are no longer on the map. Remove them and try again.', {
      errors: [{ field: 'connections', message: `Not found: ${missing.join(', ')}` }],
    });
  }
}

/** Statements that insert an article's connections, each running from the piece connected to into this one. */
export function flowInserts(db, id, { connections }) {
  const sql = 'INSERT OR IGNORE INTO flows (source_id, target_id, note, declared_by, kind) VALUES (?, ?, ?, ?, ?)';
  return connections.map((c) => db.prepare(sql).bind(c.id, id, c.note || null, id, normaliseKind(c.kind)));
}

/**
 * Statements that replace an article's connections. Only those running into
 * it are replaced: older pieces could also declare "feeds into" links out of
 * themselves, which the form no longer shows, and those are kept as they are.
 */
export function replaceFlows(db, id, flows) {
  return [db.prepare('DELETE FROM flows WHERE declared_by = ?1 AND target_id = ?1').bind(id), ...flowInserts(db, id, flows)];
}

export async function insertArticle(db, a, flows) {
  await db.batch([
    db
      .prepare(
        `INSERT INTO articles (id, title, pen_name, signature, edit_hash, body, summary, external_url, tags, status, sample, created_at, account, words, lang)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`,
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
        a.account || null,
        countWords(a.body),
        a.lang || 'en',
      ),
    ...flowInserts(db, a.id, flows),
    ...citationStatements(db, a.id, a.references || []),
  ]);
}

/** Overwrites the editable fields of an article (and, optionally, its declared flows). */
export function updateStatements(db, id, v, { penName = false, flows = true } = {}) {
  const stmts = [
    db
      .prepare(
        `UPDATE articles SET title = ?, summary = ?, body = ?, external_url = ?, tags = ?, updated_at = ?, words = ?, lang = ?${penName ? ', pen_name = ?' : ''} WHERE id = ?`,
      )
      .bind(v.title, v.summary, v.body, v.external_url, JSON.stringify(v.tags), today(), countWords(v.body), v.lang || 'en', ...(penName ? [v.pen_name] : []), id),
    // The old text's translations go with it; the new text is translated when someone reads it.
    db.prepare('DELETE FROM translations WHERE article_id = ?').bind(id),
  ];
  if (flows) stmts.push(...replaceFlows(db, id, v));
  if (v.references !== undefined) stmts.push(...citationStatements(db, id, v.references));
  return stmts;
}

export function saveRevision(db, id, v) {
  return db
    .prepare(
      `INSERT OR REPLACE INTO revisions (article_id, title, summary, body, external_url, tags, flows, refs, created_at, lang)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      v.title,
      v.summary,
      v.body,
      v.external_url,
      JSON.stringify(v.tags),
      JSON.stringify({ connections: v.connections }),
      v.references === undefined ? null : JSON.stringify(v.references),
      today(),
      v.lang || 'en',
    )
    .run();
}

export async function deleteArticle(db, id) {
  await db.batch([
    db.prepare('DELETE FROM flows WHERE source_id = ?1 OR target_id = ?1 OR declared_by = ?1').bind(id),
    db.prepare('DELETE FROM revisions WHERE article_id = ?').bind(id),
    db.prepare('DELETE FROM citations WHERE article_id = ?').bind(id),
    db.prepare('DELETE FROM translations WHERE article_id = ?').bind(id),
    db.prepare('DELETE FROM articles WHERE id = ?').bind(id),
    collectSources(db),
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
          `INSERT OR IGNORE INTO articles (id, title, pen_name, signature, body, summary, tags, status, sample, created_at, words)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'published', 1, ?, ?)`,
        )
        .bind(a.id, a.title, a.pen_name, await sampleSignature(a.pen_name), a.body, a.summary, JSON.stringify(a.tags), a.created_at, countWords(a.body)),
    );
  }
  for (const [articleId, refs] of Object.entries(SAMPLE_REFERENCES)) {
    const parsed = refs.map((r) => ({ ...r, ...(({ value, kind }) => ({ url: value, kind }))(normaliseSourceUrl(r.url)) }));
    stmts.push(...citationStatements(db, articleId, parsed));
  }
  for (const [source, target, note, kind] of SAMPLE_FLOWS) {
    stmts.push(
      db
        .prepare('INSERT OR IGNORE INTO flows (source_id, target_id, note, declared_by, kind) VALUES (?, ?, ?, ?, ?)')
        .bind(source, target, note, target, normaliseKind(kind)),
    );
  }
  await db.batch(stmts);
  return SAMPLE_ARTICLES.length;
}

export const CLEAR_SAMPLES_SQL = [
  'DELETE FROM flows WHERE source_id IN (SELECT id FROM articles WHERE sample = 1) OR target_id IN (SELECT id FROM articles WHERE sample = 1)',
  'DELETE FROM revisions WHERE article_id IN (SELECT id FROM articles WHERE sample = 1)',
  'DELETE FROM citations WHERE article_id IN (SELECT id FROM articles WHERE sample = 1)',
  'DELETE FROM translations WHERE article_id IN (SELECT id FROM articles WHERE sample = 1)',
  'DELETE FROM articles WHERE sample = 1',
  'DELETE FROM sources WHERE NOT EXISTS (SELECT 1 FROM citations c WHERE c.source_id = sources.id)',
];

export async function clearSamples(db) {
  const results = await db.batch(CLEAR_SAMPLES_SQL.map((sql) => db.prepare(sql)));
  return results[4].meta.changes;
}
