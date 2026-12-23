// 8-bit copy of /js/map.js: square tiles for pieces in the network view, pixel arrowheads,
// pixel-font label sizes, and the pixel-art plateau layer from ./plateau.js.
// The map: an SVG of nodes (articles) and directed edges (flows), with pan,
// zoom, pinch and the drifting particles along each edge. Only the admin, in the
// map editor (public/js/editor.js), can move pieces or paint rivers.
// Everything from the API reaches the DOM as text nodes only.

import { h, s, clear, prefersReducedMotion, byline, append } from '/js/dom.js';
import { t as T } from '/js/i18n.js';
import { degree, hash32, neighbours, nodeRadius, placeSources } from '/js/graph.js';
import { describeSource } from '/js/sources.js';
import { createSimulation, settle } from '/js/layout.js';
import { animalGlyph, createPlateauLayer, villageGlyph } from './plateau.js';
import { createShepherd } from './shepherd.js';
import { paintedRiver, plateauRoom, villageRadius } from '/js/terrain.js';

const MIN_K = 0.15;
const MAX_K = 4;
const LABEL_K = 0.45; // below this zoom, labels show only on hover / selection
const LABEL_H = 18; // label box height in screen pixels, for collision checks
const LABEL_PX = 19; // label size in screen pixels (must match .node-label in 8bit.css)
const CURVE = 0.13; // how far ties bow away from a straight line, as a share of their length
const GRID = 28; // graph-paper spacing at zoom 1
const HEAD = 7; // arrowhead length in map units
const PARTICLE_PERIOD = 26; // must match the dash period in site.css
const REF_K = 0.55; // below this zoom, reference marks show only for the selected piece
const DETAIL_K = 0.6; // plateau layer: below this zoom, grazing animals are left out
const PLATEAU_LABEL_K = 0.5; // plateau layer: below this zoom, names show only for the selection
/** A square tile centred on (0, 0): the 8-bit stand-in for a circle. */
const square = (cls, r) => {
  const half = Math.round(r);
  return s('rect', { class: cls, x: -half, y: -half, width: half * 2, height: half * 2 });
};
const ARIA = {
  network: 'Map of articles. Each circle is an article; arrows show how ideas flow.',
  plateau: 'Landscape map of articles. Each plateau is an article; footpaths along the valleys show how ideas flow; villages are the references they cite.',
};

