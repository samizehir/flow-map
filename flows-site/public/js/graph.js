// Pure graph logic: no DOM, so it can be unit-tested in Node.

import { CONNECTION_KINDS, isDirected, normaliseKind } from './connections.js';

/**
 * Indexes articles, connections (flows) and references. Connections pointing at
 * unknown articles, and self-loops, are dropped; so are references no listed
 * article cites. A critique, comment or building-on runs from parent to child;
 * related ideas have no direction and are listed under `related` on both sides
 * (a related pair is kept once, whichever way round it was declared).
 */
export function buildIndex(articles, flows, sources = [], citations = []) {
  const byId = new Map(articles.map((a) => [a.id, a]));
  const parents = new Map();
  const children = new Map();
  const related = new Map();
  for (const a of articles) {
    parents.set(a.id, []);
    children.set(a.id, []);
    related.set(a.id, []);
  }
  const edges = [];
  const seen = new Set();
  for (const f of flows) {
    const kind = normaliseKind(f.kind);
    const directed = isDirected(kind);
    const key = `${f.source}>${f.target}`;
    const pair = directed ? key : [f.source, f.target].sort().join('~');
    if (!byId.has(f.source) || !byId.has(f.target) || f.source === f.target || seen.has(key) || seen.has(pair)) continue;
    seen.add(key);
    seen.add(pair);
    const note = f.note || null;
    if (directed) {
      parents.get(f.target).push({ id: f.source, note, kind });
      children.get(f.source).push({ id: f.target, note, kind });
    } else {
      related.get(f.target).push({ id: f.source, note, kind });
      related.get(f.source).push({ id: f.target, note, kind });
    }
    edges.push({ source: f.source, target: f.target, note, key, kind, directed });
  }
  // The reference sub-layer: sources, each knowing which articles cite it.
  const cited = new Map(articles.map((a) => [a.id, []]));
  const allSources = new Map(sources.map((src) => [src.id, { ...src, citedBy: [] }]));
  for (const c of [...citations].sort((a, b) => a.n - b.n)) {
    const src = allSources.get(c.source);
    if (!src || !byId.has(c.article) || src.citedBy.includes(c.article)) continue;
    src.citedBy.push(c.article);
    cited.get(c.article).push({ source: c.source, n: c.n });
  }
  const sourcesById = new Map([...allSources].filter(([, src]) => src.citedBy.length));
  return { byId, parents, children, related, edges, sources: sourcesById, citations: cited };
}

/**
 * The pieces connected to this one, both ways: those that respond to it and
 * those it responds to. Grouped by kind, in the order of CONNECTION_KINDS.
 */
export function readOnEntries(id, index) {
  const entries = [];
  const add = (list, direction) => {
    for (const c of list || []) {
      const piece = index.byId.get(c.id);
      if (piece) entries.push({ id: c.id, kind: c.kind, note: c.note, direction, piece });
    }
  };
  add(index.children.get(id), 'response'); // they critique, comment on or build on this piece
  add(index.parents.get(id), 'responds'); // this piece critiques, comments on or builds on them
  add(index.related?.get(id), 'related');
  const rank = (e) => CONNECTION_KINDS.indexOf(e.kind) * 3 + ['response', 'responds', 'related'].indexOf(e.direction);
  return entries.sort((a, b) => rank(a) - rank(b) || a.piece.title.localeCompare(b.piece.title));
}

/** Every piece joined to this one, whatever the kind of connection. */
export const neighbours = (index, id) => [...(index.parents.get(id) || []), ...(index.children.get(id) || []), ...(index.related?.get(id) || [])];

/**
 * Where to draw each reference mark, given the drawn article positions
 * (Map id -> { x, y, r, labelLeft, labelW }). In the plateau layer each entry
 * also has rimAt(angle) (the cliff's distance from the centre in that direction)
 * and ringAt(angle) (where its villages sit), and noLabel (titles sit inside). A reference cited by one article
 * fans out beside it, in the widest free angle (away from its ties, its title
 * and any shared references); one cited by several sits between them. Marks
 * keep clear of article circles, titles and each other where they can.
 * Returns Map sourceId -> { x, y }.
 */
