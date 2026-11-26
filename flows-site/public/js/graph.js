// Pure graph logic: no DOM, so it can be unit-tested in Node.

/** Indexes articles and flows. Flows pointing at unknown articles, and self-loops, are dropped. */
export function buildIndex(articles, flows) {
  const byId = new Map(articles.map((a) => [a.id, a]));
  const parents = new Map();
  const children = new Map();
  for (const a of articles) {
    parents.set(a.id, []);
    children.set(a.id, []);
  }
  const edges = [];
  const seen = new Set();
  for (const f of flows) {
    const key = `${f.source}>${f.target}`;
    if (!byId.has(f.source) || !byId.has(f.target) || f.source === f.target || seen.has(key)) continue;
    seen.add(key);
    parents.get(f.target).push({ id: f.source, note: f.note || null });
    children.get(f.source).push({ id: f.target, note: f.note || null });
    edges.push({ source: f.source, target: f.target, note: f.note || null, key });
  }
  return { byId, parents, children, edges };
}

export const degree = (index, id) => (index.parents.get(id)?.length || 0) + (index.children.get(id)?.length || 0);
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
 * In a cycle an article or edge can be both.
 */
export function highlightFor(index, id) {
  const up = lineage(index, id, 'up');
  const down = lineage(index, id, 'down');
  const upSet = new Set(up.distance.keys());
  const downSet = new Set(down.distance.keys());
  const upEdges = new Set();
  const downEdges = new Set();
  for (const e of index.edges) {
    if (upSet.has(e.source) && (e.target === id || upSet.has(e.target))) upEdges.add(e.key);
    if (downSet.has(e.target) && (e.source === id || downSet.has(e.source))) downEdges.add(e.key);
  }
  return { selected: id, up: upSet, down: downSet, upEdges, downEdges, upDistance: up.distance, downDistance: down.distance, loops: up.loops };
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
  const neighbours = new Map();
  const tags = new Map();
  const byTag = new Map();
  for (const [id, a] of index.byId) {
    neighbours.set(id, new Set([...index.parents.get(id), ...index.children.get(id)].map((x) => x.id)));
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
    for (const n of neighbours.get(id)) for (const other of neighbours.get(n)) candidates.add(other);
    for (const other of [...candidates].sort()) {
      if (other <= id || neighbours.get(id).has(other)) continue;
      const s = 0.6 * jaccard(neighbours.get(id), neighbours.get(other)) + 0.4 * jaccard(tags.get(id), tags.get(other));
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
    const title = fold(a.title);
    let score = -1;
    if (title.startsWith(q)) score = 0;
    else if (title.includes(q)) score = 1;
    else if (fold(a.pen_name).includes(q)) score = 2;
    else if ((a.tags || []).some((t) => fold(t).includes(q))) score = 3;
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
