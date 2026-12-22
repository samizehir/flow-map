// 8-bit copy of /js/shepherd.js: the same walking logic, with the shepherd drawn as a sprite.
// The reader as a shepherd on the plateau layer. As they read a piece, the
// shepherd walks the footpaths towards its plateau, as far along as they are
// through the text; opening a reference sends them straight to its village.
// Their herd (one animal per piece read to the end) follows behind.

import { s, clear } from '/js/dom.js';
import { hash32, neighbours } from '/js/graph.js';
import { cleanOutfit, colourHex } from '/js/outfit.js';
import { P, outlined, snap, sprite } from './pixels.js';

// ---------------------------------------------------------------- the route (pure)

/**
 * The way from where the shepherd stands to a piece's plateau: along the
 * footpaths, by the fewest hops (paths can be walked either way); straight
 * across country if no path leads there.
 *
 *   from: { kind: 'article' | 'village', id }    to: article id
 *   pointOf(location) -> { x, y }                 where to stand on a plateau / in a village
 *   trailBetween(u, v) -> [{ x, y }]              the footpath from u's rim to v's rim
 * Returns the points to walk through, starting where the shepherd stands.
 */
export function planWalk({ index, from, to, pointOf, trailBetween }) {
  const start = pointOf(from);
  const end = pointOf({ kind: 'article', id: to });
  if (!start || !end) return [];
  if (from.kind === 'article' && from.id === to) return [end];
  const starts = from.kind === 'article' ? [from.id] : index.sources.get(from.id)?.citedBy || [];
  const near = (id) => neighbours(index, id).map((x) => x.id);
  const prev = new Map(starts.map((id) => [id, null]));
  const queue = [...starts];
  for (let head = 0; head < queue.length && !prev.has(to); head++) {
    for (const n of [...new Set(near(queue[head]))].sort()) {
      if (prev.has(n)) continue;
      prev.set(n, queue[head]);
      queue.push(n);
    }
  }
  if (!prev.has(to)) return [start, end]; // no path: across country
  const hops = [];
  for (let id = to; id !== null; id = prev.get(id)) hops.unshift(id);
  const points = [start];
  if (from.kind === 'village') points.push(pointOf({ kind: 'article', id: hops[0] }));
  for (let i = 0; i < hops.length - 1; i++) points.push(...(trailBetween(hops[i], hops[i + 1]) || []));
  points.push(end);
  return points;
}

export function measure(points) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  return { points, cum, total: cum[cum.length - 1] };
}

/** The point a share p (0..1) of the way along. */
export function pointAt({ points, cum, total }, p) {
  if (points.length === 1 || total === 0) return { ...points[points.length - 1] };
  const d = Math.max(0, Math.min(1, p)) * total;
  let i = 1;
  while (i < cum.length - 1 && cum[i] < d) i++;
  const span = cum[i] - cum[i - 1] || 1;
  const t = (d - cum[i - 1]) / span;
  return { x: points[i - 1].x + (points[i].x - points[i - 1].x) * t, y: points[i - 1].y + (points[i].y - points[i - 1].y) * t };
}

// ---------------------------------------------------------------- pictures (8-bit)

// The shepherd as a sprite, facing right, feet on the last body row. The top
// two rows hold the hat; the crook is the W column with its hook.
const BODY = [
  '...........',
  '...........',
  '........WW.',
  '...FFF..W.W',
  '...FFE..W..',
  '...FFF..W..',
  '..CTTTC.W..',
  '.CCTTTCAW..',
  '.CCLLLC.W..',
  '.CCTTTC.W..',
  '..CTTTC.W..',
  '...K.K..W..',
  '...K.K..W..',
  '...KK.KKW..',
];
// Rows 0 to 2 for each hat (laid over the body's first three rows).
const HATS_8BIT = {
  straw: ['...........', '...HHH.....', '.HHHHHHH...'],
  felt: ['...HHH.....', '...HHH.....', '..HHHHH....'],
  cap: ['...........', '...HHH.....', '...HHHHH...'],
  beanie: ['....H......', '...HHH.....', '...HHH.....'],
  none: ['...........', '...........', '...RRR.....'],
};
const SHEPHERD_KEY = {
  H: 'sh-hat',
  R: 'sh-hair',
  F: 'sh-face',
  E: 'sh-eye',
  C: 'sh-cloak',
  T: 'sh-tunic',
  L: 'sh-belt',
  A: 'sh-face',
  W: 'sh-crook',
  K: 'sh-legs',
  k: 'sh-outline',
  S: 'sh-shadow',
};