export function placeSources(index, pos, { distance = 20, spacing = 13, ringGap = 12, markRadius = () => 0 } = {}) {
  const out = new Map();
  const nodes = [...pos.values()];
  // `extra`: how far this mark spreads beyond a small one (a big village needs more room).
  const clear = (x, y, extra = 0) => {
    for (const p of nodes) {
      const limit = (p.rimAt ? p.rimAt(Math.atan2(y - p.y, x - p.x)) + 7 : p.r + 9) + extra;
      if (Math.hypot(x - p.x, y - p.y) < limit) return false;
      if (p.labelW) {
        const x0 = p.labelLeft ? p.x - p.r - 5 - p.labelW : p.x + p.r + 5;
        if (x > x0 - 6 && x < x0 + p.labelW + 6 && Math.abs(y - p.y) < 14) return false;
      }
    }
    for (const q of out.values()) if (Math.hypot(x - q.x, y - q.y) < 10 + extra + (q.extra || 0)) return false;
    return true;
  };

  // Shared references: near the middle of their citers, at the first free spot
  // circling out from there (the starting angle comes from the id, so it is stable).
  for (const [id, src] of index.sources) {
    const citers = src.citedBy.filter((a) => pos.has(a));
    if (citers.length < 2) continue;
    let cx = 0;
    let cy = 0;
    for (const a of citers) {
      cx += pos.get(a).x;
      cy += pos.get(a).y;
    }
    cx /= citers.length;
    cy /= citers.length;
    const start = (hash32(id) / 2 ** 32) * Math.PI * 2;
    const extra = markRadius(src);
    let spot = { x: cx + Math.cos(start) * 16, y: cy + Math.sin(start) * 16 };
    search: for (const radius of [16, 28, 40, 54, 70]) {
      for (let i = 0; i < 12; i++) {
        const a = start + (i * Math.PI) / 6;
        const x = cx + Math.cos(a) * radius;
        const y = cy + Math.sin(a) * radius;
        if (clear(x, y, extra)) {
          spot = { x, y };
          break search;
        }
      }
    }
    out.set(id, { ...spot, extra });
  }

  const TAU = Math.PI * 2;
  for (const [articleId, list] of index.citations) {
    const p = pos.get(articleId);
    if (!p) continue;
    const own = list.map((c) => c.source).filter((sid) => index.sources.get(sid)?.citedBy.filter((a) => pos.has(a)).length === 1);
    if (!own.length) continue;
    // The title occupies a wedge on its side; ties and shared marks occupy their directions.
    const side = p.labelLeft ? Math.PI : 0;
    const taken = p.noLabel ? [] : [side - 0.55, side, side + 0.55];
    for (const { id } of neighbours(index, articleId)) {
      const q = pos.get(id);
      if (q) taken.push(Math.atan2(q.y - p.y, q.x - p.x));
    }
    for (const { source } of list) {
      const q = out.get(source);
      if (q) taken.push(Math.atan2(q.y - p.y, q.x - p.x));
    }
    const sorted = taken.map((a) => ((a % TAU) + TAU) % TAU).sort((a, b) => a - b);
    // Nothing around it at all: start the fan due south-west (a stable, arbitrary choice).
    let gapStart = sorted.length ? sorted[sorted.length - 1] : Math.PI * 0.25;
    let gapSize = sorted.length ? sorted[0] + TAU - gapStart : TAU;
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] - sorted[i - 1] > gapSize) {
        gapStart = sorted[i - 1];
        gapSize = sorted[i] - sorted[i - 1];
      }
    }
    const middle = gapStart + gapSize / 2;
    const usable = Math.min(gapSize * 0.8, Math.PI * 1.4);
    for (let placed = 0, ring = 0; placed < own.length; ring++) {
      const radius = p.r + distance + ring * ringGap;
      const fits = Math.max(1, Math.floor((usable * radius) / spacing) + 1);
      const count = Math.min(fits, own.length - placed);
      const step = spacing / radius;
      for (let j = 0; j < count; j++) {
        const a = middle + (j - (count - 1) / 2) * step;
        // Step outward if something is already there.
        let spot = null;
        const base = p.ringAt ? p.ringAt(a) + ring * ringGap : radius;
        for (let extra = 0; extra <= 2 && !spot; extra++) {
          const x = p.x + Math.cos(a) * (base + extra * ringGap);
          const y = p.y + Math.sin(a) * (base + extra * ringGap);
          if (clear(x, y) || extra === 2) spot = { x, y };
        }
        out.set(own[placed + j], spot);
      }
      placed += count;
    }
  }
  return out;
}

export const degree = (index, id) => neighbours(index, id).length;
export const nodeRadius = (deg) => 7 + 2.5 * Math.sqrt(deg);

/**
 * Everything upstream ('up') or downstream ('down') of an article, followed
 * transitively. Breadth-first with a visited set, so cycles terminate.
 * Returns { distance: Map(id -> steps), loops: whether the walk came back to the start }.
 * The start article itself is never included.
 */
export function lineage(index, id, direction) {
  const next = direction === 'up' ? index.parents : index.children;
  const distance = new Map();
  const visited = new Set([id]);
  const queue = [id];
  let loops = false;
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    const steps = current === id ? 0 : distance.get(current);
    for (const { id: n } of next.get(current) || []) {
      if (n === id) loops = true;
      if (visited.has(n)) continue;
      visited.add(n);
      distance.set(n, steps + 1);
      queue.push(n);
    }
  }
  return { distance, loops };
}

/**
 * The highlight for a selected article: its ancestors and descendants, and
 * which edges carry ideas toward it (upstream) or away from it (downstream).
 * In a cycle an article or edge can be both. Related ideas sit to one side.
 */
