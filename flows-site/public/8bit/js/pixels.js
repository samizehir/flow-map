// Pixel art for the 8-bit version: sprites drawn from rows of characters, and
// shapes filled cell by cell on a grid. Everything becomes one SVG path per
// colour, made of horizontal runs of square cells, so a sprite is a handful of
// elements however many pixels it has. Colours are CSS classes, so day and
// night (and the shepherd's outfit) need no redraw.

import { s } from '/js/dom.js';

/** Map units per sprite pixel (animals, the shepherd, houses, mountains). */
export const P = 1.5;
/** Map units per ground cell (plateaus, rivers, footpaths): two sprite pixels. */
export const G = 3;

const f = (n) => Math.round(n * 100) / 100;
export const snap = (v, step = G) => Math.round(v / step) * step;

/**
 * Runs of cells as one path: cells is a Map of row -> sorted column list, or an
 * iterable of [col, row] pairs. Each run becomes `M x,y h w v size h -w z`.
 */
export function runsPath(cells, size, ox = 0, oy = 0) {
  const rows = cells instanceof Map ? cells : groupRows(cells);
  let d = '';
  for (const [r, cols] of rows) {
    cols.sort((a, b) => a - b);
    let start = null;
    let prev = null;
    for (const c of cols) {
      if (start === null) start = prev = c;
      else if (c === prev + 1) prev = c;
      else {
        d += run(start, prev, r);
        start = prev = c;
      }
    }
    if (start !== null) d += run(start, prev, r);
  }
  return d;
  function run(a, b, r) {
    return `M${f(ox + a * size)},${f(oy + r * size)}h${f((b - a + 1) * size)}v${f(size)}h${f(-(b - a + 1) * size)}z`;
  }
}

function groupRows(cells) {
  const rows = new Map();
  for (const [c, r] of cells) {
    if (!rows.has(r)) rows.set(r, []);
    rows.get(r).push(c);
  }
  return rows;
}

/**
 * A sprite from rows of characters. `key` maps a character to a class name
 * ('.' and ' ' are empty). The sprite's anchor (col ax, row ay) sits at (0, 0).
 * Returns an array of <path> elements, one per class.
 */
export function sprite(rows, key, { ax = 0, ay = rows.length, size = P, flip = false } = {}) {
  const byClass = new Map();
  const width = Math.max(...rows.map((r) => r.length));
  rows.forEach((line, r) => {
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      const cls = key[ch];
      if (!cls) continue;
      const c = flip ? width - 1 - i : i;
      if (!byClass.has(cls)) byClass.set(cls, []);
      byClass.get(cls).push([c, r]);
    }
  });
  const ox = -(flip ? width - ax : ax) * size;
  const oy = -ay * size;
  return [...byClass].map(([cls, cells]) => s('path', { class: cls, d: runsPath(cells, size, ox, oy) }));
}

/** Adds an outline character around every filled cell of a sprite (4-neighbours). */
export function outlined(rows, ch = 'k', skip = '') {
  const h = rows.length + 2;
  const w = Math.max(...rows.map((r) => r.length)) + 2;
  const grid = Array.from({ length: h }, (_, r) => Array.from({ length: w }, (_, c) => rows[r - 1]?.[c - 1] ?? '.'));
  const filled = (r, c) => {
    const v = grid[r]?.[c];
    return v && v !== '.' && v !== ' ' && v !== ch && !skip.includes(v);
  };
  const out = grid.map((row) => row.slice());
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      if (grid[r][c] !== '.' && grid[r][c] !== ' ') continue;
      if (filled(r - 1, c) || filled(r + 1, c) || filled(r, c - 1) || filled(r, c + 1)) out[r][c] = ch;
    }
  return out.map((row) => row.join(''));
}

/**
 * Fills a polygon cell by cell (cells whose centres fall inside), by scanlines.
 * points: [{x, y}] in map units. Returns a Map of row -> columns, rows and
 * columns counted in cells of `size` from (0, 0).
 */
export function fillPolygon(points, size = G) {
  const rows = new Map();
  if (points.length < 3) return rows;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const r0 = Math.floor(minY / size);
  const r1 = Math.ceil(maxY / size);
  for (let r = r0; r <= r1; r++) {
    const y = (r + 0.5) * size;
    const xs = [];
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const a = points[i];
      const b = points[j];
      if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    const cols = [];
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.ceil(xs[k] / size - 0.5);
      const c1 = Math.floor(xs[k + 1] / size - 0.5);
      for (let c = c0; c <= c1; c++) cols.push(c);
    }
    if (cols.length) rows.set(r, cols);
  }
  return rows;
}

/** A Set of "c,r" keys for quick neighbour checks. */
export function cellSet(rows) {
  const set = new Set();
  for (const [r, cols] of rows) for (const c of cols) set.add(`${c},${r}`);
  return set;
}

/** Splits filled cells into the edge (touching an empty cell) and the inside. */
export function edgeAndInside(rows) {
  const set = cellSet(rows);
  const edge = new Map();
  const inside = new Map();
  const has = (c, r) => set.has(`${c},${r}`);
  for (const [r, cols] of rows)
    for (const c of cols) {
      const target = has(c - 1, r) && has(c + 1, r) && has(c, r - 1) && has(c, r + 1) ? inside : edge;
      if (!target.has(r)) target.set(r, []);
      target.get(r).push(c);
    }
  return { edge, inside, set };
}

/** Cells along a polyline, one every `every` map units, snapped to the grid; no repeats. */
export function dotsAlong(points, every = G * 2, size = G) {
  const out = [];
  const seen = new Set();
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    let d = carry;
    while (d <= len) {
      const t = len ? d / len : 0;
      const c = Math.floor((a.x + (b.x - a.x) * t) / size);
      const r = Math.floor((a.y + (b.y - a.y) * t) / size);
      const k = `${c},${r}`;
      if (!seen.has(k)) {
        seen.add(k);
        out.push([c, r]);
      }
      d += every;
    }
    carry = d - len;
  }
  return out;
}