export function createMap(container, { onSelect, onSourceOpen = () => {}, insets = () => ({ top: 0, right: 0, bottom: 0 }), layout = {} }) {
  const svg = s('svg', { class: 'map layer-network', 'aria-label': T(ARIA.network) });
  const viewport = s('g', { class: 'viewport' });
  // The plateau layer's landscape, drawn under everything else (and hidden in the network layer).
  const groundLayer = s('g', { class: 'ground', 'aria-hidden': 'true' });
  const riverLayer = s('g', { class: 'rivers', 'aria-hidden': 'true' });
  const mountainLayer = s('g', { class: 'mountains', 'aria-hidden': 'true' });
  const trailLayer = s('g', { class: 'trails', 'aria-hidden': 'true' });
  // Names of the admin's painted rivers (their themes), above the mountains and paths.
  const riverNameLayer = s('g', { class: 'river-names', 'aria-hidden': 'true' });
  const plateau = createPlateauLayer({ layers: { ground: groundLayer, rivers: riverLayer, mountains: mountainLayer, trails: trailLayer, names: riverNameLayer } });
  const edgeLayer = s('g', { class: 'edges', 'aria-hidden': 'true' });
  // The reference sub-layer sits under the articles: faint dotted ties and small marks.
  const refLinkLayer = s('g', { class: 'ref-links', 'aria-hidden': 'true' });
  const refLayer = s('g', { class: 'refs' });
  const nodeLayer = s('g', { class: 'nodes' });
  // The reader's shepherd and herd walk on top of everything else.
  const shepherdLayer = s('g', { class: 'shepherd-layer', 'aria-hidden': 'true' });
  // The map editor's brush stroke, while the admin paints a river.
  const paintLayer = s('g', { class: 'paint-layer', 'aria-hidden': 'true' });
  viewport.append(groundLayer, riverLayer, mountainLayer, trailLayer, riverNameLayer, edgeLayer, refLinkLayer, refLayer, nodeLayer, shepherdLayer, paintLayer);
  svg.append(viewport);
  const tooltip = h('div', { class: 'tooltip', role: 'tooltip', hidden: true });
  const refCard = h('div', { class: 'ref-card', role: 'dialog', 'aria-label': T('Reference'), hidden: true });
  container.append(svg, tooltip, refCard);

  let nodes = [];
  let byId = new Map();
  let edges = [];
  let refs = [];
  let refById = new Map();
  let simulation = null;
  let index = null;
  let t = { x: 0, y: 0, k: 1 };
  let state = { selected: null, highlight: null, filter: null };
  let animation = null;
  let mode = 'network'; // or 'plateau'
  const plateauOn = () => mode === 'plateau';
  // The admin's hand on the map (lib/mapdoc.js): placed pieces, painted rivers and their themes.
  let mapDoc = { autoRivers: true, themes: [], rivers: [], positions: {} };
  // The map editor, when the admin has it open: { tool: 'move' | 'paint' | 'erase', onPlace, onRelease, onPaint, onErase }.
  let editing = null;
  // Pieces this reader has read to the end: toned down on the map.
  let readIds = new Set();
  const themeName = (id) => mapDoc.themes.find((th) => th.id === id)?.name || '';
  // Theme names as the reader sees them on the rivers (the map's logic keeps the names themselves).
  let labels = null;
  const themeLabel = (name) => labels?.themes?.[name] || name;
  /** Painted rivers in layout coordinates, named by theme, for the layout's valley force. */
  const layoutRivers = () => mapDoc.rivers.map((r) => ({ theme: themeName(r.theme), points: r.points.map(([x, y]) => ({ x, y })) })).filter((r) => r.theme);
  /** Painted rivers as drawn: stretched like the pieces, smoothed, named. */
  const drawnRivers = () =>
    mapDoc.rivers
      .filter((r) => themeName(r.theme))
      .map((r) => ({ ...paintedRiver(r.points.map(([x, y]) => ({ x: x * stretch.x, y: y * stretch.y }))), id: r.id, name: themeLabel(themeName(r.theme)), painted: true }));

  // --- drawing ---------------------------------------------------------------

  let lastK = null;
  function applyTransform() {
    viewport.setAttribute('transform', `translate(${t.x},${t.y}) scale(${t.k})`);
    svg.style.setProperty('--k', String(t.k));
    // The graph-paper dots move and scale with the map; zoomed far out they thin to every other line.
    let grid = GRID * t.k;
    while (grid < 14) grid *= 2;
    container.style.backgroundSize = `${grid}px ${grid}px`;
    container.style.backgroundPosition = `${t.x}px ${t.y}px`;
    if (t.k !== lastK) {
      lastK = t.k;
      svg.classList.toggle('refs-far', t.k < REF_K);
      svg.classList.toggle('detail-far', t.k < DETAIL_K);
      scheduleLabels();
    }
    if (!refCard.hidden) positionRefCard();
  }

  // --- labels: greedy placement so titles don't overlap each other or other nodes ---
  // Selected and highlighted pieces go first, then bigger hubs. Each label tries the
  // right side, then the left; if neither is free it is hidden until hover/focus.

  const measure = document.createElement('canvas').getContext('2d');
  let labelFont = null;
  function labelWidth(n) {
    if (n.labelW === undefined) {
      if (!labelFont) {
        const cs = getComputedStyle(n.labelEl);
        labelFont = `${cs.fontStyle} ${cs.fontWeight} ${LABEL_PX}px ${cs.fontFamily}`;
      }
      measure.font = labelFont;
      n.labelW = measure.measureText(n.labelEl.textContent).width + 4;
    }
    return n.labelW;
  }
  const boxesOverlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  const circleHitsBox = (c, b) => {
    const dx = c.x - Math.max(b.x0, Math.min(c.x, b.x1));
    const dy = c.y - Math.max(b.y0, Math.min(c.y, b.y1));
    return dx * dx + dy * dy < c.r * c.r;
  };

  function placeLabels() {
    labelFrame = null;
    lastLabels = performance.now();
    const { selected, highlight: hl, filter } = state;
    const k = t.k;
    const important = (n) => n.id === selected || Boolean(hl?.up.has(n.id) || hl?.down.has(n.id));
    const faded = (n) => n.id !== selected && ((selected && !important(n)) || (filter && !filter.has(n.id)));
    const circles = nodes.map((n) => ({ n, x: n.px * k + t.x, y: n.py * k + t.y, r: n.r * k + 2 }));
    const area = visibleArea();
    const inArea = (x, y) => x >= area.x && x <= area.x + area.w && y >= area.y && y <= area.y + area.h;
    const extent = (n) => (plateauOn() && n.R ? n.R : n.r);
    const order = [...nodes].sort((a, b) => Number(important(b)) - Number(important(a)) || extent(b) - extent(a) || (a.id < b.id ? -1 : 1));
    const placed = [];
    for (const n of order) {
      const sx = n.px * k + t.x;
      const sy = n.py * k + t.y;
      if (plateauOn() && n.R) {
        // Plateau layer: the name sits on a banner across the plateau's lower half.
        const w = labelWidth(n) + 14;
        const cy = sy + n.R * 0.42 * k;
        const box = { x0: sx - w / 2, x1: sx + w / 2, y0: cy - 11, y1: cy + 11 };
        let shown = false;
        if (!faded(n) && inArea(sx, sy) && (k >= PLATEAU_LABEL_K || important(n))) {
          // A banner gives way rather than cover another plateau or another banner.
          const coversOther = nodes.some(
            (m) => m !== n && m.R && circleHitsBox({ x: m.px * k + t.x, y: m.py * k + t.y, r: m.R * 0.75 * k }, box),
          );
          shown = n.id === selected || (!coversOther && !placed.some((b) => boxesOverlap(b, box)));
          if (shown) placed.push(box);
        }
        n.el.classList.toggle('label-hidden', !shown);
        n.labelMode = 'plateau';
        n.labelSide = false;
        n.labelEl.setAttribute('x', 0);
        n.labelEl.setAttribute('y', f1(n.R * 0.42));
        n.labelEl.setAttribute('text-anchor', 'middle');
        n.markEl.setAttribute('x', f1(-w / 2 / k));
        n.markEl.setAttribute('y', f1(n.R * 0.42 - 11 / k));
        n.markEl.setAttribute('width', f1(w / k));
        n.markEl.setAttribute('height', f1(21 / k));
        continue;
      }
      if (n.labelMode === 'plateau') {
        // Back from the plateau layer: put the label beside the dot again.
        n.labelMode = 'network';
        n.labelSide = undefined;
        n.labelEl.setAttribute('y', 0);
      }
      let side = null;
      if (!faded(n) && inArea(sx, sy) && (k >= LABEL_K || important(n))) {
        const w = labelWidth(n);
        const off = (n.r + 5) * k;
        for (const candidate of ['right', 'left']) {
          const x0 = candidate === 'right' ? sx + off : sx - off - w;
          const box = { x0, x1: x0 + w, y0: sy - LABEL_H / 2, y1: sy + LABEL_H / 2 };
          if (box.x0 < area.x + 4 || box.x1 > area.x + area.w - 4) continue;
          if (placed.some((b) => boxesOverlap(b, box))) continue;
          if (circles.some((c) => c.n !== n && circleHitsBox(c, box))) continue;
          side = candidate;
          placed.push(box);
          break;
        }
        // The selected piece always keeps its label, on whichever side has more room.
        if (!side && n.id === selected) side = sx - area.x > area.x + area.w - sx ? 'left' : 'right';
      }
      n.el.classList.toggle('label-hidden', !side);
      const left = side === 'left';
      if (n.labelSide !== left) {
        n.labelSide = left;
        n.labelEl.setAttribute('x', left ? -(n.r + 5) : n.r + 5);
        n.labelEl.setAttribute('text-anchor', left ? 'end' : 'start');
      }
      if (n.id === selected && side) {
        // A highlighter stroke behind the selected title, sized in screen pixels.
        const w = (labelWidth(n) + 6) / k;
        n.markEl.setAttribute('x', left ? -(n.r + 5) - w + 3 / k : n.r + 5 - 3 / k);
        n.markEl.setAttribute('y', -9 / k);
        n.markEl.setAttribute('width', w);
        n.markEl.setAttribute('height', 17 / k);
      }
    }
    placeRefs();
  }
  const f1 = (v) => Math.round(v * 100) / 100;
  let labelFrame = null;
  let lastLabels = 0;
  function scheduleLabels() {
    if (labelFrame || !nodes.length) return;
    // While the layout is moving, re-place labels at most every 120 ms.
    const wait = Math.max(0, 120 - (performance.now() - lastLabels));
    labelFrame = setTimeout(() => requestAnimationFrame(placeLabels), wait);
  }

  // The simulation runs in its own space; the drawing may be stretched along the
  // screen's long axis (never squashed, so nothing new can overlap) so the map
  // fills a phone held upright or a wide monitor. px/py are the drawn positions.
  let stretch = { x: 1, y: 1 };
  function computeStretch() {
    stretch = { x: 1, y: 1 };
    if (nodes.length < 3) return;
    const xs = nodes.map((n) => n.x);
    const ys = nodes.map((n) => n.y);
    const shape = (Math.max(...xs) - Math.min(...xs) || 1) / (Math.max(...ys) - Math.min(...ys) || 1);
    const { w, h: height } = size();
    const top = insets().top || 0;
    const screen = (w - Math.min(90, w * 0.18)) / Math.max(120, height - top);
    if (screen > shape) stretch.x = Math.min(1.6, screen / shape);
    else stretch.y = Math.min(1.6, shape / screen);
  }

  function drawPositions() {
    scheduleLabels();
    for (const n of nodes) {
      n.px = n.x * stretch.x;
      n.py = n.y * stretch.y;
      n.el.setAttribute('transform', `translate(${n.px},${n.py})`);
    }
    for (const e of edges) {
      // Ties bow gently to one side (always the same side relative to their direction,
      // so a pair of pieces that build on each other draw two separate arcs).
      const a = e.source;
      const b = e.target;
      const dx = b.px - a.px;
      const dy = b.py - a.py;
      const len = Math.hypot(dx, dy) || 1;
      const cx = (a.px + b.px) / 2 - (dy / len) * len * CURVE;
      const cy = (a.py + b.py) / 2 + (dx / len) * len * CURVE;
      const sx = cx - a.px;
      const sy = cy - a.py;
      const sl = Math.hypot(sx, sy) || 1;
      const x1 = a.px + (sx / sl) * (a.r + 1.5);
      const y1 = a.py + (sy / sl) * (a.r + 1.5);
      const ex = b.px - cx;
      const ey = b.py - cy;
      const el = Math.hypot(ex, ey) || 1;
      const ux = ex / el;
      const uy = ey / el;
      const tipX = b.px - ux * (b.r + 2);
      const tipY = b.py - uy * (b.r + 2);
      // Related ideas have no arrowhead: the tie runs right up to the circle.
      const back = e.directed ? HEAD - 1.5 : 0.5;
      const x2 = tipX - ux * back;
      const y2 = tipY - uy * back;
      const d = `M${x1},${y1} Q${cx},${cy} ${x2},${y2}`;
      e.line.setAttribute('d', d);
      if (e.flow) e.flow.setAttribute('d', d);
      if (e.head) e.head.setAttribute('transform', `translate(${tipX},${tipY}) rotate(${(Math.atan2(uy, ux) * 180) / Math.PI})`);
    }
    placeRefs();
    if (plateauOn() && landscapeReady) {
      // Plateaus follow their pieces at once; paths, rivers and mountains are
      // rebuilt once the map has stopped moving.
      plateau.move(nodes);
      svg.classList.add('landscape-moving');
      clearTimeout(reshapeTimer);
      reshapeTimer = setTimeout(reshapeLandscape, 180);
    }
  }

  // --- the plateau layer's landscape -------------------------------------------

  let landscapeReady = false;
  let reshapeTimer = null;
  function reshapeLandscape() {
    clearTimeout(reshapeTimer);
    reshapeTimer = null;
    // A blank map still draws its painted rivers, so the admin can lay out the land before the first piece.
    if (!plateauOn()) return;
    plateau.shapePlateaus(nodes, index);
    landscapeReady = true;
    placeRefs();
    const villages = refs.filter((r) => r.px !== undefined).map((r) => ({ x: r.px, y: r.py, r: villageRadius(r.src.citedBy.length) + 3 }));
    plateau.drawPaths(edges);
    plateau.drawRivers(nodes, edges, villages, { painted: drawnRivers(), auto: mapDoc.autoRivers });
    plateau.drawMountains(nodes, edges, villages);
    svg.classList.remove('landscape-moving');
    applyState();
    shepherd.refresh();
  }

  // --- the shepherd (the reader) ------------------------------------------------

  // Where the shepherd stands: on a plateau, just above its name; in a village, among the houses.
  function locate(loc) {
    if (!plateauOn() || !landscapeReady || !loc) return null;
    if (loc.kind === 'article') {
      const n = byId.get(loc.id);
      return n && n.R ? { x: n.px, y: n.py - n.R * 0.12 } : null;
    }
    const r = refById.get(loc.id);
    return r && r.px !== undefined ? { x: r.px, y: r.py + 2 } : null;
  }
  // The footpath between two pieces, walked in whichever direction is needed.
  function trailBetween(u, v) {
    for (const e of edges) {
      if (!e.trailPoints) continue;
      if (e.source.id === u && e.target.id === v) return e.trailPoints;
      if (e.source.id === v && e.target.id === u) return [...e.trailPoints].reverse();
    }
    return null;
  }
  let following = false;
  let lastTouched = 0; // the last time the reader panned or zoomed the map themselves
  const shepherd = createShepherd({
    layer: shepherdLayer,
    locate,
    trail: trailBetween,
    getIndex: () => index,
    animalGlyph,
    onMove(p) {
      // Keep the shepherd in view while they walk, unless the reader is looking around.
      if (following && !animation && performance.now() - lastTouched > 2500) centerOn(p);
    },
  });

  /** Centre the view on a point (drawn coordinates), at the current zoom, without animating. */
  function centerOn(p) {
    const area = visibleArea();
    t = { k: t.k, x: area.x + area.w / 2 - p.x * t.k, y: area.y + area.h * 0.45 - p.y * t.k };
    applyTransform();
  }

  function setMode(next) {
    mode = next === 'plateau' ? 'plateau' : 'network';
    svg.classList.toggle('layer-plateau', plateauOn());
    svg.classList.toggle('layer-network', !plateauOn());
    container.classList.toggle('mode-plateau', plateauOn());
    svg.setAttribute('aria-label', T(ARIA[mode]));
    hideRefCard(true);
    if (plateauOn()) reshapeLandscape();
    else placeRefs();
    scheduleLabels();
  }

  // --- references --------------------------------------------------------------

  function placeRefs() {
    if (!refs.length || nodes.some((n) => !Number.isFinite(n.px) || !Number.isFinite(n.py))) return;
    // Titles count as obstacles at their size at zoom 1, so marks don't shift as you zoom.
    const onPlateaus = plateauOn() && landscapeReady;
    const pos = new Map(
      nodes.map((n) => [
        n.id,
        onPlateaus
          ? // Villages sit in the valley just past the plateau's edge.
            { x: n.px, y: n.py, r: n.R, rimAt: (a) => n.shape.radiusAt(a), ringAt: (a) => n.shape.radiusAt(a) + 13, noLabel: true }
          : { x: n.px, y: n.py, r: n.r, labelLeft: n.labelSide, labelW: labelFont ? labelWidth(n) : 0 },
      ]),
    );
    // On the plateaus a reference is a village, and a village cited by many pieces needs more room.
    const placed = placeSources(index, pos, onPlateaus ? { markRadius: (src) => villageRadius(src.citedBy.length) - 6.5 } : {});
    const edgeOf = (a, ux, uy) => (onPlateaus ? a.shape.radiusAt(Math.atan2(uy, ux)) + 2 : a.r + 1.5);
    for (const r of refs) {
      const p = placed.get(r.id);
      if (!p) continue;
      r.px = p.x;
      r.py = p.y;
      r.el.setAttribute('transform', `translate(${p.x},${p.y})`);
      for (const l of r.links) {
        const a = byId.get(l.article);
        const dx = p.x - a.px;
        const dy = p.y - a.py;
        const len = Math.hypot(dx, dy) || 1;
        const rim = edgeOf(a, dx / len, dy / len);
        l.line.setAttribute('x1', a.px + (dx / len) * rim);
        l.line.setAttribute('y1', a.py + (dy / len) * rim);
        l.line.setAttribute('x2', p.x - (dx / len) * 4);
        l.line.setAttribute('y2', p.y - (dy / len) * 4);
      }
    }
  }

  // Marks by kind: a plain square for a web page, a folded page for a PDF, a diamond for a DOI.
  const REF_SHAPES = {
    web: () => s('rect', { class: 'ref-mark', x: -3, y: -3, width: 6, height: 6 }),
    pdf: () => [s('path', { class: 'ref-mark', d: 'M-3,-4 H1.2 L3,-2.2 V4 H-3 Z' }), s('path', { class: 'ref-fold', d: 'M1.2,-4 V-2.2 H3' })],
    doi: () => s('path', { class: 'ref-mark', d: 'M0,-4.2 L4.2,0 L0,4.2 L-4.2,0 Z' }),
  };

  function buildRefs() {
    clear(refLinkLayer);
    clear(refLayer);
    refs = [...index.sources.values()].map((src) => {
      const shared = src.citedBy.length > 1;
      const r = { id: src.id, src, links: [] };
      r.numEl = s('text', { class: 'ref-num', x: 6, y: -5 });
      r.el = s(
        'g',
        {
          class: ['ref', `kind-${src.kind}`, shared && 'is-shared'],
          tabindex: '-1',
          role: 'button',
          'aria-label': T('Reference: {title}', { title: src.title }),
          dataset: { ref: src.id },
        },
        s('circle', { class: 'ref-hit', r: 9 }),
        (REF_SHAPES[src.kind] || REF_SHAPES.web)(),
        villageGlyph(src),
        r.numEl,
      );
      for (const article of src.citedBy) {
        const line = s('line', { class: 'ref-link' });
        r.links.push({ article, line });
        refLinkLayer.append(line);
      }
      refLayer.append(r.el);
      return r;
    });
    refById = new Map(refs.map((r) => [r.id, r]));
    hideRefCard(true);
  }

  // The card: hover a mark (or tap it on a touch screen) to see the source and open it.
  let cardRef = null;
  let cardPinned = false;
  let cardTimer = null;

  function showRefCard(r, { pinned = false } = {}) {
    clearTimeout(cardTimer);
    if (cardRef === r && !refCard.hidden) {
      cardPinned = cardPinned || pinned;
      return;
    }
    cardRef = r;
    cardPinned = pinned;
    const src = r.src;
    clear(refCard);
    const citers = src.citedBy.map((id) => index.byId.get(id)).filter(Boolean);
    append(
      refCard,
      h('p', { class: 'rc-kind', text: describeSource(src) }),
      h('p', { class: 'rc-title', text: src.title }),
      h(
        'p',
        { class: 'rc-cited' },
        h('span', { class: 'rc-label', text: `${T('cited by')} ` }),
        citers.map((a, i) => [
          i ? ', ' : '',
          h('button', {
            type: 'button',
            class: 'link-button',
            text: a.title,
            onclick: () => {
              hideRefCard(true);
              onSelect(a.id);
            },
          }),
        ]),
      ),
      /^https:\/\//.test(src.url)
        ? h('a', { class: 'rc-open', href: src.url, target: '_blank', rel: 'noopener nofollow ugc', referrerpolicy: 'no-referrer', text: src.kind === 'pdf' ? T('Open the PDF ↗') : T('Open reference ↗'), onclick: () => onSourceOpen(src.id) })
        : null,
      pinned ? h('button', { type: 'button', class: 'rc-close', 'aria-label': T('Close'), text: '×', onclick: () => hideRefCard(true) }) : null,
    );
    refCard.hidden = false;
    r.el.classList.add('is-pulse');
    positionRefCard();
  }

  function positionRefCard() {
    if (!cardRef || cardRef.px === undefined) return;
    const sx = cardRef.px * t.k + t.x;
    const sy = cardRef.py * t.k + t.y;
    const W = container.clientWidth;
    const H = container.clientHeight;
    const cw = refCard.offsetWidth;
    const ch = refCard.offsetHeight;
    let x = sx + 12;
    let y = sy - 14;
    if (x + cw > W - 8) x = sx - cw - 12;
    if (y + ch > H - 8) y = H - ch - 8;
    refCard.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
  }

  function hideRefCard(now = false) {
    clearTimeout(cardTimer);
    const hide = () => {
      if (cardRef) cardRef.el.classList.remove('is-pulse');
      cardRef = null;
      cardPinned = false;
      refCard.hidden = true;
    };
    if (now) hide();
    else cardTimer = setTimeout(hide, 280);
  }
  refCard.addEventListener('pointerenter', () => clearTimeout(cardTimer));
  refCard.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && !cardPinned && hideRefCard());
  refCard.addEventListener('keydown', (e) => e.key === 'Escape' && hideRefCard(true));

  const refFrom = (target) => {
    const el = target.closest?.('.ref');
    return el ? refById.get(el.dataset.ref) : null;
  };

  function activateRef(r, pointerType) {
    if (pointerType === 'mouse' && /^https:\/\//.test(r.src.url)) {
      // A click on the mark goes straight to the source, in a new tab.
      window.open(r.src.url, '_blank', 'noopener,noreferrer');
      onSourceOpen(r.id);
      return;
    }
    showRefCard(r, { pinned: true });
  }

  function buildElements() {
    clear(edgeLayer);
    clear(nodeLayer);
    buildRefs();
    for (const e of edges) {
      e.line = s('path', { class: 'edge-line' });
      e.flow = null;
      e.head = null;
      if (e.directed) {
        // Ideas flow along critiques, comments and building on; related ideas are simply joined.
        e.flow = s('path', { class: 'edge-flow' });
        // Each edge's particles start at a different phase so they don't march in step.
        e.flow.style.animationDelay = `${-((hash32(e.key) % 1000) / 1000) * 3.2}s`;
        e.head = s('path', { class: 'edge-head', d: `M0,-1 H-2 V-2 H-4 V-3 H${-HEAD} V3 H-4 V2 H-2 V1 H0 Z` });
      }
      e.el = s('g', { class: ['edge', `kind-${e.kind}`], dataset: { kind: e.kind } }, e.line, e.flow, e.head);
      edgeLayer.append(e.el);
    }
    const maxChars = container.clientWidth < 520 ? 26 : 48;
    for (const n of nodes) {
      const a = n.article;
      const label = a.title.length > maxChars ? `${a.title.slice(0, maxChars - 2).trimEnd()}…` : a.title;
      // The mark says what a piece does: a filled dot starts a thread (nothing upstream),
      // a ring builds on others, a second ring marks a hub, a dashed ring stands alone.
      const deg = degree(index, n.id);
      const role = deg === 0 ? 'alone' : index.parents.get(n.id).length === 0 ? 'origin' : 'builds';
      n.el = s(
        'g',
        {
          class: ['node', `role-${role}`, deg >= 4 && 'is-hub'],
          tabindex: '0',
          role: 'button',
          'aria-label': T('{title}, by {name}', { title: a.title, name: a.pen_name }),
          dataset: { id: n.id },
        },
        s('circle', { class: 'node-hit', r: Math.max(n.r + 6, 16) }),
        (n.plateauHit = s('circle', { class: 'plateau-hit', r: 0 })),
        square('node-halo', n.r + 7),
        deg >= 4 ? square('node-ring', n.r + 3.5) : null,
        square('node-dot', n.r),
        (n.markEl = s('rect', { class: 'node-mark' })),
        (n.labelEl = s('text', { class: 'node-label', x: n.r + 5, dy: '0.35em', text: label })),
      );
      n.labelSide = false;
      nodeLayer.append(n.el);
    }
  }

  function applyState() {
    const { selected, highlight: hl, filter } = state;
    const visible = (id) => !filter || filter.has(id);
    svg.classList.toggle('has-selection', Boolean(selected));
    for (const n of nodes) {
      const up = hl?.up.has(n.id) || false;
      const down = hl?.down.has(n.id) || false;
      const rel = (!up && !down && hl?.related.has(n.id)) || false;
      const isSel = n.id === selected;
      const faded = (selected && !isSel && !up && !down && !rel) || (!isSel && !visible(n.id));
      const c = n.el.classList;
      c.toggle('is-selected', isSel);
      c.toggle('is-up', up);
      c.toggle('is-down', down);
      c.toggle('is-related', rel);
      c.toggle('is-faded', Boolean(faded));
      // Read already: toned down, unless it's the selection or part of its lineage.
      const read = readIds.has(n.id) && !isSel && !up && !down && !rel;
      c.toggle('is-read', read);
      n.el.setAttribute('aria-pressed', isSel ? 'true' : 'false');
      if (n.plateauEl) {
        const pc = n.plateauEl.classList;
        pc.toggle('is-selected', isSel);
        pc.toggle('is-up', up);
        pc.toggle('is-down', down);
        pc.toggle('is-related', rel);
        pc.toggle('is-faded', Boolean(faded));
        pc.toggle('is-read', read);
      }
    }
    for (const e of edges) {
      const up = hl?.upEdges.has(e.key) || false;
      const down = hl?.downEdges.has(e.key) || false;
      const rel = hl?.relatedEdges.has(e.key) || false;
      const lit = up || down || rel;
      const faded = (selected && !lit) || !visible(e.source.id) || !visible(e.target.id);
      for (const c of [e.el.classList, e.trailEl?.classList].filter(Boolean)) {
        c.toggle('is-up', up);
        c.toggle('is-down', down);
        c.toggle('is-related', rel);
        c.toggle('is-faded', Boolean(faded) && !lit);
      }
    }
    // References: the selected piece's own are drawn darker, with their [n] numbers.
    const numbers = new Map(((selected && index.citations.get(selected)) || []).map((c) => [c.source, c.n]));
    for (const r of refs) {
      const active = numbers.has(r.id);
      const anyVisible = r.src.citedBy.some(visible);
      r.el.classList.toggle('is-active', active);
      r.el.classList.toggle('is-faded', (Boolean(selected) && !active) || !anyVisible);
      r.numEl.textContent = active ? String(numbers.get(r.id)) : '';
      for (const l of r.links) {
        const on = active && l.article === selected;
        l.line.classList.toggle('is-active', on);
        l.line.classList.toggle('is-faded', (Boolean(selected) && !on) || !visible(l.article));
      }
    }
    scheduleLabels();
  }

  // --- data ------------------------------------------------------------------

  /**
   * Replaces the graph. On first load the layout is computed to rest before
   * drawing (stable between visits). Later updates keep existing positions
   * and let the map visibly re-settle.
   */
  function setData(graphIndex, { animate = false, map: doc, labels: names } = {}) {
    index = graphIndex;
    if (names !== undefined) labels = names;
    if (doc) mapDoc = { autoRivers: doc.autoRivers !== false, themes: doc.themes || [], rivers: doc.rivers || [], positions: doc.positions || {} };
    const riverThemes = new Set(layoutRivers().map((r) => r.theme));
    const previous = byId;
    const articles = [...index.byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
    nodes = articles.map((article) => {
      const old = previous.get(article.id);
      const placed = mapDoc.positions[article.id];
      const n = { id: article.id, article, r: nodeRadius(degree(index, article.id)), room: plateauRoom(article.words) };
      if (old) Object.assign(n, { x: old.x, y: old.y });
      // Placed by the admin: it stays exactly there, whatever the layout does.
      if (placed) Object.assign(n, { fx: placed[0], fy: placed[1], pinned: true, ...(old || animate ? {} : { x: placed[0], y: placed[1] }) });
      n.themes = (article.tags || []).filter((tag) => riverThemes.has(tag));
      return n;
    });
    byId = new Map(nodes.map((n) => [n.id, n]));
    // New nodes start beside an existing neighbour so they fly in from somewhere sensible.
    for (const n of nodes) {
      if (n.x !== undefined || !previous.size) continue;
      const near = neighbours(index, n.id).map((x) => byId.get(x.id)).find((m) => m && m.x !== undefined);
      if (near) Object.assign(n, { x: near.x + 30, y: near.y + 20 });
    }
    edges = index.edges.map((e) => ({ key: e.key, kind: e.kind, directed: e.directed, source: byId.get(e.source), target: byId.get(e.target) }));

    if (simulation) simulation.stop();
    const aspect = (container.clientWidth || 1) / (container.clientHeight || 1);
    simulation = createSimulation(nodes, index, { portrait: aspect < 1, aspect, rivers: layoutRivers(), ...layout });
    // Every node has a drawn position from the start, so nothing scheduled before
    // the first frame (labels, reference marks) ever sees an undefined one.
    for (const n of nodes) {
      n.px = n.x * stretch.x;
      n.py = n.y * stretch.y;
    }
    simulation.on('tick', drawPositions);
    landscapeReady = false;
    buildElements();
    for (const n of nodes) n.el?.classList.toggle('is-pinned', Boolean(n.pinned));
    applyState();

    if (animate && previous.size) {
      // Re-settle from the current layout, then glide every node to its new place.
      const from = nodes.map((n) => ({ x: n.x, y: n.y }));
      settle(simulation, 0.5);
      const to = nodes.map((n) => ({ x: n.x, y: n.y }));
      tween(from, to);
    } else {
      settle(simulation);
      computeStretch();
      drawPositions();
    }
    if (plateauOn()) reshapeLandscape();
  }

  let tweenFrame = null;
  function tween(from, to, duration = 900) {
    if (tweenFrame) cancelAnimationFrame(tweenFrame);
    nodes.forEach((n, i) => Object.assign(n, { goalX: to[i].x, goalY: to[i].y }));
    if (prefersReducedMotion()) return drawPositions();
    const start = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const e = 1 - (1 - p) ** 3;
      nodes.forEach((n, i) => {
        n.x = from[i].x + (to[i].x - from[i].x) * e;
        n.y = from[i].y + (to[i].y - from[i].y) * e;
      });
      drawPositions();
      tweenFrame = p < 1 ? requestAnimationFrame(step) : null;
    };
    tweenFrame = requestAnimationFrame(step);
  }

  // --- view ------------------------------------------------------------------

  const size = () => ({ w: container.clientWidth, h: container.clientHeight });

  function animateTo(target, duration = 450) {
    if (animation) cancelAnimationFrame(animation);
    if (prefersReducedMotion() || duration === 0) {
      t = target;
      applyTransform();
      return;
    }
    const from = { ...t };
    const start = performance.now();
    const step = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const e = p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
      // Interpolate zoom geometrically so it feels even.
      const k = from.k * (target.k / from.k) ** e;
      t = { k, x: from.x + (target.x - from.x) * e, y: from.y + (target.y - from.y) * e };
      applyTransform();
      animation = p < 1 ? requestAnimationFrame(step) : null;
    };
    animation = requestAnimationFrame(step);
  }

  /** The part of the screen not covered by the reading panel. */
  function visibleArea() {
    const { w, h: height } = size();
    const inset = insets();
    const top = inset.top || 0;
    return { x: 0, y: top, w: Math.max(120, w - inset.right), h: Math.max(120, height - top - inset.bottom) };
  }

  function fit({ ids = null, duration = 450, maxK = 1.6 } = {}) {
    const list = ids ? nodes.filter((n) => ids.has(n.id)) : nodes;
    if (!list.length && (ids || nodes.length)) return;
    const area = visibleArea();
    const pad = Math.max(16, Math.min(60, area.w * 0.07, area.h * 0.07));
    const labelRoom = Math.min(90, area.w * 0.18); // screen pixels kept free on the right for labels
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const onPlateaus = plateauOn() && landscapeReady;
    for (const n of list) {
      // A plateau reaches out to 1.28 R at most.
      const r = onPlateaus ? n.R * 1.28 : n.r;
      minX = Math.min(minX, n.px - r);
      maxX = Math.max(maxX, n.px + r);
      minY = Math.min(minY, n.py - r);
      maxY = Math.max(maxY, n.py + r);
    }
    if (!list.length) {
      // A blank map: frame the middle, where the first pieces will settle, and any rivers painted for them.
      [minX, maxX, minY, maxY] = [-450, 450, -300, 300];
      for (const r of plateauOn() ? drawnRivers() : [])
        for (const q of r.points) {
          minX = Math.min(minX, q.x - 40);
          maxX = Math.max(maxX, q.x + 40);
          minY = Math.min(minY, q.y - 40);
          maxY = Math.max(maxY, q.y + 40);
        }
    }
    const room = onPlateaus ? 0 : labelRoom;
    const k = clampK(Math.min((area.w - pad * 2 - room) / (maxX - minX || 1), (area.h - pad * 2) / (maxY - minY || 1), maxK));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    animateTo({ k, x: area.x + (area.w - room) / 2 - cx * k, y: area.y + area.h / 2 - cy * k }, duration);
  }

  function flyTo(id, { duration = 500 } = {}) {
    const n = byId.get(id);
    if (!n) return;
    const area = visibleArea();
    const k = clampK(Math.max(t.k, 1.1));
    // Aim at where the node is heading if the map is still gliding into place.
    const x = (tweenFrame ? n.goalX : n.x) * stretch.x;
    const y = (tweenFrame ? n.goalY : n.y) * stretch.y;
    animateTo({ k, x: area.x + area.w / 2 - x * k, y: area.y + area.h / 2 - y * k }, duration);
  }

  const clampK = (k) => Math.min(MAX_K, Math.max(MIN_K, k));

  function zoomAround(px, py, factor) {
    const k = clampK(t.k * factor);
    const f = k / t.k;
    t = { k, x: px - (px - t.x) * f, y: py - (py - t.y) * f };
    applyTransform();
  }

  function zoomBy(factor) {
    const area = visibleArea();
    if (animation) cancelAnimationFrame(animation);
    zoomAround(area.w / 2, area.h / 2, factor);
  }

  // --- tooltip ---------------------------------------------------------------

  function showTooltip(n, clientX, clientY) {
    const a = n.article;
    clear(tooltip);
    append(
      tooltip,
      h('strong', { class: 'tt-title', text: a.title }),
      h('span', { class: 'tt-by' }, byline(a)),
      a.summary ? h('span', { class: 'tt-summary', text: a.summary }) : null,
    );
    tooltip.hidden = false;
    const rect = container.getBoundingClientRect();
    const tw = tooltip.offsetWidth;
    const th = tooltip.offsetHeight;
    let x = clientX - rect.left + 14;
    let y = clientY - rect.top + 14;
    if (x + tw > rect.width - 8) x = clientX - rect.left - tw - 14;
    if (y + th > rect.height - 8) y = clientY - rect.top - th - 14;
    tooltip.style.transform = `translate(${Math.max(8, x)}px, ${Math.max(8, y)}px)`;
  }
  const hideTooltip = () => (tooltip.hidden = true);

  // --- input -----------------------------------------------------------------

  const pointers = new Map();
  let gesture = null;

  const local = (e) => {
    const rect = svg.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  // Screen point -> simulation coordinates (undoing zoom, pan and stretch).
  const toMap = (p) => ({ x: (p.x - t.x) / t.k / stretch.x, y: (p.y - t.y) / t.k / stretch.y });
  const nodeFrom = (target) => {
    const el = target.closest?.('.node');
    return el ? byId.get(el.dataset.id) : null;
  };

  function startPinch() {
    const [a, b] = [...pointers.values()];
    if (gesture?.type === 'node' && gesture.dragging) releaseNode(gesture.node);
    gesture = { type: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, t0: { ...t } };
  }

  function releaseNode(n) {
    if (!n.pinned) {
      n.fx = null;
      n.fy = null;
    }
    simulation.alphaTarget(0);
  }

  /** The admin dropped a piece: it stays where it was put, and the editor records it. */
  function placeNode(n) {
    n.pinned = true;
    n.el?.classList.add('is-pinned');
    simulation.alphaTarget(0);
    editing?.onPlace?.(n.id, { x: n.fx, y: n.fy });
  }

  svg.addEventListener('pointerdown', (e) => {
    lastTouched = performance.now();
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (animation) cancelAnimationFrame(animation);
    pointers.set(e.pointerId, local(e));
    svg.setPointerCapture(e.pointerId);
    hideTooltip();
    if (pointers.size === 2) return startPinch();
    if (pointers.size > 2) return;
    const p = local(e);
    const n = nodeFrom(e.target);
    const r = n ? null : refFrom(e.target);
    if (!r && !refCard.contains(e.target) && cardPinned) hideRefCard(true);
    // A press on a reference mark is a tap unless it moves; then it pans like the background.
    const river = editing?.tool === 'erase' ? e.target.closest?.('[data-river]')?.dataset.river : null;
    if (editing?.tool === 'paint' && !n) {
      // The admin paints a river: the stroke follows the pointer until it lifts.
      gesture = { type: 'paint', points: [toMap(p)], last: p };
      drawStroke(gesture.points);
      return;
    }
    if (river) {
      gesture = { type: 'erase', river };
      return;
    }
    gesture = n
      ? { type: 'node', node: n, start: p, t0: { ...t }, dragging: false }
      : { type: 'pan', start: p, t0: { ...t }, moved: false, ref: r };
  });

  function drawStroke(points) {
    clear(paintLayer);
    if (points.length < 2) return;
    paintLayer.append(s('path', { class: 'paint-stroke', d: `M${points.map((q) => `${q.x * stretch.x},${q.y * stretch.y}`).join(' L')}` }));
  }

  svg.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) {
      if (e.pointerType === 'mouse' && !gesture) {
        const n = nodeFrom(e.target);
        if (n) showTooltip(n, e.clientX, e.clientY);
        else hideTooltip();
        const r = n ? null : refFrom(e.target);
        if (r) {
          clearTimeout(cardTimer);
          if (cardRef !== r) cardTimer = setTimeout(() => showRefCard(r), 90);
        } else if (!refCard.hidden && !cardPinned) hideRefCard();
        else if (refCard.hidden) clearTimeout(cardTimer);
      }
      return;
    }
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (!gesture) return;
    if (gesture.type === 'pinch' && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const k = clampK(gesture.t0.k * (dist / gesture.dist));
      const anchor = { x: (gesture.mid.x - gesture.t0.x) / gesture.t0.k, y: (gesture.mid.y - gesture.t0.y) / gesture.t0.k };
      t = { k, x: mid.x - anchor.x * k, y: mid.y - anchor.y * k };
      applyTransform();
    } else if (gesture.type === 'pan') {
      const dx = p.x - gesture.start.x;
      const dy = p.y - gesture.start.y;
      if (Math.hypot(dx, dy) > 3) gesture.moved = true;
      t = { k: t.k, x: gesture.t0.x + dx, y: gesture.t0.y + dy };
      applyTransform();
    } else if (gesture.type === 'paint') {
      if (Math.hypot(p.x - gesture.last.x, p.y - gesture.last.y) < 3) return;
      gesture.last = p;
      gesture.points.push(toMap(p));
      drawStroke(gesture.points);
    } else if (gesture.type === 'node') {
      const dist = Math.hypot(p.x - gesture.start.x, p.y - gesture.start.y);
      if (!gesture.dragging && dist > 5) {
        if (editing?.tool !== 'move') {
          // Only the admin, in the map editor, moves pieces: for everyone else a drag pans the map.
          gesture = { type: 'pan', start: gesture.start, t0: gesture.t0, moved: true };
          t = { k: t.k, x: gesture.t0.x + p.x - gesture.start.x, y: gesture.t0.y + p.y - gesture.start.y };
          applyTransform();
          return;
        }
        gesture.dragging = true;
        svg.classList.add('dragging');
        simulation.alphaTarget(0.25).restart();
      }
      if (gesture.dragging) {
        const m = toMap(p);
        gesture.node.fx = m.x;
        gesture.node.fy = m.y;
      }
    }
  });

  function endPointer(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (gesture?.type === 'pinch') {
      // Lifting one finger of a pinch shouldn't turn into a tap.
      gesture = pointers.size ? { type: 'pan', start: [...pointers.values()][0], t0: { ...t }, moved: true } : null;
      return;
    }
    if (gesture?.type === 'paint') {
      const points = gesture.points;
      gesture = null;
      clear(paintLayer);
      const length = points.reduce((sum, q, i) => (i ? sum + Math.hypot(q.x - points[i - 1].x, q.y - points[i - 1].y) : 0), 0);
      if (e.type === 'pointerup' && points.length >= 2 && length > 24) editing?.onPaint?.(points);
      return;
    }
    if (gesture?.type === 'erase') {
      if (e.type === 'pointerup') editing?.onErase?.(gesture.river);
      gesture = null;
      return;
    }
    if (gesture?.type === 'node') {
      if (gesture.dragging) placeNode(gesture.node);
      else if (editing && e.type === 'pointerup') {
        // In the editor a tap names the piece instead of opening it.
        showTooltip(gesture.node, e.clientX, e.clientY);
      } else if (e.type === 'pointerup') {
        // On touch screens the tap's follow-up click would land on whatever the
        // reading panel just put under the finger; cancel it (see touchend below).
        if (e.pointerType === 'touch') swallowClick = true;
        onSelect(gesture.node.id);
      }
      svg.classList.remove('dragging');
    } else if (gesture?.type === 'pan' && !gesture.moved && e.type === 'pointerup') {
      if (gesture.ref) {
        if (e.pointerType !== 'mouse') swallowClick = true;
        activateRef(gesture.ref, e.pointerType);
      } else onSelect(null);
    }
    gesture = null;
  }
  let swallowClick = false;
  svg.addEventListener('pointerup', endPointer);
  svg.addEventListener(
    'touchend',
    (e) => {
      if (swallowClick) e.preventDefault();
      swallowClick = false;
    },
    { passive: false },
  );
  svg.addEventListener('pointercancel', endPointer);
  svg.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && !gesture && hideTooltip());

  svg.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (animation) cancelAnimationFrame(animation);
      hideTooltip();
      if (!cardPinned) hideRefCard(true);
      const p = local(e);
      const unit = e.deltaMode === 1 ? 0.05 : e.deltaMode === 2 ? 0.5 : 0.0022;
      lastTouched = performance.now();
      zoomAround(p.x, p.y, Math.exp(-e.deltaY * unit));
    },
    { passive: false },
  );

  // In the editor, a double click on a placed piece lets the layout place it again.
  nodeLayer.addEventListener('dblclick', (e) => {
    const n = editing?.tool === 'move' ? nodeFrom(e.target) : null;
    if (n?.pinned) editing.onRelease?.(n.id);
  });

  nodeLayer.addEventListener('keydown', (e) => {
    const n = nodeFrom(e.target);
    if (n && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onSelect(n.id);
    }
  });
  nodeLayer.addEventListener('focusin', (e) => {
    const n = nodeFrom(e.target);
    if (n) n.el.classList.add('is-focus');
  });
  nodeLayer.addEventListener('focusout', (e) => {
    const n = nodeFrom(e.target);
    if (n) n.el.classList.remove('is-focus');
  });

  applyTransform();

  return {
    setData,
    /** The reader's shepherd (plateau layer): see shepherd.js. */
    shepherd,
    /** While reading: keep the shepherd in view as they walk. */
    follow(on) {
      following = on;
      if (on && shepherd.placed && plateauOn()) centerOn(shepherd.position);
    },
    /** Fly to the shepherd if on the landscape, else to the piece. */
    flyToReader(id, opts) {
      if (plateauOn() && shepherd.placed) {
        const p = shepherd.position;
        const area = visibleArea();
        // Close enough to see the shepherd and their herd (a little less on a small screen).
        const k = clampK(Math.max(t.k, area.w < 480 || area.h < 320 ? 1.7 : 2.2));
        animateTo({ k, x: area.x + area.w / 2 - p.x * k, y: area.y + area.h * 0.45 - p.y * k }, opts?.duration ?? 500);
      } else flyTo(id, opts);
    },
    /** 'network' or 'plateau': the same map, drawn as a network or as a landscape. */
    setMode,
    get mode() {
      return mode;
    },
    /** The generated landscape (plateau layer), for tests and debugging. */
    landscape: () => plateau.data(),
    /** Shows or hides the whole reference layer. */
    setRefsVisible(on) {
      svg.classList.toggle('refs-hidden', !on);
      if (!on) hideRefCard(true);
    },
    /** Briefly emphasises one reference mark (e.g. while its [n] is hovered in the reader). */
    highlightSource(id) {
      for (const r of refs) r.el.classList.toggle('is-pulse', r.id === id || r === cardRef);
    },
    setState(next) {
      state = { ...state, ...next };
      applyState();
    },
    fit,
    flyTo,
    zoomBy,
    focusNode: (id) => byId.get(id)?.el.focus({ preventScroll: true }),
    has: (id) => byId.has(id),
    get transform() {
      return { ...t };
    },
    positions: () => nodes.map((n) => ({ id: n.id, x: n.x, y: n.y, pinned: Boolean(n.pinned) })),
    /** The admin's themes, painted rivers and placed pieces changed: lay the map out again. */
    setMapDoc(doc, { animate = true } = {}) {
      if (index) setData(index, { animate, map: doc });
      else mapDoc = { autoRivers: doc.autoRivers !== false, themes: doc.themes || [], rivers: doc.rivers || [], positions: doc.positions || {} };
    },
    /** The ids of the pieces this reader has read: their plateaus and names are toned down. */
    setRead(ids) {
      readIds = new Set(ids);
      applyState();
    },
    /** The map editor: handlers, or null to close it. */
    setEditing(next) {
      editing = next;
      svg.classList.toggle('is-editing', Boolean(next));
      for (const tool of ['move', 'paint', 'erase']) svg.classList.toggle(`tool-${tool}`, next?.tool === tool);
      if (!next) clear(paintLayer);
    },
    setTool(tool) {
      if (!editing) return;
      editing.tool = tool;
      for (const name of ['move', 'paint', 'erase']) svg.classList.toggle(`tool-${name}`, tool === name);
    },
    particlePeriod: PARTICLE_PERIOD,
  };
}
