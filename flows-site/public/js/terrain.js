// The plateau layer's landscape, as plain geometry (no DOM, so it is unit-tested).
//
//   article   -> a plateau: a sprawling high grassland with grazing animals,
//                nestled among the mountains that crowd up around its edge
//   reference -> a village of a few houses, in the valley at the plateau's foot
//   flow      -> a footpath winding along the valley floor between plateaus
//   rivers    -> run along the long continuous valleys between the plateaus,
//                from one edge of the map to the other, never up on a plateau;
//                footpaths cross them on little bridges
//   the gaps  -> mountain ranges, thinning out past the edge of the map
//
// Every random choice is seeded from ids or grid cells, so the same map always
// grows the same landscape.

import { hash32, seededRandom } from './graph.js';

const TAU = Math.PI * 2;
export const CURVE = 0.13; // must match map.js: paths follow the same gentle bow as the network's ties

export const PLATEAU = {
  base: 20, // radius of a plateau with no words (a piece that only links elsewhere), in map units
  perRootWord: 1.1, // ... grows with the square root of its word count: 150 words is 33, 2,500 is 75
  max: 110,
  min: 14,
};

// ---------------------------------------------------------------- plateaus

/** The radius a piece of this many words would like, given room. */
export const wantedRadius = (words) => Math.min(PLATEAU.max, PLATEAU.base + PLATEAU.perRootWord * Math.sqrt(Math.max(0, words || 0)));

/**
 * The room a piece needs around it in the layout, so its plateau can reach its
 * wanted size: two neighbours at least room(a) + room(b) apart can both be full size.
 */
export const plateauRoom = (words) => wantedRadius(words) / 0.72;

/**
 * Radius for each plateau (nodes: { id, x, y, words }): bigger for longer pieces,
 * never touching a neighbour. Where two plateaus are too close for both to be
 * full size, they share the gap in proportion to the size each wants.
 * With outlines reaching 1.28R, R(a) + R(b) <= 0.72 d keeps a clear gap.
 */
export function plateauRadii(nodes) {
  const out = new Map();
  const wanted = new Map(nodes.map((n) => [n.id, wantedRadius(n.words)]));
  for (const a of nodes) {
    const wa = wanted.get(a.id);
    let r = wa;
    for (const b of nodes) {
      if (a === b) continue;
      const wb = wanted.get(b.id);
      r = Math.min(r, Math.hypot(a.x - b.x, a.y - b.y) * 0.72 * (wa / (wa + wb)));
    }
    out.set(a.id, Math.max(PLATEAU.min, r));
  }
  return out;
}

/**
 * A sprawling outline: a circle of radius R pushed in and out by three seeded
 * waves. radiusAt(angle) stays within 0.72R..1.28R, so with neighbouring radii
 * summing to at most 0.72 of the gap between them, plateaus never meet.
 */
export function plateauShape(id, R) {
  const rnd = seededRandom(hash32(id, 0x5bd1e995));
  const waves = [
    { k: 2, amp: 0.06 + rnd() * 0.08 },
    { k: 3, amp: 0.03 + rnd() * 0.06 },
    { k: 5, amp: 0.01 + rnd() * 0.04 },
  ].map((w) => ({ ...w, phase: rnd() * TAU }));
  const radiusAt = (angle) => R * (1 + waves.reduce((s, w) => s + w.amp * Math.sin(w.k * angle + w.phase), 0));
  const outline = Array.from({ length: 40 }, (_, i) => {
    const a = (i / 40) * TAU;
    const r = radiusAt(a);
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  });
  // Lighter patches of grass.
  const patches = Array.from({ length: 2 + Math.floor(rnd() * 3) }, () => {
    const a = rnd() * TAU;
    const d = rnd() * 0.45 * R;
    const pr = (0.16 + rnd() * 0.14) * R;
    return blob(Math.cos(a) * d, Math.sin(a) * d, pr, rnd);
  });
  return { R, radiusAt, outline, patches };
}

function blob(cx, cy, r, rnd) {
  const phase = rnd() * TAU;
  const amp = 0.12 + rnd() * 0.1;
  return Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * TAU;
    const rr = r * (1 + amp * Math.sin(3 * a + phase));
    return { x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr * 0.75 };
  });
}

