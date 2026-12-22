// The 8-bit plateau layer: the same landscape as the original (geometry from
// the shared terrain.js), drawn as pixel art. Plateaus are mesas filled cell
// by cell with a cliff face along their southern edge; rivers and footpaths
// sit on the same grid; mountains, villages, bridges and animals are sprites.
// Colours come from CSS classes (--px-* variables), so night needs no redraw.

import { s, clear } from '/js/dom.js';
import { degree, hash32 } from '/js/graph.js';
import { bridges, herd, plateauRadii, plateauShape, riverOutline, routeRivers, scatterMountains, trailPoints, villageLayout, villageRadius } from '/js/terrain.js';
import { G, P, dotsAlong, edgeAndInside, fillPolygon, runsPath, snap, sprite } from './pixels.js';

const f = (n) => Math.round(n * 100) / 100;

// ---------------------------------------------------------------- animals

// Facing right, feet on the bottom row. H marks the head (it dips to graze), Y a collar.
const ANIMALS = {
  sheep: { rows: ['.ww.w..', 'wwwwwHH', 'wwwwwHE', '.wwww..', '.l..l..'], collar: [4, 1] },
  cow: { rows: ['.......', 'cssccHH', 'ccsscHE', 'csccc..', 'l.l.l.l'], collar: [4, 1] },
  goat: { rows: ['......n', '.ggggHH', 'gggggHE', '.gggg..', '.l..l..'], collar: [4, 1] },
};
const ANIMAL_KEY = { w: 'px-wool', c: 'px-hide', s: 'px-spot', g: 'px-goat', l: 'px-legs', Y: 'px-collar' };
const HEAD_KEY = { H: 'px-face', E: 'px-eye', n: 'px-horn' };

/** A sheep, a cow or a goat as a sprite at (a.x, a.y); its head steps down to graze. */
export function animalGlyph(a) {
  const def = ANIMALS[a.kind] || ANIMALS.sheep;
  let rows = def.rows;
  if (a.collar) {
    const [c, r] = def.collar;
    rows = rows.map((line, i) => (i === r ? line.slice(0, c) + 'Y' + line.slice(c + 1) : line));
  }
  const opts = { ax: 3, ay: rows.length, flip: Boolean(a.flip) };
  const head = s('g', { class: 'px-head' }, sprite(rows, HEAD_KEY, opts));
  head.style.animationDelay = `${-(a.delay || 0).toFixed(2)}s`;
  return s('g', { class: `animal ${a.kind}`, transform: `translate(${f(snap(a.x, P))},${f(snap(a.y, P))})` }, sprite(rows, ANIMAL_KEY, opts), head);
}

// ---------------------------------------------------------------- villages

const BUILDINGS = {
  house: ['.RR.', 'RRRR', 'WWWW', 'WDWW'],
  barn: ['.BBBB.', 'BBBBBB', 'rrrrrr', 'rrXXrr', 'rrXXrr'],
  tower: ['.FF', '.F.', '.R.', 'RRR', 'WWW', 'WkW', 'WWW', 'WDW'],
  mill: ['.R.', 'RRR', 'WWW', 'WkW', 'WDW'],
  chapel: ['..R..', '.RRR.', '.WkW.', 'RRRRR', 'WWWWW', 'WWDWW'],
  tree: ['.T.', 'TTT', 'TTT', '.b.'],
};
const buildingKey = (roof) => ({
  R: `px-roof px-roof-${roof}`,
  W: 'px-wall',
  D: 'px-door',
  k: 'px-door',
  B: 'px-roof px-roof-1',
  r: 'px-barn',
  X: 'px-wall',
  F: 'px-flag',
  T: 'px-tree',
  b: 'px-trunk',
});
// A windmill's sails, in two frames that take turns.
const SAILS_A = ['..s..', '..s..', 'sssss', '..s..', '..s..'];
const SAILS_B = ['s...s', '.s.s.', '..s..', '.s.s.', 's...s'];

function building(p) {
  const rows = BUILDINGS[p.type];
  const w = rows[0].length;
  const at = `translate(${f(snap(p.x, P))},${f(snap(p.y, P))})`;
  const parts = sprite(rows, buildingKey(p.type === 'chapel' ? 2 : p.type === 'tower' ? 2 : p.roof), { ax: Math.floor(w / 2), flip: p.flip });
  if (p.type === 'mill') {
    const hub = { ax: 2, ay: 2.5 + rows.length };
    parts.push(s('g', { class: 'px-sails px-sails-a' }, sprite(SAILS_A, { s: 'px-sail' }, hub)), s('g', { class: 'px-sails px-sails-b' }, sprite(SAILS_B, { s: 'px-sail' }, hub)));
  }
  return s('g', { transform: at }, parts);
}

