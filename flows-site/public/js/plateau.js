// The plateau layer's drawing: plateaus nestled among mountains, with grazing
// animals; villages, footpaths with bridges, rivers along the valleys, and mountains. Geometry comes from terrain.js;
// colours come from CSS variables (--pl-*), so the night palette needs no redraw.

import { s, clear } from './dom.js';
import { hash32 } from './graph.js';
import { bridges, closedPath, herd, openPath, plateauRadii, plateauShape, riverOutline, routeRivers, scatterMountains, trailPoints, villageLayout, villageRadius } from './terrain.js';

const f = (n) => Math.round(n * 10) / 10;

// ---------------------------------------------------------------- small pictures

/** A sheep, a cow or a goat, side-on, its head free to dip and graze. */
export function animalGlyph(a) {
  const parts =
    a.kind === 'goat'
      ? [
          s('path', { class: 'legs', d: 'M-1.6,1 v1.9 M1.3,1 v1.9' }),
          s('path', { class: 'goat-tail', d: 'M-2.5,-0.7 l-0.8,-0.9' }),
          s('ellipse', { class: 'goat-coat', cx: 0, cy: -0.1, rx: 2.7, ry: 1.45 }),
          s(
            'g',
            { class: 'head' },
            s('path', { class: 'goat-horns', d: 'M2.5,-1.7 q-0.4,-1.3 -1.3,-1.4 M3.1,-1.7 q-0.1,-1.4 -0.8,-1.7' }),
            s('ellipse', { class: 'face goat-face', cx: 3, cy: -1, rx: 0.9, ry: 0.72 }),
            s('path', { class: 'goat-beard', d: 'M3.3,-0.4 l0.15,0.95' }),
          ),
        ]
      : a.kind === 'sheep'
      ? [
          s('path', { class: 'legs', d: 'M-1.5,1.1 v1.7 M1.1,1.1 v1.7' }),
          s('path', { class: 'wool', d: 'M-2.6,0.2 a1.2,1.2 0 0 1 1,-1.6 a1.3,1.3 0 0 1 2.1,-0.3 a1.2,1.2 0 0 1 1.6,1 a1.1,1.1 0 0 1 -0.4,2 h-3.4 a1.1,1.1 0 0 1 -0.9,-1.1 Z' }),
          s('g', { class: 'head' }, s('ellipse', { class: 'face', cx: 2.7, cy: -0.1, rx: 0.95, ry: 0.75 })),
        ]
      : [
          s('path', { class: 'legs', d: 'M-2,1.1 v1.8 M-1,1.1 v1.8 M1.2,1.1 v1.8 M2.1,1.1 v1.8' }),
          s('rect', { class: 'hide', x: -2.9, y: -1.4, width: 5.6, height: 2.7, rx: 1.1 }),
          s('ellipse', { class: 'spot', cx: -0.9, cy: -0.4, rx: 1, ry: 0.7 }),
          s('ellipse', { class: 'spot', cx: 1.3, cy: 0.5, rx: 0.6, ry: 0.45 }),
          s('g', { class: 'head' }, s('ellipse', { class: 'face cow-face', cx: 3.3, cy: -0.5, rx: 1.05, ry: 0.85 })),
        ];
  // The reader's own animals wear a yellow collar, so they stand out from the grazing herds.
  const collar = a.collar ? s('circle', { class: 'collar', cx: a.kind === 'cow' ? 2.5 : a.kind === 'goat' ? 2.3 : 2, cy: a.kind === 'cow' ? -0.5 : -0.6, r: 0.75 }) : null;
  const g = s('g', { class: `animal ${a.kind}`, transform: `translate(${f(a.x)},${f(a.y)}) scale(${a.flip ? -1.3 : 1.3},1.3)` }, parts, collar);
  g.querySelector('.head').style.animationDelay = `${-(a.delay || 0).toFixed(2)}s`;
  return g;
}