function shepherdRows(hat) {
  const top = HATS_8BIT[hat] || HATS_8BIT.straw;
  const rows = BODY.map((line, i) => {
    if (i > 2) return line;
    // The hat goes over the body; the crook's hook stays.
    let out = '';
    for (let c = 0; c < line.length; c++) out += top[i][c] !== '.' ? top[i][c] : line[c];
    return out;
  });
  return [...outlined(rows, 'k'), '...SSSSSSS....'];
}

const SPRITE_ROWS = 17; // 14 body rows, the outline above and below, the shadow
const SPRITE_W = 13;
const ANCHOR = { ax: 5, ay: 15 };

/** The shepherd, drawn standing at (0, 0), facing right, in the given outfit's hat. */
export function shepherdGlyph(outfit) {
  const o = cleanOutfit(outfit);
  return s('g', { class: 'shepherd-body px-sprite' }, sprite(shepherdRows(o.hat), SHEPHERD_KEY, ANCHOR));
}

/** Sets the outfit's colours on an element that holds shepherd glyphs (as CSS variables). */
export function wearColours(el, outfit) {
  const o = cleanOutfit(outfit);
  el.style.setProperty('--sh-hat', colourHex(o.hatColour));
  el.style.setProperty('--sh-tunic', colourHex(o.tunic));
  el.style.setProperty('--sh-cloak', colourHex(o.cloak));
}

/** A small picture of the shepherd for the page (the panel, the reading rail). */
export function shepherdAvatar(outfit, { size = 28, className = 'shepherd-avatar' } = {}) {
  const x0 = -ANCHOR.ax * P;
  const y0 = -ANCHOR.ay * P;
  const svg = s(
    'svg',
    { class: className, viewBox: `${x0} ${y0} ${SPRITE_W * P} ${SPRITE_ROWS * P}`, width: size, height: Math.round((size * SPRITE_ROWS) / SPRITE_W), 'aria-hidden': 'true', focusable: 'false', 'shape-rendering': 'crispEdges' },
    shepherdGlyph(outfit),
  );
  wearColours(svg, outfit);
  return svg;
}

// ---------------------------------------------------------------- the walker

const MAX_SHOWN = 24; // more than this follow along as a count by the shepherd

/**
 *   layer: an SVG group to draw in
 *   locate(location) -> { x, y } | null     where a plateau or village is now
 *   trail(u, v) -> points | null            the footpath between two pieces
 *   getIndex() -> the graph index
 *   animalGlyph(animal) -> SVG element
 *   onMove({ x, y })                        after every step (for the camera)
 */
