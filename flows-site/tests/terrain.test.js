import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex } from '../public/js/graph.js';
import { bridges, herd, plateauRadii, plateauRoom, plateauShape, wantedRadius, rimDistance, riverOutline, routeRivers, RIVER, scatterMountains, trailPoints, villageLayout, villageRadius, closedPath, openPath } from '../public/js/terrain.js';
import { SAMPLE_ARTICLES, SAMPLE_FLOWS } from '../lib/samples.js';
import { countWords } from '../public/js/words.js';

const index = buildIndex(
  SAMPLE_ARTICLES.map(({ id, title, tags, body }) => ({ id, title, tags, words: countWords(body) })),
  SAMPLE_FLOWS.map(([source, target]) => ({ source, target })),
);

// A stand-in for the drawn layout: the sample pieces on a loose grid.
function landscape() {
  const ids = [...index.byId.keys()].sort();
  const nodes = ids.map((id, i) => ({ id, x: (i % 4) * 150 + (Math.floor(i / 4) % 2) * 30, y: Math.floor(i / 4) * 135, words: index.byId.get(id).words }));
  const radii = plateauRadii(nodes);
  const plateaus = nodes.map((n) => ({ id: n.id, x: n.x, y: n.y, shape: plateauShape(n.id, radii.get(n.id)) }));
  const byId = new Map(plateaus.map((p) => [p.id, p]));
  const trails = index.edges.map((e) => ({ key: e.key, points: trailPoints(byId.get(e.source), byId.get(e.target)), half: 14 }));
  const rivers = routeRivers({ plateaus });
  const valleys = [...trails, ...rivers.map((r, i) => ({ key: `river${i}`, points: r.points, half: Math.max(...r.widths) / 2 + 12 }))];
  return { nodes, plateaus, byId, trails, rivers, valleys };
}

test('plateaus grow with word count and never reach a neighbour', () => {
  const { nodes, plateaus } = landscape();
  const sizes = new Map(plateaus.map((p) => [p.id, p.shape.R]));
  for (const a of plateaus)
    for (const b of plateaus) {
      if (a === b) continue;
      assert.ok(a.shape.R * 1.28 + b.shape.R * 1.28 < Math.hypot(a.x - b.x, a.y - b.y), `${a.id} and ${b.id} overlap`);
    }
  // With room to spare, more words means a bigger plateau: area grows with the word count.
  const roomy = plateauRadii([
    { id: 'a', x: 0, y: 0, words: 100 },
    { id: 'b', x: 2000, y: 0, words: 2500 },
    { id: 'c', x: 4000, y: 0, words: 0 },
  ]);
  assert.ok(roomy.get('b') > roomy.get('a') && roomy.get('a') > roomy.get('c'));
  assert.equal(roomy.get('b'), wantedRadius(2500));
  assert.equal(nodes.length, sizes.size);
  // Neighbours placed room(a) + room(b) apart both reach full size.
  const d = plateauRoom(300) + plateauRoom(5000);
  const pair = plateauRadii([
    { id: 'x', x: 0, y: 0, words: 300 },
    { id: 'y', x: d, y: 0, words: 5000 },
  ]);
  assert.ok(Math.abs(pair.get('x') - wantedRadius(300)) < 1e-9 && Math.abs(pair.get('y') - wantedRadius(5000)) < 1e-9);
  // Too close: they share the gap in proportion, still clear of each other.
  const tight = plateauRadii([
    { id: 'x', x: 0, y: 0, words: 300 },
    { id: 'y', x: 100, y: 0, words: 5000 },
  ]);
  assert.ok(tight.get('y') > tight.get('x') && (tight.get('x') + tight.get('y')) * 1.28 < 100);
});

test('words are counted the same on the server and in the reader', () => {
  assert.equal(countWords('Hello, world. It’s a well-known [link text](https://example.com/a-b-c) [1].'), 7);
  assert.equal(countWords('## A heading\n\n- one\n- two\n\n> quoted *words* here'), 7);
  assert.equal(countWords(''), 0);
  assert.equal(countWords('See https://example.com/long/address for more'), 4);
  assert.equal(countWords('漢字かな'), 4);
});

test('plateau outlines sprawl within 0.72R..1.28R and are the same every time', () => {
  const shape = plateauShape('sample0006', 50);
  for (let a = 0; a < Math.PI * 2; a += 0.05) {
    const r = shape.radiusAt(a);
    assert.ok(r >= 50 * 0.72 && r <= 50 * 1.28, `radius ${r}`);
  }
  assert.equal(closedPath(plateauShape('sample0006', 50).outline), closedPath(shape.outline));
  assert.notEqual(closedPath(plateauShape('sample0007', 50).outline), closedPath(shape.outline));
});