/** Distance from a point to a plateau's rim (negative inside). */
export function rimDistance(p, x, y) {
  const angle = Math.atan2(y - p.y, x - p.x);
  return Math.hypot(x - p.x, y - p.y) - p.shape.radiusAt(angle);
}

/**
 * Grazing animals: a few sheep and cows on the upper half and the sides (the
 * lower edge is where mountains in front lean in), off the name banner and
 * apart from each other.
 */
export function herd(id, R) {
  const rnd = seededRandom(hash32(id, 0x27d4eb2f));
  const count = Math.max(2, Math.min(7, Math.round(R / 11)));
  const out = [];
  for (let tries = 0; out.length < count && tries < 300; tries++) {
    const a = rnd() * TAU;
    const d = (0.12 + rnd() * 0.5) * R;
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d;
    if (y > 0.1 * R && !(Math.abs(x) > 0.42 * R && y < 0.34 * R)) continue; // the banner and the lower edge
    if (out.some((o) => Math.hypot(o.x - x, o.y - y) < 9)) continue;
    const roll = rnd();
    out.push({ x, y, kind: roll < 0.55 ? 'sheep' : roll < 0.82 ? 'cow' : 'goat', flip: rnd() < 0.5, delay: rnd() * 6 });
  }
  return out.sort((a, b) => a.y - b.y);
}

// ---------------------------------------------------------------- footpaths

export function control(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return { x: (a.x + b.x) / 2 - dy * CURVE, y: (a.y + b.y) / 2 + dx * CURVE };
}

const quad = (a, c, b, t) => ({
  x: (1 - t) * (1 - t) * a.x + 2 * (1 - t) * t * c.x + t * t * b.x,
  y: (1 - t) * (1 - t) * a.y + 2 * (1 - t) * t * c.y + t * t * b.y,
});
const quadTangent = (a, c, b, t) => {
  const x = 2 * (1 - t) * (c.x - a.x) + 2 * t * (b.x - c.x);
  const y = 2 * (1 - t) * (c.y - a.y) + 2 * t * (b.y - c.y);
  const l = Math.hypot(x, y) || 1;
  return { x: x / l, y: y / l };
};

/**
 * A footpath from rim to rim along the flow's gentle curve, wandering a little
 * from side to side as paths do. a, b: { id, x, y, shape }. Returns points.
 */
export function trailPoints(a, b, { samples = 30, meander = 6 } = {}) {
  const c = control(a, b);
  let t0 = 0;
  while (t0 < 0.48) {
    const p = quad(a, c, b, t0);
    if (rimDistance(a, p.x, p.y) > 1) break;
    t0 += 0.005;
  }
  let t1 = 1;
  while (t1 > 0.52) {
    const p = quad(a, c, b, t1);
    if (rimDistance(b, p.x, p.y) > 1) break;
    t1 -= 0.005;
  }
  const rnd = seededRandom(hash32(`${a.id}>${b.id}`, 0x165667b1));
  const phase = rnd() * TAU;
  const length = Math.hypot(b.x - a.x, b.y - a.y) * (t1 - t0);
  const waves = length > 150 ? 2 : 1;
  const amp = Math.min(meander, length * 0.05);
  return Array.from({ length: samples + 1 }, (_, i) => {
    const u = i / samples;
    const t = t0 + (t1 - t0) * u;
    const p = quad(a, c, b, t);
    const tan = quadTangent(a, c, b, t);
    const off = amp * Math.sin(Math.PI * waves * u * 2 + phase) * Math.sin(Math.PI * u);
    return { x: p.x - tan.y * off, y: p.y + tan.x * off };
  });
}

// ---------------------------------------------------------------- rivers

export const RIVER = {
  clearance: 16, // the closest a river may come to a plateau's rim, or to a village
  edge: 150, // how far past the outer plateaus a river begins and ends
};

/** A small binary heap keyed on cost, for the route search. */
function heap() {
  const items = [];
  return {
    get size() {
      return items.length;
    },
    push(key, value) {
      items.push([key, value]);
      let i = items.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (items[p][0] <= items[i][0]) break;
        [items[p], items[i]] = [items[i], items[p]];
        i = p;
      }
    },
    pop() {
      const top = items[0];
      const last = items.pop();
      if (items.length) {
        items[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1;
          const r = l + 1;
          let m = i;
          if (l < items.length && items[l][0] < items[m][0]) m = l;
          if (r < items.length && items[r][0] < items[m][0]) m = r;
          if (m === i) break;
          [items[m], items[i]] = [items[i], items[m]];
          i = m;
        }
      }
      return top;
    },
  };
}