/** The village drawn for a reference: bigger the more pieces cite it. */
export function villageGlyph(src) {
  const citers = src.citedBy.length;
  const parts = villageLayout(src.id, src.kind, citers);
  const r = villageRadius(citers) + 3;
  const ring = [];
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    ring.push({ x: Math.cos(a) * r, y: 0.5 + Math.sin(a) * r * 0.62 });
  }
  return s(
    'g',
    { class: 'village', dataset: { citers: String(citers) } },
    s('path', { class: 'village-ground px-village-ground', d: runsPath(fillPolygon(ring, P), P) }),
    parts.map(building),
  );
}

// ---------------------------------------------------------------- mountains

const MOUNTAIN_KEY = { o: 'px-rock-line', l: 'px-rock-light', r: 'px-rock', b: 'px-rock-back', s: 'px-snow' };
const HILL_KEY = { o: 'px-hill-line', h: 'px-hill', i: 'px-hill-shine' };
const spriteCache = new Map();

/** A pixel peak into `grid` (rows of arrays), base on the last row, peak above column `cx + off`. */
function drawPeak(grid, cx, H, W, off, fill, snow) {
  const rows = grid.length;
  for (let i = 0; i < H; i++) {
    const t = (i + 1) / H;
    const left = Math.round(off + (-W - off) * t);
    const right = Math.round(off + (W - off) * t);
    const mid = Math.round(off + (W * 0.15 - off) * t);
    const row = rows - H + i;
    for (let x = left; x <= right; x++) {
      const edge = x === left || x === right || i === 0;
      let ch = edge ? 'o' : fill === 'b' ? 'b' : x <= mid ? 'l' : 'r';
      // Snow on the upper third, with a ragged lower edge.
      if (!edge && snow && t < 0.3 + ((hash32(`${x}:${H}`) % 3) - 1) * 0.06) ch = 's';
      grid[row][cx + x] = ch;
    }
  }
}

function mountainRows(m) {
  if (m.kind === 'hill') {
    const W = Math.max(3, Math.round((m.size * 0.95) / P));
    const H = Math.max(3, Math.round((m.size * 0.62) / P));
    const key = `h${W}:${H}`;
    if (!spriteCache.has(key)) {
      const grid = Array.from({ length: H }, () => Array(2 * W + 1).fill('.'));
      for (let i = 0; i < H; i++) {
        const t = (i + 1) / H;
        const hw = Math.max(1, Math.round(W * Math.sqrt(1 - (1 - t) * (1 - t))));
        for (let x = -hw; x <= hw; x++) {
          const edge = x === -hw || x === hw || i === 0;
          grid[i][W + x] = edge ? 'o' : i === 1 && x < 0 && x > -hw + 1 ? 'i' : 'h';
        }
      }
      spriteCache.set(key, { rows: grid.map((r) => r.join('')), ax: W + 0.5 });
    }
    return spriteCache.get(key);
  }
  const W = Math.max(4, Math.round((m.size * 0.8) / P));
  const H = Math.max(5, Math.round(m.size / P));
  const off = Math.round(m.lean * W);
  const key = `m${W}:${H}:${off}:${m.snow ? 1 : 0}:${m.twin ? 1 : 0}`;
  if (!spriteCache.has(key)) {
    const backW = Math.round(W * 0.68);
    const backH = Math.round(H * 0.7);
    const shift = m.twin ? Math.round((m.lean > 0 ? -1 : 1) * W * 0.62) : 0;
    const pad = m.twin ? Math.abs(shift) + backW - W : 0;
    const width = 2 * W + 1 + 2 * Math.max(0, pad);
    const cx = Math.floor(width / 2);
    const grid = Array.from({ length: H }, () => Array(width).fill('.'));
    if (m.twin) drawPeak(grid, cx + shift, backH, backW, -off, 'b', false);
    drawPeak(grid, cx, H, W, off, 'r', m.snow);
    spriteCache.set(key, { rows: grid.map((r) => r.join('')), ax: cx + 0.5 });
  }
  return spriteCache.get(key);
}