test('footpaths run from rim to rim, outside both plateaus', () => {
  const { byId } = landscape();
  for (const e of index.edges) {
    const a = byId.get(e.source);
    const b = byId.get(e.target);
    const pts = trailPoints(a, b);
    const [first, last] = [pts[0], pts[pts.length - 1]];
    assert.ok(rimDistance(a, first.x, first.y) > 0 && rimDistance(a, first.x, first.y) < 6, `${e.key} starts at the rim`);
    assert.ok(rimDistance(b, last.x, last.y) > 0 && rimDistance(b, last.x, last.y) < 6, `${e.key} ends at the rim`);
    assert.ok(openPath(pts).startsWith('M'));
  }
});

test('rivers follow the long valleys edge to edge, never touching a plateau', () => {
  const { plateaus, rivers } = landscape();
  assert.ok(rivers.length >= 1 && rivers.length <= 3, `${rivers.length} rivers`);
  const top = Math.min(...plateaus.map((p) => p.y - p.shape.R * 1.28));
  const bottom = Math.max(...plateaus.map((p) => p.y + p.shape.R * 1.28));
  for (const r of rivers) {
    for (const q of r.points) for (const p of plateaus) assert.ok(rimDistance(p, q.x, q.y) > RIVER.clearance * 0.6, 'a river runs onto a plateau');
    // This sample map is wider than tall, so rivers cross it top to bottom, past the outer plateaus.
    assert.ok(r.points[0].y < top && r.points[r.points.length - 1].y > bottom, 'a river stops short of the map edges');
    // A spring at the source, wider downstream.
    assert.ok(r.widths[0] < r.widths[r.widths.length - 1]);
    assert.equal(riverOutline(r).length, r.points.length * 2);
  }
  // Two rivers find two different valleys.
  if (rivers.length === 2) {
    const shared = rivers[1].points.filter((p) => rivers[0].points.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 70)).length;
    assert.ok(shared <= rivers[1].points.length * 0.3);
  }
  assert.deepEqual(routeRivers({ plateaus }), rivers, 'the same rivers every time');
  assert.deepEqual(routeRivers({ plateaus: plateaus.slice(0, 2) }), [], 'too few plateaus for a river');
});

test('rivers keep clear of villages', () => {
  const { plateaus, rivers } = landscape();
  const village = rivers[0].points[Math.floor(rivers[0].points.length / 2)];
  const moved = routeRivers({ plateaus, villages: [village] });
  for (const r of moved) for (const q of r.points) assert.ok(Math.hypot(q.x - village.x, q.y - village.y) > 12 + RIVER.clearance * 0.6);
});

test('a bridge wherever a footpath crosses a river', () => {
  const trail = { key: 'a>b', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] };
  const river = { points: [{ x: 50, y: -40 }, { x: 50, y: 40 }] };
  assert.deepEqual(bridges([trail], [river]), [{ key: 'a>b', x: 50, y: 0, angle: 0 }]);
  assert.deepEqual(bridges([trail], [{ points: [{ x: 150, y: -40 }, { x: 150, y: 40 }] }]), []);
});

test('mountains crowd round the plateaus but never stand on one, block a valley or bury a village', () => {
  const { plateaus, valleys } = landscape();
  const villages = [{ x: 75, y: 70 }];
  const mountains = scatterMountains({ plateaus, valleys, villages });
  assert.ok(mountains.length > 40, `${mountains.length} mountains`);
  for (const m of mountains) {
    const feet = [
      [m.x, m.y],
      [m.x - m.size * 0.75, m.y],
      [m.x + m.size * 0.75, m.y],
    ];
    for (const [x, y] of feet) {
      for (const p of plateaus) assert.ok(rimDistance(p, x, y) > 1, `a mountain stands on ${p.id}`);
      for (const v of valleys) for (const q of v.points) assert.ok(Math.hypot(x - q.x, y - q.y) > v.half, `a mountain blocks the valley ${v.key}`);
    }
    // A peak may lean in front of a plateau's lower edge, but not climb onto it.
    for (const p of plateaus) assert.ok(rimDistance(p, m.x, m.y - m.size) > -0.21 * p.shape.R, `a peak swallows ${p.id}`);
    assert.ok(Math.hypot(m.x - villages[0].x, m.y - villages[0].y) > 16, 'a mountain sits on a village');
  }
  // Nestled: most plateaus have mountains right up against their edge.
  const feetNear = (p, m) => Math.min(rimDistance(p, m.x, m.y), rimDistance(p, m.x - m.size * 0.75, m.y), rimDistance(p, m.x + m.size * 0.75, m.y));
  const hugged = plateaus.filter((p) => mountains.some((m) => feetNear(p, m) < 10)).length;
  assert.ok(hugged >= plateaus.length * 0.75, `${hugged} of ${plateaus.length} plateaus have mountains at their edge`);
  // Drawn back to front.
  for (let i = 1; i < mountains.length; i++) assert.ok(mountains[i].y >= mountains[i - 1].y);
  assert.deepEqual(scatterMountains({ plateaus, valleys, villages }), mountains);
});