export function highlightFor(index, id) {
  const up = lineage(index, id, 'up');
  const down = lineage(index, id, 'down');
  const upSet = new Set(up.distance.keys());
  const downSet = new Set(down.distance.keys());
  const upEdges = new Set();
  const downEdges = new Set();
  // Related ideas: joined to the selected piece directly, with no lineage of their own.
  const relatedSet = new Set((index.related?.get(id) || []).map((r) => r.id));
  const relatedEdges = new Set();
  for (const e of index.edges) {
    if (!e.directed) {
      if (e.source === id || e.target === id) relatedEdges.add(e.key);
      continue;
    }
    if (upSet.has(e.source) && (e.target === id || upSet.has(e.target))) upEdges.add(e.key);
    if (downSet.has(e.target) && (e.source === id || downSet.has(e.source))) downEdges.add(e.key);
  }
  return {
    selected: id,
    up: upSet,
    down: downSet,
    related: relatedSet,
    upEdges,
    downEdges,
    relatedEdges,
    upDistance: up.distance,
    downDistance: down.distance,
    loops: up.loops,
  };
}

const jaccard = (a, b) => {
  if (!a.size && !b.size) return 0;
  let shared = 0;
  const [small, large] = a.size < b.size ? [a, b] : [b, a];
  for (const x of small) if (large.has(x)) shared++;
  return shared / (a.size + b.size - shared);
};

/**
 * Similarity springs: for pairs not already joined by a flow,
 *   s = 0.6 · Jaccard(neighbours) + 0.4 · Jaccard(tags),
 * kept when s > threshold. Only pairs that share a neighbour or a tag can
 * score above zero, so only those are compared.
 */
export function similarityPairs(index, { threshold = 0.15 } = {}) {
  const near = new Map();
  const tags = new Map();
  const byTag = new Map();
  for (const [id, a] of index.byId) {
    near.set(id, new Set(neighbours(index, id).map((x) => x.id)));
    const t = new Set(a.tags || []);
    tags.set(id, t);
    for (const tag of t) {
      if (!byTag.has(tag)) byTag.set(tag, []);
      byTag.get(tag).push(id);
    }
  }
  const pairs = [];
  for (const id of [...index.byId.keys()].sort()) {
    const candidates = new Set();
    for (const tag of tags.get(id)) for (const other of byTag.get(tag)) candidates.add(other);
    for (const n of near.get(id)) for (const other of near.get(n)) candidates.add(other);
    for (const other of [...candidates].sort()) {
      if (other <= id || near.get(id).has(other)) continue;
      const s = 0.6 * jaccard(near.get(id), near.get(other)) + 0.4 * jaccard(tags.get(id), tags.get(other));
      if (s > threshold) pairs.push({ source: id, target: other, s });
    }
  }
  return pairs;
}

/** 32-bit FNV-1a hash. */
export function hash32(str, seed = 0x811c9dc5) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Deterministic starting position from an article id, so the map is the same on every visit. */
export function seedPosition(id, count) {
  const angle = (hash32(id) / 2 ** 32) * Math.PI * 2;
  const radius = (40 + 34 * Math.sqrt(count)) * Math.sqrt(hash32(id, 0x9e3779b9) / 2 ** 32);
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}

/** Small seeded PRNG (mulberry32) for the simulation's random source. */
export function seededRandom(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Accent- and case-insensitive text for search. */
export const fold = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** Search by title, pen name, tag or mark. Title-prefix matches rank first. */
export function search(articles, query, limit = 8) {
  const q = fold(query).trim().replace(/^◆/, '');
  if (!q) return [];
  const scored = [];
  for (const a of articles) {
    // A translated piece is found by its title in either language, and its tags too.
    const titles = [a.title, a.original_title].filter(Boolean).map(fold);
    let score = -1;
    if (titles.some((title) => title.startsWith(q))) score = 0;
    else if (titles.some((title) => title.includes(q))) score = 1;
    else if (fold(a.pen_name).includes(q)) score = 2;
    else if ([...(a.tags || []), ...(a.tag_labels || [])].some((t) => fold(t).includes(q))) score = 3;
    else if (a.signature && fold(a.signature).startsWith(q)) score = 4;
    if (score >= 0) scored.push({ a, score });
  }
  scored.sort((x, y) => x.score - y.score || x.a.title.localeCompare(y.a.title));
  return scored.slice(0, limit).map((x) => x.a);
}

/** An author is a pen name plus (optional) mark: two "Wren"s with different marks are different people. */
export const authorKey = (a) => `${a.pen_name}\u0000${a.signature || ''}`;

/** Tags and authors with counts, most frequent first, for the filter chips. */
export function facets(articles) {
  const tags = new Map();
  const authors = new Map();
  for (const a of articles) {
    for (const t of a.tags || []) tags.set(t, (tags.get(t) || 0) + 1);
    const key = authorKey(a);
    const entry = authors.get(key) || { key, pen_name: a.pen_name, signature: a.signature, count: 0 };
    entry.count++;
    authors.set(key, entry);
  }
  return {
    tags: [...tags].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag)),
    authors: [...authors.values()].sort((a, b) => b.count - a.count || a.pen_name.localeCompare(b.pen_name)),
  };
}