/**
 * Rivers follow the long, continuous valleys between the plateaus. Each is the
 * cheapest course across the map (the short way, from one edge to the other)
 * over a grid where the cost falls the further a cell is from every plateau
 * and village, and cells too close to them cannot be crossed at all. So a river
 * keeps to the middle of the valleys and never runs up onto a plateau. Further
 * rivers are pushed away from earlier ones, into other valleys.
 *
 *   plateaus: [{ x, y, shape }]    villages: [{ x, y }]
 * Returns [{ points, widths }]: centrelines from source to mouth, and the
 * width at each point (a spring at the source, widening downstream).
 */
export function routeRivers({ plateaus, villages = [], count = null }) {
  if (plateaus.length < 3) return [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of plateaus) {
    const R = p.shape.R * 1.3;
    minX = Math.min(minX, p.x - R);
    maxX = Math.max(maxX, p.x + R);
    minY = Math.min(minY, p.y - R);
    maxY = Math.max(maxY, p.y + R);
  }
  const across = maxX - minX >= maxY - minY ? 'y' : 'x'; // rivers cross the map the short way
  const pad = RIVER.edge;
  const x0 = minX - pad;
  const y0 = minY - pad;
  const W = maxX - minX + pad * 2;
  const H = maxY - minY + pad * 2;
  const cell = Math.max(9, Math.sqrt((W * H) / 12000));
  const cols = Math.ceil(W / cell);
  const rows = Math.ceil(H / cell);
  const at = (i, j) => ({ x: x0 + (i + 0.5) * cell, y: y0 + (j + 0.5) * cell });

  // Clearance of every cell from the nearest plateau rim or village.
  const clearance = new Float32Array(cols * rows);
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const { x, y } = at(i, j);
      let c = Infinity;
      for (const p of plateaus) c = Math.min(c, rimDistance(p, x, y));
      for (const v of villages) c = Math.min(c, Math.hypot(x - v.x, y - v.y) - (v.r ?? 6) - 6);
      clearance[i * rows + j] = c;
    }
  // Valley floors are cheapest. Country outside the cluster of plateaus costs
  // more the further out it is, so rivers thread between the plateaus instead
  // of skirting round the map.
  const hull = convexHull(plateaus.map((p) => ({ x: p.x, y: p.y })));
  const outside = new Float32Array(cols * rows);
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const { x, y } = at(i, j);
      outside[i * rows + j] = distanceOutside(hull, x, y);
    }
  const cellCost = (k) => {
    const c = clearance[k];
    if (c < RIVER.clearance) return Infinity;
    return 1 + 50 / Math.min(c, 60) + (outside[k] > 0 ? 1.2 + outside[k] * 0.05 : 0);
  };

  // Rivers enter and leave across the middle part of the map, not its corners.
  const spanStart = across === 'y' ? Math.floor(((minX - x0) / W) * cols) : Math.floor(((minY - y0) / H) * rows);
  const spanEnd = across === 'y' ? Math.ceil(((maxX - x0) / W) * cols) : Math.ceil(((maxY - y0) / H) * rows);
  const wanted = count ?? Math.max(1, Math.min(3, Math.floor(plateaus.length / 5)));
  const penalty = new Float32Array(cols * rows);
  const rivers = [];
  const steps = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
  ];

  for (let r = 0; r < wanted; r++) {
    const dist = new Float64Array(cols * rows).fill(Infinity);
    const from = new Int32Array(cols * rows).fill(-1);
    const open = heap();
    const isSource = (i, j) => (across === 'y' ? j === 0 && i >= spanStart && i < spanEnd : i === 0 && j >= spanStart && j < spanEnd);
    const isMouth = (i, j) => (across === 'y' ? j === rows - 1 && i >= spanStart && i < spanEnd : i === cols - 1 && j >= spanStart && j < spanEnd);
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++)
        if (isSource(i, j) && cellCost(i * rows + j) < Infinity) {
          dist[i * rows + j] = 0;
          open.push(0, i * rows + j);
        }
    let end = -1;
    while (open.size) {
      const [d, k] = open.pop();
      if (d > dist[k]) continue;
      const i = Math.floor(k / rows);
      const j = k % rows;
      if (isMouth(i, j)) {
        end = k;
        break;
      }
      for (const [di, dj, len] of steps) {
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= cols || nj >= rows) continue;
        const nk = ni * rows + nj;
        const c = cellCost(nk);
        if (c === Infinity) continue;
        const nd = d + (c + penalty[nk]) * len;
        if (nd < dist[nk]) {
          dist[nk] = nd;
          from[nk] = k;
          open.push(nd, nk);
        }
      }
    }
    if (end < 0) break;
    const cells = [];
    for (let k = end; k >= 0; k = from[k]) cells.push(at(Math.floor(k / rows), k % rows));
    cells.reverse();
    const points = meander(smooth(cells), (x, y) => {
      let c = Infinity;
      for (const p of plateaus) c = Math.min(c, rimDistance(p, x, y));
      for (const v of villages) c = Math.min(c, Math.hypot(x - v.x, y - v.y) - (v.r ?? 6) - 6);
      return c;
    }, hash32(`river${r}`, 0x51ed270b));
    // A second river must find a valley of its own, not shadow the first.
    if (rivers.some((prev) => points.filter((p) => prev.points.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 70)).length > points.length * 0.3)) break;
    rivers.push({ points, widths: points.map((_, i) => 2.6 + 5 * (i / Math.max(1, points.length - 1)) ** 0.7) });
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        const { x, y } = at(i, j);
        if (cells.some((q) => Math.hypot(q.x - x, q.y - y) < 110)) penalty[i * rows + j] += 6;
      }
  }
  return rivers;
}