function mountainGlyph(m) {
  const { rows, ax } = mountainRows(m);
  const cls = m.kind === 'hill' ? 'hill' : `mtn tone-${m.tone || 0}`;
  return s('g', { class: cls, transform: `translate(${f(snap(m.x, P))},${f(snap(m.y, P))})` }, sprite(rows, m.kind === 'hill' ? HILL_KEY : MOUNTAIN_KEY, { ax }));
}

// ---------------------------------------------------------------- bridges

// Side-on for a path crossing east-west; seen from above for one crossing north-south.
const BRIDGE_ACROSS = ['..ppppppp..', '.SSSSSSSSS.', 'SSSAAAAASSS', 'SSAAAAAAASS', 'SSAAAAAAASS'];
const BRIDGE_ALONG = ['p...p', 'pSSSp', 'psssp', 'pSSSp', 'psssp', 'pSSSp', 'psssp', 'pSSSp', 'p...p'];
const BRIDGE_KEY = { p: 'px-parapet', S: 'px-stone', s: 'px-stone-dark', A: 'px-bridge-arch' };

// ---------------------------------------------------------------- the layer

/** Splits cells into four interleaved groups by their order along a path (for marching lights). */
function marching(cells) {
  const groups = [[], [], [], []];
  cells.forEach((c, i) => groups[i % 4].push(c));
  return groups;
}

