// The force-directed layout ("intelligent rearrangement").
//
//   1. repulsion between all nodes
//   2. springs along connections: critiques shortest, then comments, building on,
//      and related ideas longest (see public/js/connections.js)
//   3. weaker springs between similar articles (shared neighbours / tags)
//   4. a gentle push so targets sit right of (or below, on portrait screens) their sources
//   5. centering and collision
//
// Starting positions come from a hash of each id and the random source is
// seeded, so the same content always settles into the same map.

import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from '/vendor/d3-force.js';
import { seedPosition, seededRandom, similarityPairs } from './graph.js';
import { KINDS } from './connections.js';

function directionForce(links, axis, { strength = 0.05, gap = 50 } = {}) {
  const v = axis === 'x' ? 'vx' : 'vy';
  return (alpha) => {
    for (const l of links) {
      const lag = l.source[axis] + gap - l.target[axis];
      if (lag > 0) {
        const k = lag * strength * alpha;
        l.target[v] += k;
        l.source[v] -= k;
      }
    }
  };
}

/**
 * Builds a simulation over `nodes` (objects with id, r; x/y reused when present).
 * Returns the d3 simulation, already stopped.
 */
export const LAYOUT_DEFAULTS = {
  charge: -180, // repulsion between all nodes
  flowDistance: 110, // rest length of springs along flows (scaled per kind of connection)
  similarDistance: 170, // rest length of similarity springs
  similarStrength: 0.3, // multiplied by the similarity score s
  similarThreshold: 0.15,
  direction: 0.1, // upstream -> downstream nudge (kept weak so clusters still dominate)
  directionGap: 50,
  gravity: 0.035, // pull toward the centre
  aspect: 1, // screen width / height: the pull is stronger across the short side, so the map fills the screen
  collidePadding: 10,
};

export function createSimulation(nodes, index, { portrait = false, ...overrides } = {}) {
  const p = { ...LAYOUT_DEFAULTS, ...overrides };
  const ids = new Set(nodes.map((n) => n.id));
  for (const n of nodes) {
    if (n.x === undefined || n.y === undefined) Object.assign(n, seedPosition(n.id, nodes.length));
  }
  const links = index.edges
    .filter((e) => ids.has(e.source) && ids.has(e.target))
    .map((e) => ({ source: e.source, target: e.target, scale: KINDS[e.kind].distance / KINDS.builds_on.distance, directed: e.directed }));
  const flowLinks = links.filter((l) => l.directed);
  // d3's default link strength, 1 / min(degree), kept but nudged per kind.
  const deg = new Map();
  for (const e of index.edges) for (const end of [e.source, e.target]) deg.set(end, (deg.get(end) || 0) + 1);
  const degreeOf = (n) => deg.get(typeof n === 'object' ? n.id : n) || 1;
  const similarLinks = similarityPairs(index, { threshold: p.similarThreshold }).filter((p) => ids.has(p.source) && ids.has(p.target));

  return forceSimulation(nodes)
    .randomSource(seededRandom(20261126))
    .force('charge', forceManyBody().strength(p.charge).distanceMax(1000))
    .force('flows', forceLink(links).id((d) => d.id).distance((l) => p.flowDistance * l.scale).strength((l) => (l.scale < 1 ? 1.4 : l.scale > 1 ? 0.6 : 1) / Math.max(1, Math.min(degreeOf(l.source), degreeOf(l.target)))))
    .force('similar', forceLink(similarLinks).id((d) => d.id).distance(p.similarDistance).strength((l) => p.similarStrength * l.s))
    .force('direction', directionForce(flowLinks, portrait ? 'y' : 'x', { strength: p.direction, gap: p.directionGap }))
    .force('collide', forceCollide((d) => d.r + p.collidePadding).iterations(2))
    .force('x', forceX(0).strength(p.gravity * Math.sqrt(Math.max(1, 1 / p.aspect))))
    .force('y', forceY(0).strength(p.gravity * Math.sqrt(Math.max(1, p.aspect))))
    .stop();
}

/**
 * Runs the simulation to rest without drawing (fast, and deterministic).
 * A lower start alpha re-settles an existing layout without reshuffling it.
 */
export function settle(simulation, startAlpha = 1) {
  const ticks = Math.ceil(Math.log(simulation.alphaMin() / startAlpha) / Math.log(1 - simulation.alphaDecay()));
  simulation.alpha(startAlpha);
  for (let i = 0; i < ticks; i++) simulation.tick();
  return simulation;
}