/** The convex hull of points (monotone chain), counter-clockwise. */
function convexHull(points) {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (const p of [...pts].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** How far a point lies outside a convex polygon (0 inside). */
function distanceOutside(hull, x, y) {
  if (hull.length < 3) return 0;
  let inside = true;
  let best = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    if (ex * (y - a.y) - ey * (x - a.x) < 0) inside = false;
    const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (y - a.y) * ey) / (ex * ex + ey * ey || 1)));
    best = Math.min(best, Math.hypot(x - (a.x + t * ex), y - (a.y + t * ey)));
  }
  return inside ? 0 : best;
}

/**
 * Lazy bends: swing the course from side to side, widely where the valley is
 * open and gently where it is tight, so a bend never carries it nearer a plateau
 * than half the room it had.
 */
function meander(points, clearanceAt, seed) {
  const rnd = seededRandom(seed);
  const phase = rnd() * TAU;
  const wave = 34 + rnd() * 14;
  const n = points.length - 1;
  let along = 0;
  const out = points.map((p, i) => {
    if (i) along += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(n, i + 1)];
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const room = Math.max(0, clearanceAt(p.x, p.y) - RIVER.clearance - 6);
    const off = Math.min(16, room * 0.5) * Math.sin(along / wave + phase);
    return { x: p.x - ((b.y - a.y) / l) * off, y: p.y + ((b.x - a.x) / l) * off };
  });
  // One more pass of smoothing so the bends flow into each other.
  return smooth(out, 1);
}

/** Chaikin's corner cutting, then even spacing: grid steps become a natural, winding course. */
function smooth(points, passes = 3) {
  let pts = points;
  for (let n = 0; n < passes; n++) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  const out = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = out[out.length - 1];
    const b = pts[i];
    carry += Math.hypot(b.x - a.x, b.y - a.y);
    if (carry >= 8 || i === pts.length - 1) {
      out.push(b);
      carry = 0;
    }
  }
  return out;
}

/** The river as a filled ribbon: both banks, following its changing width. */
export function riverOutline(river) {
  const { points, widths } = river;
  const n = points.length - 1;
  const left = [];
  const right = [];
  points.forEach((p, i) => {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(n, i + 1)];
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / l;
    const ny = (b.x - a.x) / l;
    left.push({ x: p.x + (nx * widths[i]) / 2, y: p.y + (ny * widths[i]) / 2 });
    right.push({ x: p.x - (nx * widths[i]) / 2, y: p.y - (ny * widths[i]) / 2 });
  });
  return [...left, ...right.reverse()];
}