export function createShepherd({ layer, locate, trail, getIndex, animalGlyph, onMove = () => {} }) {
  const herdLayer = s('g', { class: 'shepherd-herd' });
  const count = s('text', { class: 'herd-count', x: 0, y: -27, 'text-anchor': 'middle' });
  let outfit = cleanOutfit(null);
  const flip = s('g', {}, shepherdGlyph(outfit));
  const figure = s('g', { class: 'shepherd', hidden: true }, flip, count);
  wearColours(figure, outfit);
  layer.append(herdLayer, figure);

  let at = null; // where the shepherd last stood: { kind, id }
  let pos = null;
  let walk = null; // { from, to, p0, points, cum, total }
  let crumbs = []; // the trail behind the shepherd, newest first, for the herd to follow
  let followers = [];
  let gathered = true;
  let idleTimer = null;
  let travel = null;

  function draw() {
    // SVG elements have no `hidden` property: set the attribute (styled display: none).
    figure.toggleAttribute('hidden', !pos);
    if (!pos) return;
    figure.style.transform = `translate(${snap(pos.x, P)}px, ${snap(pos.y, P)}px)`;
    layoutHerd();
  }

  function stepTo(p) {
    if (pos) {
      const dx = p.x - pos.x;
      if (Math.abs(dx) > 0.3) flip.setAttribute('transform', dx < 0 ? 'scale(-1,1)' : '');
      const last = crumbs[0];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 2) crumbs.unshift({ x: p.x, y: p.y });
      if (crumbs.length > 400) crumbs.length = 400;
      if (Math.hypot(dx, p.y - pos.y) > 0.2) {
        gathered = false;
        figure.classList.add('walking');
        herdLayer.classList.add('walking');
        clearTimeout(idleTimer);
        // Once the shepherd stands still for a moment, the herd gathers round to graze.
        idleTimer = setTimeout(() => {
          gathered = true;
          figure.classList.remove('walking');
          herdLayer.classList.remove('walking');
          layoutHerd();
        }, 900);
      }
    } else crumbs = [{ x: p.x, y: p.y }];
    pos = { x: p.x, y: p.y };
    draw();
    onMove(pos);
  }

  /** Where each animal goes: strung out behind along the trail, or gathered round. */
  function layoutHerd() {
    if (!pos) return;
    const shown = followers.slice(-MAX_SHOWN);
    count.textContent = followers.length > MAX_SHOWN ? `×${followers.length}` : '';
    shown.forEach((f, i) => {
      const side = ((hash32(f.id) % 100) / 100 - 0.5) * 7;
      let x;
      let y;
      if (gathered || crumbs.length < 2) {
        const a = i * 2.39996 + 2.2;
        const r = 9 + 4.2 * Math.sqrt(i);
        x = pos.x + Math.cos(a) * r;
        y = pos.y + Math.sin(a) * r * 0.65;
      } else {
        // Walk back along the trail behind the shepherd.
        let want = 11 + i * 7.5;
        let k = 0;
        let px = crumbs[0].x;
        let py = crumbs[0].y;
        for (k = 1; k < crumbs.length; k++) {
          const d = Math.hypot(crumbs[k].x - px, crumbs[k].y - py);
          if (d >= want) {
            px += ((crumbs[k].x - px) * want) / d;
            py += ((crumbs[k].y - py) * want) / d;
            want = 0;
            break;
          }
          want -= d;
          px = crumbs[k].x;
          py = crumbs[k].y;
        }
        x = px + side * 0.4;
        y = py + side * 0.6;
      }
      f.el.style.transform = `translate(${x}px, ${y}px)`;
    });
    followers.forEach((f, i) => (f.el.style.display = i >= followers.length - MAX_SHOWN ? '' : 'none'));
  }

  function plan(from, to) {
    const index = getIndex();
    const points = planWalk({
      index,
      from,
      to,
      pointOf: locate,
      trailBetween: trail,
    });
    return points.length ? measure(points) : null;
  }

  const api = {
    get placed() {
      return Boolean(pos);
    },
    get position() {
      return pos ? { ...pos } : null;
    },
    get at() {
      return at;
    },
    get walking() {
      return walk ? { to: walk.to } : null;
    },

    /** Stand at a plateau or village straight away. */
    placeAt(location) {
      at = location;
      walk = null;
      const p = locate(location);
      if (!p) return;
      crumbs = [];
      pos = null;
      stepTo(p);
    },

    /**
     * Set off for a piece's plateau. Progress then moves the shepherd along the
     * way; `fromProgress` is how far through the piece the reader already is
     * (after a detour to a village, the rest of the reading covers the rest of the walk).
     */
    headTo(articleId, { fromProgress = 0 } = {}) {
      if (!pos) {
        api.placeAt({ kind: 'article', id: articleId });
        return;
      }
      cancelTravel();
      // Halfway along a path: carry on from wherever the shepherd is.
      const from = walk && walk.lastP > 0 && walk.lastP < 1 ? (walk.lastP < 0.5 ? walk.from : { kind: 'article', id: walk.to }) : at;
      const route = from ? plan(from, articleId) : null;
      if (!route) return;
      const points = walk && walk.lastP > 0 && walk.lastP < 1 ? [pos, ...route.points] : [pos, ...route.points.slice(1)];
      walk = { from, to: articleId, p0: Math.min(0.95, fromProgress), lastP: 0, ...measure(points) };
    },

    /** p: how far through the piece the reader is (0..1). */
    setProgress(p) {
      if (!walk) return;
      const q = Math.max(0, Math.min(1, (p - walk.p0) / (1 - walk.p0)));
      walk.lastP = q;
      stepTo(pointAt(walk, q));
      if (q >= 1) at = { kind: 'article', id: walk.to };
    },

    /** Straight to a reference's village (a short walk, not tied to reading). */
    visitVillage(sourceId) {
      const target = locate({ kind: 'village', id: sourceId });
      if (!target) return Promise.resolve();
      at = { kind: 'village', id: sourceId };
      walk = null;
      if (!pos) {
        api.placeAt(at);
        return Promise.resolve();
      }
      cancelTravel();
      const from = { ...pos };
      const route = measure([from, target]);
      const duration = Math.max(500, Math.min(1800, route.total * 9));
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        stepTo(target);
        return Promise.resolve();
      }
      return new Promise((resolve) => {
        const begin = performance.now();
        const frame = (now) => {
          const t = Math.min(1, (now - begin) / duration);
          stepTo(pointAt(route, t));
          if (t < 1) travel = requestAnimationFrame(frame);
          else {
            travel = null;
            resolve();
          }
        };
        travel = requestAnimationFrame(frame);
      });
    },

    /** The landscape was regrown: find the way again on the new ground. */
    refresh() {
      if (walk) {
        const keep = walk;
        const route = plan(keep.from, keep.to);
        if (route) {
          walk = { ...keep, ...route };
          stepTo(pointAt(walk, keep.lastP));
          return;
        }
      }
      if (at) {
        const p = locate(at);
        if (p) {
          crumbs = [];
          pos = null;
          stepTo(p);
        }
      }
    },

    /** The hat and clothes (see outfit.js). */
    setOutfit(next) {
      outfit = cleanOutfit(next);
      clear(flip);
      flip.append(shepherdGlyph(outfit));
      wearColours(figure, outfit);
    },

    /** The herd: [{ id, kind }], oldest first. New animals join beside the shepherd. */
    setHerd(animals) {
      const have = new Map(followers.map((f) => [f.id, f]));
      const next = [];
      for (const a of animals) {
        let f = have.get(a.id);
        if (!f) {
          const el = s('g', { class: 'follower', dataset: { animal: a.kind } }, animalGlyph({ x: 0, y: 0, kind: a.kind, flip: hash32(a.id) % 2 === 0, delay: (hash32(a.id, 9) % 600) / 100, collar: true }));
          if (pos) el.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
          herdLayer.append(el);
          f = { id: a.id, kind: a.kind, el };
        }
        have.delete(a.id);
        next.push(f);
      }
      for (const gone of have.values()) gone.el.remove();
      followers = next;
      // Let the newcomer appear at the shepherd's feet before trotting to its place.
      requestAnimationFrame(layoutHerd);
    },

    clear() {
      cancelTravel();
      clear(herdLayer);
      followers = [];
      pos = null;
      at = null;
      walk = null;
      draw();
    },
  };

  function cancelTravel() {
    if (travel) cancelAnimationFrame(travel);
    travel = null;
  }

  return api;
}