test('ranges thin out and stop past the outer plateaus', () => {
  const { plateaus, valleys } = landscape();
  const mountains = scatterMountains({ plateaus, valleys });
  const far = (m) => Math.min(...plateaus.map((p) => rimDistance(p, m.x, m.y)));
  assert.ok(mountains.every((m) => far(m) < 200), 'mountains beyond the fade');
  const near = mountains.filter((m) => far(m) < 70).length;
  const fading = mountains.filter((m) => far(m) >= 120).length;
  assert.ok(near > 0 && fading < near, `${near} near, ${fading} far`);
  assert.deepEqual(scatterMountains({ plateaus: [] }), []);
});

test('villages: a few buildings around a landmark that says what kind of source it is', () => {
  assert.equal(villageLayout('s1', 'pdf', false).some((p) => p.type === 'tower'), true);
  assert.equal(villageLayout('s1', 'doi', false).some((p) => p.type === 'mill'), true);
  assert.equal(villageLayout('s1', 'web', false).some((p) => p.type === 'barn'), true);
  // The more pieces cite a reference, the bigger its village.
  const sizes = [1, 2, 3, 5, 9].map((n) => villageLayout('s2', 'web', n).length);
  assert.ok(sizes[0] >= 3 && sizes[0] <= 4, `one citation: ${sizes[0]}`);
  for (let i = 1; i < sizes.length; i++) assert.ok(sizes[i] > sizes[i - 1], `village sizes ${sizes.join(', ')}`);
  assert.ok(sizes[4] <= 18);
  assert.ok(villageRadius(5) > villageRadius(2) && villageRadius(2) > villageRadius(1));
  assert.equal(villageLayout('s2', 'web', 2).some((p) => p.type === 'chapel'), false);
  assert.equal(villageLayout('s2', 'web', 3).some((p) => p.type === 'chapel'), true);
  // Buildings stay within the village and don't sit on each other.
  for (const n of [1, 3, 6]) {
    const parts = villageLayout('s4', 'doi', n);
    for (const p of parts) assert.ok(Math.hypot(p.x, p.y) <= villageRadius(n) + 0.01);
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) assert.ok(Math.hypot(parts[i].x - parts[j].x, parts[i].y - parts[j].y) >= 4);
  }
  assert.deepEqual(villageLayout('s3', 'pdf', 4), villageLayout('s3', 'pdf', 4));
});

test('herds: two to seven animals, off the name banner and not on top of each other', () => {
  for (const R of [20, 45, 80]) {
    const animals = herd('sample0001', R);
    assert.ok(animals.length >= 2 && animals.length <= 7);
    for (const a of animals) {
      assert.ok(Math.hypot(a.x, a.y) < 0.65 * R, 'an animal wanders to the edge');
      assert.ok(!(a.y > 0.1 * R && Math.abs(a.x) < 0.42 * R), 'an animal stands on the banner');
      assert.ok(a.y < 0.34 * R, 'an animal grazes where mountains lean in');
    }
    for (let i = 0; i < animals.length; i++)
      for (let j = i + 1; j < animals.length; j++) assert.ok(Math.hypot(animals[i].x - animals[j].x, animals[i].y - animals[j].y) >= 9);
  }
});

test('a painted river is smoothed, evenly spaced, and widens towards its mouth', async () => {
  const { paintedRiver, nearestOnPath, simplifyPath } = await import('../public/js/terrain.js');
  const stroke = [];
  for (let x = 0; x <= 300; x += 2) stroke.push({ x, y: 40 * Math.sin(x / 50) + (x % 4 ? 0.8 : -0.8) });
  assert.ok(simplifyPath(stroke).length < stroke.length / 3, 'jitter is dropped');
  const river = paintedRiver(stroke);
  assert.equal(river.points.length, river.widths.length);
  for (let i = 1; i < river.points.length - 1; i++) {
    const gap = Math.hypot(river.points[i].x - river.points[i - 1].x, river.points[i].y - river.points[i - 1].y);
    assert.ok(gap > 5.5 && gap < 6.5, `gap ${gap}`);
  }
  assert.ok(river.widths[0] < river.widths.at(-1));
  assert.deepEqual(river.points[0], stroke[0]);
  const near = nearestOnPath([{ x: 0, y: 0 }, { x: 100, y: 0 }], 40, 30);
  assert.deepEqual(near, { x: 40, y: 0, d: 30 });
});