export function createPlateauLayer({ layers }) {
  const { rivers: riverLayer, ground: groundLayer, mountains: mountainLayer, trails: trailLayer } = layers;
  let landscape = { plateaus: [], mountains: [], trails: [] };

  /** Plateau sizes and outlines, from the drawn positions. Rebuilds each plateau's drawing. */
  function shapePlateaus(nodes, index) {
    clear(groundLayer);
    const radii = plateauRadii(nodes.map((n) => ({ id: n.id, x: n.px, y: n.py, degree: degree(index, n.id) })));
    for (const n of nodes) {
      n.R = radii.get(n.id);
      n.shape = plateauShape(n.id, n.R);
      const sh = n.shape;
      const top = fillPolygon(sh.outline, G);
      const { edge, inside, set } = edgeAndInside(top);
      const has = (c, r) => set.has(`${c},${r}`);
      // The cliff: two cells of rock under every cell with open ground below it.
      const cliff = [];
      const cliffFoot = [];
      const ring = new Set();
      for (const key of set) {
        const [c, r] = key.split(',').map(Number);
        if (!has(c, r + 1)) {
          cliff.push([c, r + 1]);
          if (!has(c, r + 2)) cliffFoot.push([c, r + 2]);
        }
      }
      const cliffSet = new Set([...cliff, ...cliffFoot].map(([c, r]) => `${c},${r}`));
      // A ring just outside, shown when the plateau is selected or lit.
      for (const key of [...set, ...cliffSet]) {
        const [c, r] = key.split(',').map(Number);
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, -1], [0, 1]]) {
          const k = `${c + dc},${r + dr}`;
          if (!set.has(k) && !cliffSet.has(k)) ring.add(k);
        }
      }
      // Lighter patches of grass, and tufts picked out in single pixels.
      const patches = new Map();
      for (const p of sh.patches) for (const [r, cols] of fillPolygon(p, G)) for (const c of cols) if (inside.get(r)?.includes(c)) (patches.get(r) || patches.set(r, []).get(r)).push(c);
      const tufts = [];
      for (let i = 0; i < Math.round(n.R / 2.5); i++) {
        const hsh = hash32(`${n.id}:t${i}`);
        const a = ((hsh % 1000) / 1000) * Math.PI * 2;
        const d = (((hsh >>> 10) % 1000) / 1000) * 0.8 * n.R;
        const c = Math.round((Math.cos(a) * d) / P);
        const r = Math.round((Math.sin(a) * d * 0.9) / P);
        tufts.push([c, r], [c + 2, r]);
      }
      n.plateauEl = s(
        'g',
        { class: 'plateau', dataset: { id: n.id } },
        s('path', { class: 'px-ring', d: runsPath([...ring].map((k) => k.split(',').map(Number)), G) }),
        s('path', { class: 'px-cliff', d: runsPath(cliff, G) }),
        s('path', { class: 'px-cliff-foot', d: runsPath(cliffFoot, G) }),
        s('path', { class: 'px-grass', d: runsPath(inside, G) }),
        s('path', { class: 'px-grass-2', d: runsPath(patches, G) }),
        s('path', { class: 'px-tuft', d: runsPath(tufts, P) }),
        s('path', { class: 'rim px-rim', d: runsPath(edge, G) }),
        s('g', { class: 'herd' }, herd(n.id, n.R).map(animalGlyph)),
      );
      n.plateauEl.setAttribute('transform', `translate(${f(snap(n.px))},${f(snap(n.py))})`);
      groundLayer.append(n.plateauEl);
      n.plateauHit.setAttribute('r', f(n.R * 1.05));
    }
  }

  /** Per frame while things move: plateaus follow their pieces, a whole cell at a time. */
  function move(nodes) {
    for (const n of nodes) if (n.plateauEl) n.plateauEl.setAttribute('transform', `translate(${f(snap(n.px))},${f(snap(n.py))})`);
  }

  /** A dotted footpath for every connection; lights march along the directed ones. */
  function drawPaths(edges) {
    clear(trailLayer);
    const plateau = (n) => ({ id: n.id, x: n.px, y: n.py, shape: n.shape });
    for (const e of edges) {
      const pts = trailPoints(plateau(e.source), plateau(e.target));
      e.trailPoints = pts;
      const dots = dotsAlong(pts, P * 3, P);
      const parts = e.directed
        ? marching(dots).map((group, k) => s('path', { class: `trail-line px-path px-march px-march-${k}`, d: runsPath(group, P) }))
        : [s('path', { class: 'trail-line px-path', d: runsPath(dots, P) })];
      e.trailEl = s('g', { class: ['trail', `kind-${e.kind}`, e.directed && 'is-directed'], dataset: { key: e.key } }, parts);
      trailLayer.append(e.trailEl);
    }
  }

  /** Rivers along the long valleys, on the ground grid, with twinkling ripples; bridges where paths cross. */
  let rivers = [];
  let crossings = [];
  function drawRivers(nodes, edges, villages) {
    clear(riverLayer);
    rivers = routeRivers({ plateaus: nodes.map((n) => ({ id: n.id, x: n.px, y: n.py, shape: n.shape })), villages });
    rivers.forEach((river) => {
      const { edge, inside } = edgeAndInside(fillPolygon(riverOutline(river), G));
      const ripples = marching(dotsAlong(river.points, G * 3, G));
      riverLayer.append(
        s(
          'g',
          { class: 'river' },
          s('path', { class: 'px-water-bank', d: runsPath(edge, G) }),
          s('path', { class: 'px-water', d: runsPath(inside, G) }),
          ripples.map((group, k) => s('path', { class: `px-ripple px-march-${k}`, d: runsPath(group, G) })),
        ),
      );
    });
    crossings = bridges(
      edges.map((e) => ({ key: e.key, points: e.trailPoints })),
      rivers,
    );
    for (const b of crossings) {
      let a = ((b.angle % 180) + 180) % 180;
      if (a > 90) a -= 180;
      const along = Math.abs(a) > 50;
      const rows = along ? BRIDGE_ALONG : BRIDGE_ACROSS;
      const bridge = s(
        'g',
        { class: 'bridge', transform: `translate(${f(snap(b.x, P))},${f(snap(b.y, P))})` },
        sprite(rows, BRIDGE_KEY, { ax: Math.floor(rows[0].length / 2) + 0.5, ay: rows.length / 2 + 1 }),
      );
      edges.find((e) => e.key === b.key).trailEl.append(bridge);
    }
  }

  function drawMountains(nodes, edges, villages) {
    clear(mountainLayer);
    const plateaus = nodes.map((n) => ({ id: n.id, x: n.px, y: n.py, shape: n.shape }));
    const valleys = edges.map((e) => ({ points: e.trailPoints, half: 14 }));
    for (const r of rivers) valleys.push({ points: r.points, half: Math.max(...r.widths) / 2 + 12 });
    const mountains = scatterMountains({ plateaus, valleys, villages });
    for (const m of mountains) mountainLayer.append(mountainGlyph(m));
    landscape = {
      plateaus: plateaus.map((p) => ({ id: p.id, x: p.x, y: p.y, R: p.shape.R, rim: p.shape.outline.map((q) => ({ x: p.x + q.x, y: p.y + q.y })) })),
      trails: edges.map((e) => ({ key: e.key, points: e.trailPoints })),
      rivers,
      bridges: crossings,
      villages,
      mountains,
    };
  }

  return { shapePlateaus, move, drawPaths, drawRivers, drawMountains, data: () => landscape };
}