/** The nearest point to (x, y) on a polyline [{x, y}]: { x, y, d } (d = distance). */
export function nearestOnPath(points, x, y) {
  let best = { x: points[0].x, y: points[0].y, d: Math.hypot(points[0].x - x, points[0].y - y) };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2));
    const px = a.x + dx * t;
    const py = a.y + dy * t;
    const d = Math.hypot(px - x, py - y);
    if (d < best.d) best = { x: px, y: py, d };
  }
  return best;
}

/** Keeps the points of a hand-drawn line that matter (Ramer–Douglas–Peucker). */
export function simplifyPath(points, tolerance = 2.5) {
  if (points.length < 3) return points.slice();
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [[0, points.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const a = points[i];
    const b = points[j];
    let far = -1;
    let farD = tolerance;
    for (let k = i + 1; k < j; k++) {
      const d = nearestOnPath([a, b], points[k].x, points[k].y).d;
      if (d > farD) {
        farD = d;
        far = k;
      }
    }
    if (far > 0) {
      keep[far] = 1;
      stack.push([i, far], [far, j]);
    }
  }
  return points.filter((_, k) => keep[k]);
}

/**
 * A river the admin painted: the stroke simplified, smoothed (Chaikin) and
 * resampled every few units, widening gently from source to mouth like the
 * map's own rivers. points: [{x, y}] in drawn coordinates. Returns { points, widths }.
 */
export function paintedRiver(points, { step = 6, from = 3.2, to = 8.5 } = {}) {
  let pts = simplifyPath(points, 2.5);
  for (let round = 0; round < 3 && pts.length > 2; round++) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  // Even spacing, so the bank, the ripples and the bridges look the same along the whole river.
  const out = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    let t = step - carry;
    while (t <= len) {
      out.push({ x: a.x + ((b.x - a.x) * t) / len, y: a.y + ((b.y - a.y) * t) / len });
      t += step;
    }
    carry = len - (t - step);
  }
  const last = pts[pts.length - 1];
  if (Math.hypot(out[out.length - 1].x - last.x, out[out.length - 1].y - last.y) > step * 0.4) out.push(last);
  const n = Math.max(1, out.length - 1);
  return { points: out, widths: out.map((_, i) => from + (to - from) * (i / n) ** 0.7) };
}

/**
 * Where footpaths meet rivers: a bridge at each crossing, laid along the path.
 * trails: [{ key, points }]; rivers: [{ points }]. Returns [{ key, x, y, angle }].
 */
export function bridges(trails, rivers) {
  const out = [];
  const cross = (p1, p2, p3, p4) => {
    const d = (p2.x - p1.x) * (p4.y - p3.y) - (p2.y - p1.y) * (p4.x - p3.x);
    if (!d) return null;
    const t = ((p3.x - p1.x) * (p4.y - p3.y) - (p3.y - p1.y) * (p4.x - p3.x)) / d;
    const u = ((p3.x - p1.x) * (p2.y - p1.y) - (p3.y - p1.y) * (p2.x - p1.x)) / d;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: p1.x + t * (p2.x - p1.x), y: p1.y + t * (p2.y - p1.y) } : null;
  };
  for (const trail of trails)
    for (const river of rivers)
      for (let i = 0; i < trail.points.length - 1; i++)
        for (let j = 0; j < river.points.length - 1; j++) {
          const hit = cross(trail.points[i], trail.points[i + 1], river.points[j], river.points[j + 1]);
          if (!hit || out.some((b) => b.key === trail.key && Math.hypot(b.x - hit.x, b.y - hit.y) < 12)) continue;
          const a = trail.points[i];
          const b = trail.points[i + 1];
          out.push({ key: trail.key, x: hit.x, y: hit.y, angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI });
        }
  return out;
}

// ---------------------------------------------------------------- villages

/** How far a village spreads: the more pieces cite its reference, the bigger it grows. */
export const villageRadius = (citers) => 6.5 * Math.sqrt(1 + 0.9 * (Math.max(1, citers) - 1));

/**
 * A village: a few small buildings around a landmark that says what kind of
 * source it is (a tower for a PDF, a windmill for a DOI, a barn for a web page).
 * Every extra piece citing the reference adds two or three buildings, and a
 * village cited by three or more pieces gets a chapel.
 */