const BUILDINGS = {
  house: (roof) => [
    s('rect', { class: 'wall', x: -1.7, y: -2.4, width: 3.4, height: 2.4 }),
    s('path', { class: `roof roof-${roof}`, d: 'M-2.2,-2.2 L0,-4.2 L2.2,-2.2 Z' }),
    s('rect', { class: 'door', x: -0.4, y: -1.2, width: 0.8, height: 1.2 }),
  ],
  barn: () => [
    s('rect', { class: 'barn-wall', x: -2.6, y: -2.8, width: 5.2, height: 2.8 }),
    s('path', { class: 'barn-roof', d: 'M-3,-2.6 L-2.2,-4.1 L0,-4.9 L2.2,-4.1 L3,-2.6 Z' }),
    s('path', { class: 'barn-door', d: 'M-0.9,0 V-1.7 H0.9 V0 M-0.9,-1.7 L0.9,0 M0.9,-1.7 L-0.9,0' }),
  ],
  // A PDF's village has a library tower; a DOI's has a windmill.
  tower: () => [
    s('rect', { class: 'wall', x: -1.3, y: -6, width: 2.6, height: 6 }),
    s('path', { class: 'roof roof-2', d: 'M-1.7,-5.8 L0,-8.6 L1.7,-5.8 Z' }),
    s('path', { class: 'flag', d: 'M0,-8.6 V-10.4 L1.7,-9.9 L0,-9.4' }),
    s('rect', { class: 'door', x: -0.45, y: -2.6, width: 0.9, height: 1 }),
  ],
  mill: () => [
    s('path', { class: 'wall', d: 'M-1.5,0 L-1,-4.4 H1 L1.5,0 Z' }),
    s('path', { class: 'roof roof-1', d: 'M-1.2,-4.3 L0,-5.6 L1.2,-4.3 Z' }),
    // The sails turn about the hub: the spinning group sits inside one moved to the hub.
    s('g', { transform: 'translate(0,-4.6)' }, s('g', { class: 'sails' }, s('path', { d: 'M0,0 L0,-3.6 M0,0 L3.6,0 M0,0 L0,3.6 M0,0 L-3.6,0' }))),
  ],
  tree: () => [s('path', { class: 'trunk', d: 'M0,0 V-1.6' }), s('circle', { class: 'tree-top', cx: 0, cy: -2.6, r: 1.6 })],
  // For a reference cited by three or more pieces.
  chapel: () => [
    s('rect', { class: 'wall', x: -0.8, y: -8, width: 1.6, height: 4.8 }),
    s('path', { class: 'roof roof-0', d: 'M-1.1,-7.9 L0,-10.2 L1.1,-7.9 Z' }),
    s('rect', { class: 'wall', x: -2.2, y: -3.6, width: 4.4, height: 3.6 }),
    s('path', { class: 'roof roof-2', d: 'M-2.7,-3.4 L0,-5.9 L2.7,-3.4 Z' }),
    s('path', { class: 'door', d: 'M-0.55,0 V-1.2 A0.55,0.55 0 0 1 0.55,-1.2 V0 Z' }),
  ],
};

/** The village drawn for a reference: bigger the more pieces cite it. */
export function villageGlyph(src) {
  const citers = src.citedBy.length;
  const parts = villageLayout(src.id, src.kind, citers);
  const r = villageRadius(citers) + 3;
  return s(
    'g',
    { class: 'village', dataset: { citers: String(citers) } },
    s('ellipse', { class: 'village-ground', cx: 0, cy: 0.5, rx: f(r), ry: f(r * 0.62) }),
    parts.map((p) => s('g', { transform: `translate(${f(p.x)},${f(p.y)})${p.flip ? ' scale(-1,1)' : ''}` }, BUILDINGS[p.type](p.roof))),
  );
}

function mountainGlyph(m) {
  if (m.kind === 'hill') {
    const w = m.size * 0.95;
    const h = m.size * 0.62;
    return s(
      'g',
      { class: 'hill', transform: `translate(${f(m.x)},${f(m.y)})` },
      s('path', { class: 'hill-body', d: `M${f(-w)},0 Q${f(-w * 0.15)},${f(-h * 1.7)} ${f(w)},0 Z` }),
      s('path', { class: 'hill-shine', d: `M${f(-w * 0.55)},${f(-h * 0.45)} Q${f(-w * 0.3)},${f(-h * 0.9)} ${f(0)},${f(-h * 0.95)}` }),
    );
  }
  const peak = (w, h, lean, cls) => {
    const px = lean * w;
    const mid = px + w * 0.12;
    return [
      s('path', { class: `rock ${cls}`, d: `M${f(-w)},0 L${f(px)},${f(-h)} L${f(w)},0 Z` }),
      s('path', { class: 'rock-light', d: `M${f(-w)},0 L${f(px)},${f(-h)} L${f(mid)},0 Z` }),
      s('path', { class: 'rock-line', d: `M${f(-w)},0 L${f(px)},${f(-h)} L${f(w)},0` }),
    ];
  };
  const w = m.size * 0.8;
  const h = m.size;
  const px = m.lean * w;
  return s(
    'g',
    { class: `mtn tone-${m.tone || 0}`, transform: `translate(${f(m.x)},${f(m.y)})` },
    m.twin ? s('g', { transform: `translate(${f(m.lean > 0 ? -w * 0.62 : w * 0.62)},0)` }, peak(w * 0.68, h * 0.7, -m.lean, 'rock-back')) : null,
    peak(w, h, m.lean, 'rock-front'),
    m.snow
      ? s('path', {
          class: 'snow',
          d: `M${f(px - w * 0.3)},${f(-h * 0.66)} L${f(px)},${f(-h)} L${f(px + w * 0.32 - m.lean * w * 0.1)},${f(-h * 0.64)} L${f(px + w * 0.13)},${f(-h * 0.71)} L${f(px - w * 0.02)},${f(-h * 0.62)} L${f(px - w * 0.15)},${f(-h * 0.72)} Z`,
        })
      : null,
  );
}

