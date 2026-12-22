// The admin's hand on the map: themes, the rivers painted for them, pieces
// placed by hand, and whether the map also draws its own rivers. Kept as one
// JSON document in the meta table and sent to every reader with the graph.
//
//   {
//     rev: 3,                      // bumped on every save; a save must name the rev it started from
//     autoRivers: true,            // the map's own rivers along the long valleys
//     themes: [{ id, name }],      // name follows the tag rules; writers can pick themes as tags
//     rivers: [{ id, theme, points: [[x, y], ...] }],  // one per theme, in layout coordinates
//     positions: { articleId: [x, y] },               // pieces placed by hand, in layout coordinates
//   }

import { HttpError, today } from './http.js';
import { normaliseTag, LIMITS } from './validate.js';

export const MAP_LIMITS = { themes: 40, rivers: 40, riverPoints: 400, positions: 5000, coordinate: 100000, bytes: 900000 };

const TAG_RE = /^[\p{L}\p{N}][\p{L}\p{N} -]*$/u;
const ID_RE = /^[0-9a-z]{4,16}$/;
const ARTICLE_RE = /^[0-9a-z]{10}$/;

export const emptyMap = () => ({ rev: 0, autoRivers: true, themes: [], rivers: [], positions: {} });

const round = (v) => Math.round(v * 10) / 10;
function point(p, field) {
  if (!Array.isArray(p) || p.length !== 2) throw new HttpError(400, `${field}: each point is [x, y].`);
  const [x, y] = p.map(Number);
  if (![x, y].every((v) => Number.isFinite(v) && Math.abs(v) <= MAP_LIMITS.coordinate)) throw new HttpError(400, `${field}: a point is out of range.`);
  return [round(x), round(y)];
}

/** Checks and tidies a map document sent by the admin. Throws HttpError(400) on anything wrong. */
export function cleanMap(input) {
  if (!input || typeof input !== 'object') throw new HttpError(400, 'Send the map as a JSON object.');
  const out = emptyMap();
  out.rev = Number.isInteger(input.rev) && input.rev >= 0 ? input.rev : 0;
  out.autoRivers = input.autoRivers !== false;

  const themes = Array.isArray(input.themes) ? input.themes : [];
  if (themes.length > MAP_LIMITS.themes) throw new HttpError(400, `At most ${MAP_LIMITS.themes} themes.`);
  const names = new Set();
  const ids = new Set();
  for (const t of themes) {
    const id = String(t?.id || '');
    const name = normaliseTag(t?.name);
    if (!ID_RE.test(id) || ids.has(id)) throw new HttpError(400, 'Each theme needs its own id.');
    if (!name) throw new HttpError(400, 'Each theme needs a name.');
    if (name.length > LIMITS.tagLength) throw new HttpError(400, `Theme names must be at most ${LIMITS.tagLength} characters (“${name}”).`);
    if (!TAG_RE.test(name)) throw new HttpError(400, `Theme names may use letters, numbers, spaces and hyphens (“${name}”).`);
    if (names.has(name)) throw new HttpError(400, `There are two themes called “${name}”.`);
    ids.add(id);
    names.add(name);
    out.themes.push({ id, name });
  }

  const rivers = Array.isArray(input.rivers) ? input.rivers : [];
  if (rivers.length > MAP_LIMITS.rivers) throw new HttpError(400, `At most ${MAP_LIMITS.rivers} rivers.`);
  const riverIds = new Set();
  const withRiver = new Set();
  for (const r of rivers) {
    const id = String(r?.id || '');
    const theme = String(r?.theme || '');
    if (!ID_RE.test(id) || riverIds.has(id)) throw new HttpError(400, 'Each river needs its own id.');
    if (!ids.has(theme)) throw new HttpError(400, 'Each river must belong to a theme.');
    if (withRiver.has(theme)) throw new HttpError(400, 'A theme has one river.');
    const pts = Array.isArray(r.points) ? r.points : [];
    if (pts.length < 2 || pts.length > MAP_LIMITS.riverPoints) throw new HttpError(400, `A river has 2 to ${MAP_LIMITS.riverPoints} points.`);
    riverIds.add(id);
    withRiver.add(theme);
    out.rivers.push({ id, theme, points: pts.map((p) => point(p, 'rivers')) });
  }

  const positions = input.positions && typeof input.positions === 'object' && !Array.isArray(input.positions) ? input.positions : {};
  const entries = Object.entries(positions);
  if (entries.length > MAP_LIMITS.positions) throw new HttpError(400, `At most ${MAP_LIMITS.positions} placed pieces.`);
  for (const [id, p] of entries) {
    if (!ARTICLE_RE.test(id)) throw new HttpError(400, 'Placed pieces are named by their id.');
    out.positions[id] = point(p, 'positions');
  }
  if (JSON.stringify(out).length > MAP_LIMITS.bytes) throw new HttpError(400, 'The map is too large to save.');
  return out;
}

function parse(text) {
  try {
    return { ...emptyMap(), ...JSON.parse(text) };
  } catch {
    return emptyMap();
  }
}

export async function getMap(db) {
  const row = await db.prepare("SELECT value FROM meta WHERE key = 'map'").first();
  return row ? parse(row.value) : emptyMap();
}

/**
 * Saves the admin's map. `doc.rev` must be the rev it was loaded at, so two
 * admin tabs can't overwrite each other's work. A renamed theme renames the tag
 * on every piece (and proposed edit) that had it.
 */
export async function saveMap(db, input) {
  const next = cleanMap(input);
  const current = await getMap(db);
  if (next.rev !== current.rev) throw new HttpError(409, 'The map was changed somewhere else since you opened it. Reload and try again.');
  const renames = [];
  for (const t of next.themes) {
    const before = current.themes.find((c) => c.id === t.id);
    if (before && before.name !== t.name) renames.push([before.name, t.name]);
  }
  next.rev = current.rev + 1;
  next.updated = today();
  const stmts = [db.prepare("INSERT INTO meta (key, value) VALUES ('map', ?1) ON CONFLICT (key) DO UPDATE SET value = ?1").bind(JSON.stringify(next))];
  for (const table of ['articles', 'revisions']) {
    const idCol = table === 'articles' ? 'id' : 'article_id';
    for (const [from, to] of renames) {
      const { results } = await db.prepare(`SELECT ${idCol} AS id, tags FROM ${table} WHERE tags LIKE ?`).bind(`%${JSON.stringify(from)}%`).all();
      for (const row of results) {
        let tags;
        try {
          tags = JSON.parse(row.tags);
        } catch {
          continue;
        }
        if (!Array.isArray(tags) || !tags.includes(from)) continue;
        const renamed = [...new Set(tags.map((tag) => (tag === from ? to : tag)))];
        stmts.push(db.prepare(`UPDATE ${table} SET tags = ? WHERE ${idCol} = ?`).bind(JSON.stringify(renamed), row.id));
      }
    }
  }
  await db.batch(stmts);
  return next;
}