export function villageLayout(id, kind, citers = 1) {
  const n = Math.max(1, Number(citers) || 1);
  const rnd = seededRandom(hash32(id, 0x2c1b3c6d));
  const landmark = kind === 'pdf' ? 'tower' : kind === 'doi' ? 'mill' : 'barn';
  const count = Math.min(18, 3 + Math.round(2.6 * (n - 1)) + Math.floor(rnd() * 2));
  const spread = villageRadius(n);
  const parts = [{ type: landmark, x: 0, y: 0, roof: 0, flip: rnd() < 0.5 }];
  if (n >= 3) parts.push({ type: 'chapel', x: spread * 0.55, y: -spread * 0.25, roof: 2, flip: false });
  for (let tries = 0; parts.length < count && tries < 400; tries++) {
    const a = rnd() * TAU;
    const d = (0.4 + 0.6 * Math.sqrt(rnd())) * spread;
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d * 0.7;
    if (parts.some((p) => Math.hypot(p.x - x, p.y - y) < 4.2)) continue;
    const type = rnd() < 0.2 ? 'tree' : 'house';
    parts.push({ type, x, y, roof: Math.floor(rnd() * 3), flip: rnd() < 0.5 });
  }
  return parts.sort((a, b) => a.y - b.y);
}

// ---------------------------------------------------------------- mountains

/**
 * Mountain ranges. Two sources of candidates: a ring around every plateau, so
 * the mountains crowd right up to its edge and the plateau sits nestled among
 * them; and a jittered grid for the wider gaps. A mountain is kept only where
 * its feet stay off every plateau, every valley (footpath or river) and every
 * village; one standing below a plateau may lean its peak in front of the edge.
 * Past the outer plateaus the ranges thin out and stop.
 *
 *   plateaus:  [{ x, y, shape }]
 *   valleys:   [{ points, half }]   half = half the valley's width
 *   villages:  [{ x, y }]
 * Returns [{ x, y, size, kind: 'mountain' | 'hill', snow, twin, lean, tone }], back to front.
 */