/**
 * A painted river's name, its theme, lettered along the water the way rivers
 * are named on old maps. The lettering reads left to right whichever way the
 * river was painted.
 */
export function riverName(river) {
  const pts = river.points[0].x <= river.points.at(-1).x ? river.points : [...river.points].reverse();
  const id = `river-name-${river.id}`;
  const length = pts.reduce((sum, q, i) => (i ? sum + Math.hypot(q.x - pts[i - 1].x, q.y - pts[i - 1].y) : 0), 0);
  // Repeat the name along long rivers, so it is never far off screen.
  const marks = Math.max(1, Math.min(4, Math.floor(length / 420)));
  return s(
    'g',
    { class: 'river-name', dataset: { river: river.id } },
    s('path', { id, class: 'river-name-path', d: openPath(pts.map((q) => ({ x: q.x, y: q.y - Math.max(...river.widths) / 2 - 4 }))) }),
    Array.from({ length: marks }, (_, i) =>
      s('text', { class: 'river-name-text' }, s('textPath', { href: `#${id}`, startOffset: `${((i + 0.5) / marks) * 100}%`, 'text-anchor': 'middle' }, river.name)),
    ),
  );
}

// ---------------------------------------------------------------- the layer

export function createPlateauLayer({ layers }) {
  const { rivers: riverLayer, ground: groundLayer, mountains: mountainLayer, trails: trailLayer, names: nameLayer = null } = layers;
  let landscape = { plateaus: [], mountains: [], trails: [] };

  /** Plateau sizes and outlines, from the drawn positions. Rebuilds each plateau's drawing. */
  function shapePlateaus(nodes, index) {
    clear(groundLayer);
    const radii = plateauRadii(nodes.map((n) => ({ id: n.id, x: n.px, y: n.py, words: n.article.words })));
    for (const n of nodes) {
      n.R = radii.get(n.id);
      n.shape = plateauShape(n.id, n.R);
      const sh = n.shape;
      // Grass tufts across the top, as one path.
      let tufts = '';
      for (let i = 0; i < Math.round(n.R / 3); i++) {
        const hsh = hash32(`${n.id}:t${i}`);
        const a = ((hsh % 1000) / 1000) * Math.PI * 2;
        const d = (((hsh >>> 10) % 1000) / 1000) * 0.82 * n.R;
        const x = Math.cos(a) * d;
        const y = Math.sin(a) * d * 0.9;
        tufts += `M${f(x - 0.9)},${f(y)} l0.45,-1.1 l0.45,1.1 l0.45,-1.1 l0.45,1.1 `;
      }
      n.plateauEl = s(
        'g',
        { class: 'plateau', dataset: { id: n.id } },
        // A soft skirt of meadow, so the plateau settles into the land around it.
        s('path', { class: 'skirt', d: closedPath(sh.outline.map((q) => ({ x: q.x * 1.07, y: q.y * 1.07 }))) }),
        s('path', { class: 'grass', d: closedPath(sh.outline) }),
        sh.patches.map((p) => s('path', { class: 'grass-patch', d: closedPath(p) })),
        s('path', { class: 'tufts', d: tufts }),
        s('g', { class: 'herd' }, herd(n.id, n.R).map(animalGlyph)),
        s('path', { class: 'rim', d: closedPath(sh.outline) }),
      );
      n.plateauEl.setAttribute('transform', `translate(${f(n.px)},${f(n.py)})`);
      groundLayer.append(n.plateauEl);
      n.plateauHit.setAttribute('r', f(n.R * 1.05));
    }
  }

  /** Per frame while things move: plateaus follow their pieces; paths and mountains wait. */
  function move(nodes) {
    for (const n of nodes) if (n.plateauEl) n.plateauEl.setAttribute('transform', `translate(${f(n.px)},${f(n.py)})`);
  }

  /** A footpath along the valley floor for every flow. */
  function drawPaths(edges) {
    clear(trailLayer);
    const plateau = (n) => ({ id: n.id, x: n.px, y: n.py, shape: n.shape });
    for (const e of edges) {
      const pts = trailPoints(plateau(e.source), plateau(e.target));
      e.trailPoints = pts;
      const d = openPath(pts);
      // Walkers carry ideas along critiques, comments and building on; a path between related ideas is quiet.
      let travellers = null;
      if (e.directed) {
        travellers = s('path', { class: 'trail-travellers', d });
        travellers.style.animationDelay = `${-((hash32(e.key) % 1000) / 1000) * 4}s`;
      }
      e.trailEl = s('g', { class: ['trail', `kind-${e.kind}`], dataset: { key: e.key } }, s('path', { class: 'trail-line', d }), travellers);
      trailLayer.append(e.trailEl);
    }
  }

  /**
   * Rivers along the long valleys between the plateaus, edge to edge, never up
   * on a plateau (unless the admin turned them off), and the rivers the admin
   * painted, each named after its theme; a little bridge wherever a footpath
   * crosses one. painted: [{ id, name, points, widths }] in drawn coordinates.
   */
  let rivers = [];
  let crossings = [];
  function drawRivers(nodes, edges, villages, { painted = [], auto = true } = {}) {
    clear(riverLayer);
    if (nameLayer) clear(nameLayer);
    const own = auto ? routeRivers({ plateaus: nodes.map((n) => ({ id: n.id, x: n.px, y: n.py, shape: n.shape })), villages }) : [];
    rivers = [...own, ...painted];
    rivers.forEach((river, i) => {
      const ripples = s('path', { class: 'river-ripples', d: openPath(river.points) });
      ripples.style.animationDelay = `${-i * 1.3}s`;
      riverLayer.append(
        s('g', { class: ['river', river.painted && 'is-painted'], dataset: river.painted ? { river: river.id } : {} }, s('path', { class: 'river-water', d: closedPath(riverOutline(river)) }), ripples),
      );
      if (river.painted && nameLayer) nameLayer.append(riverName(river));
    });
    crossings = bridges(
      edges.map((e) => ({ key: e.key, points: e.trailPoints })),
      rivers,
    );
    for (const b of crossings) {
      // A stone arch bridge, seen from the side like the mountains and houses. It is
      // drawn upright, tilting with the path by at most 35 degrees.
      let tilt = ((b.angle % 180) + 180) % 180;
      if (tilt > 90) tilt -= 180;
      tilt = Math.max(-35, Math.min(35, tilt));
      const bridge = s(
        'g',
        { class: 'bridge', transform: `translate(${f(b.x)},${f(b.y)}) rotate(${f(tilt)})` },
        s('ellipse', { class: 'bridge-shadow', cx: 0, cy: 3.6, rx: 10, ry: 1.4 }),
        // The body: a humped deck over a round arch, standing on both banks.
        s('path', { class: 'bridge-stone', d: 'M-11,3 L-11,-1 Q0,-7 11,-1 L11,3 L5,3 A5,5 0 0 0 -5,3 Z' }),
        s('path', { class: 'bridge-arch', d: 'M5,3 A5,5 0 0 0 -5,3 Z' }),
        // Arch stones around the opening, and a few courses of masonry.
        s('path', { class: 'bridge-joints', d: 'M-5,3 l-1.6,0 M-4.3,0.5 l-1.4,-0.8 M-2.5,-1.3 l-0.8,-1.3 M0,-2 v-1.6 M2.5,-1.3 l0.8,-1.3 M4.3,0.5 l1.4,-0.8 M5,3 l1.6,0 M-9.5,1 h2 M7.5,1 h2 M-8.6,-0.8 h1.8 M6.8,-0.8 h1.8' }),
        s('path', { class: 'bridge-parapet', d: 'M-11.4,-1.3 Q0,-7.6 11.4,-1.3' }),
      );
      // Bridges belong to their path, so they light up and fade with it.
      const edge = edges.find((e) => e.key === b.key);
      edge.trailEl.append(bridge);
    }
  }

  function drawMountains(nodes, edges, villages) {
    clear(mountainLayer);
    const plateaus = nodes.map((n) => ({ id: n.id, x: n.px, y: n.py, shape: n.shape }));
    const valleys = edges.map((e) => ({ points: e.trailPoints, half: 14 }));
    // Rivers carve their own valleys through the ranges; a theme's river, a broad one.
    for (const r of rivers) valleys.push({ points: r.points, half: Math.max(...r.widths) / 2 + (r.painted ? 34 : 12) });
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

  return {
    shapePlateaus,
    move,
    drawPaths,
    drawRivers,
    drawMountains,
    /** The generated landscape, for tests and debugging. */
    data: () => landscape,
  };
}