export function scatterMountains({ plateaus, valleys = [], villages = [], seed = 7 }) {
  if (!plateaus.length) return [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of plateaus) {
    const R = p.shape.R * 1.3;
    minX = Math.min(minX, p.x - R);
    maxX = Math.max(maxX, p.x + R);
    minY = Math.min(minY, p.y - R);
    maxY = Math.max(maxY, p.y + R);
  }
  // Ranges thin out from this far past the outer plateaus, and stop here.
  const FADE_FROM = 70;
  const FADE_TO = 190;
  minX -= FADE_TO;
  minY -= FADE_TO;
  maxX += FADE_TO;
  maxY += FADE_TO;
  // Keep the number of mountains reasonable on big maps.
  const area = (maxX - minX) * (maxY - minY);
  const step = Math.max(30, Math.sqrt(area / 1400));

  // Spatial buckets for valley points and villages, so each check looks only nearby.
  const B = 64;
  const buckets = new Map();
  const put = (x, y, item) => {
    const k = `${Math.floor(x / B)},${Math.floor(y / B)}`;
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(item);
  };
  for (const v of valleys) for (const p of v.points) put(p.x, p.y, { x: p.x, y: p.y, half: v.half });
  for (const v of villages) put(v.x, v.y, { x: v.x, y: v.y, half: (v.r ?? 8) + 8 });
  const nearValley = (x, y) => {
    let best = Infinity;
    const bx = Math.floor(x / B);
    const by = Math.floor(y / B);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const q of buckets.get(`${bx + i},${by + j}`) || []) best = Math.min(best, Math.hypot(x - q.x, y - q.y) - q.half);
    return best;
  };
  const nearPlateau = (x, y) => {
    let best = Infinity;
    for (const p of plateaus) best = Math.min(best, rimDistance(p, x, y));
    return best;
  };
  // A peak may lean in front of a plateau's lower edge, by up to a fifth of its radius.
  const peakClear = (x, y) => plateaus.every((p) => rimDistance(p, x, y) > (y > p.y ? -0.2 * p.shape.R : 1)) && nearValley(x, y) > 0;
  const footClear = (x, y) => nearPlateau(x, y) > 1 && nearValley(x, y) > 0;
  const fits = (x, y, size) => peakClear(x, y - size) && footClear(x - size * 0.75, y) && footClear(x + size * 0.75, y) && footClear(x, y);

  const out = [];
  const consider = (x, y, rnd, wantSize) => {
    const toPlateau = nearPlateau(x, y);
    const toValley = nearValley(x, y);
    if (toPlateau < 1 || toValley < 4) return;
    if (toPlateau > FADE_FROM && rnd() > 1 - (toPlateau - FADE_FROM) / (FADE_TO - FADE_FROM)) return;
    // Don't stack a new mountain right on top of one already standing.
    if (out.some((m) => Math.abs(m.x - x) < m.size * 0.55 && Math.abs(m.y - y) < m.size * 0.35)) return;
    let size = Math.max(9, Math.min(30, wantSize)) * (0.85 + rnd() * 0.3);
    if (toPlateau > FADE_FROM) size *= 0.9;
    while (size > 9 && !fits(x, y, size)) size -= 2;
    if (!fits(x, y, size)) return;
    const kind = size < 13 ? 'hill' : 'mountain';
    out.push({
      x,
      y,
      size,
      kind,
      snow: kind === 'mountain' && size > 19,
      twin: kind === 'mountain' && rnd() < 0.35,
      lean: (rnd() - 0.5) * 0.35,
      tone: Math.floor(rnd() * 3), // three rock colours, for variety
    });
  };

  // 1. The ring: mountains standing shoulder to shoulder around each plateau.
  for (const p of plateaus) {
    const rnd = seededRandom(hash32(`ring:${p.id ?? `${p.x},${p.y}`}`, seed));
    // Inner ring, outer ring, then foothills small enough to fill the tight spots
    // between paths and villages.
    for (const [spacing, outward, smallest, range] of [
      [15, 0, 15, 11],
      [22, 16, 15, 11],
      [11, 0, 10, 2],
    ]) {
      const around = Math.max(8, Math.round((TAU * p.shape.R) / spacing));
      for (let i = 0; i < around; i++) {
        const a = (i / around) * TAU + rnd() * 0.25;
        const below = Math.sin(a) > 0.25; // these stand in front of the plateau
        const want = smallest + rnd() * range;
        // To the sides, stand far enough out that the near foot stays off the grass.
        const r = p.shape.radiusAt(a) + Math.abs(Math.cos(a)) * want * 0.75 + (below ? 4 : 2) + outward + rnd() * 3;
        consider(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r, rnd, want);
      }
    }
  }
  // 2. The wider gaps: bigger mountains where there is more room.
  const cols = Math.ceil((maxX - minX) / step);
  const rows = Math.ceil((maxY - minY) / step);
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const rnd = seededRandom(hash32(`${i},${j}`, seed));
      const x = minX + (i + 0.5 + (rnd() - 0.5) * 0.9) * step;
      const y = minY + (j + 0.5 + (rnd() - 0.5) * 0.9) * step;
      const room = Math.min(nearPlateau(x, y) + 14, nearValley(x, y) + 10);
      if (nearPlateau(x, y) < 14) continue; // the ring has the edges covered
      consider(x, y, rnd, room * 0.55);
    }
  }
  return out.sort((a, b) => a.y - b.y || a.x - b.x);
}

// ---------------------------------------------------------------- drawing helpers

const f = (n) => Math.round(n * 10) / 10;

/** A smooth closed outline through the points (Catmull-Rom as cubic Béziers). */
export function closedPath(points) {
  const n = points.length;
  let d = `M${f(points[0].x)},${f(points[0].y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = points[(i - 1 + n) % n];
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    const p3 = points[(i + 2) % n];
    d += ` C${f(p1.x + (p2.x - p0.x) / 6)},${f(p1.y + (p2.y - p0.y) / 6)} ${f(p2.x - (p3.x - p1.x) / 6)},${f(p2.y - (p3.y - p1.y) / 6)} ${f(p2.x)},${f(p2.y)}`;
  }
  return `${d} Z`;
}

/** A smooth open line through the points. */
export function openPath(points) {
  const n = points.length;
  if (n < 2) return '';
  let d = `M${f(points[0].x)},${f(points[0].y)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(n - 1, i + 2)];
    d += ` C${f(p1.x + (p2.x - p0.x) / 6)},${f(p1.y + (p2.y - p0.y) / 6)} ${f(p2.x - (p3.x - p1.x) / 6)},${f(p2.y - (p3.y - p1.y) / 6)} ${f(p2.x)},${f(p2.y)}`;
  }
  return d;
}
