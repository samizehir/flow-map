import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex } from '../public/js/graph.js';
import { measure, planWalk, pointAt } from '../public/js/shepherd.js';
import { animalFor, ANIMALS } from '../public/js/herd.js';
import { cleanAt, cleanRead, mergeRead, MAX_READ } from '../lib/herd.js';

// A tiny map: a -> b -> c, and d on its own; a village s cited by c.
const index = buildIndex(
  ['a000000000', 'b000000000', 'c000000000', 'd000000000'].map((id) => ({ id, title: id, tags: [] })),
  [
    { source: 'a000000000', target: 'b000000000' },
    { source: 'b000000000', target: 'c000000000' },
  ],
  [{ id: 's000000000', title: 'S', url: 'https://example.org', kind: 'web' }],
  [{ article: 'c000000000', source: 's000000000', n: 1 }],
);
const spot = { a000000000: { x: 0, y: 0 }, b000000000: { x: 100, y: 0 }, c000000000: { x: 200, y: 0 }, d000000000: { x: 0, y: 300 }, s000000000: { x: 220, y: 40 } };
const pointOf = (loc) => spot[loc.id] || null;
// Footpaths run between rims, 20 units out from each centre.
const trails = {
  'a000000000>b000000000': [{ x: 20, y: 5 }, { x: 50, y: 8 }, { x: 80, y: 5 }],
  'b000000000>c000000000': [{ x: 120, y: 5 }, { x: 150, y: 8 }, { x: 180, y: 5 }],
};
const trailBetween = (u, v) => trails[`${u}>${v}`] || (trails[`${v}>${u}`] ? [...trails[`${v}>${u}`]].reverse() : null);
const walk = (from, to) => planWalk({ index, from, to, pointOf, trailBetween });

test('the shepherd walks the footpath to a neighbouring plateau', () => {
  assert.deepEqual(walk({ kind: 'article', id: 'a000000000' }, 'b000000000'), [spot.a000000000, ...trails['a000000000>b000000000'], spot.b000000000]);
});

test('paths can be walked against the flow, and over several plateaus', () => {
  const back = walk({ kind: 'article', id: 'c000000000' }, 'a000000000');
  assert.deepEqual(back, [spot.c000000000, ...[...trails['b000000000>c000000000']].reverse(), ...[...trails['a000000000>b000000000']].reverse(), spot.a000000000]);
});

test('with no footpath, the shepherd goes across country', () => {
  assert.deepEqual(walk({ kind: 'article', id: 'a000000000' }, 'd000000000'), [spot.a000000000, spot.d000000000]);
});

test('from a village, the way goes through the plateau that cites it', () => {
  const route = walk({ kind: 'village', id: 's000000000' }, 'a000000000');
  assert.deepEqual(route[0], spot.s000000000);
  assert.deepEqual(route[1], spot.c000000000);
  assert.deepEqual(route[route.length - 1], spot.a000000000);
});

test('already there: a single point; unknown places: no walk', () => {
  assert.deepEqual(walk({ kind: 'article', id: 'b000000000' }, 'b000000000'), [spot.b000000000]);
  assert.deepEqual(walk({ kind: 'article', id: 'zzzzzzzzzz' }, 'b000000000'), []);
});

test('progress through a piece is distance along the way', () => {
  const route = measure([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }]);
  assert.equal(route.total, 200);
  assert.deepEqual(pointAt(route, 0), { x: 0, y: 0 });
  assert.deepEqual(pointAt(route, 0.25), { x: 50, y: 0 });
  assert.deepEqual(pointAt(route, 0.75), { x: 100, y: 50 });
  assert.deepEqual(pointAt(route, 1), { x: 100, y: 100 });
  assert.deepEqual(pointAt(route, 7), { x: 100, y: 100 });
  assert.deepEqual(pointAt(measure([{ x: 3, y: 4 }]), 0.5), { x: 3, y: 4 });
});

test('each piece always gives the same kind of animal, and all three kinds occur', () => {
  assert.equal(animalFor('sample0001'), animalFor('sample0001'));
  const kinds = new Set(Array.from({ length: 60 }, (_, i) => animalFor(`piece${String(i).padStart(5, '0')}`)));
  assert.deepEqual([...kinds].sort(), [...ANIMALS].sort());
});

test('linked herds merge: everything read on either device, in reading order, no duplicates', () => {
  assert.deepEqual(mergeRead(['aaaaaaaaaa', 'bbbbbbbbbb'], ['bbbbbbbbbb', 'cccccccccc']), ['aaaaaaaaaa', 'bbbbbbbbbb', 'cccccccccc']);
  assert.deepEqual(cleanRead(['aaaaaaaaaa', '../etc', 'AAAAAAAAAA', 42, 'aaaaaaaaaa', null]), ['aaaaaaaaaa']);
  assert.deepEqual(cleanRead('not a list'), []);
  const many = Array.from({ length: MAX_READ + 10 }, (_, i) => i.toString(36).padStart(10, '0'));
  assert.equal(mergeRead([], many).length, MAX_READ);
});

test('the shepherd’s place is a plateau or a village, nothing else', () => {
  assert.deepEqual(cleanAt({ kind: 'village', id: 'abcdefghij' }), { kind: 'village', id: 'abcdefghij' });
  assert.equal(cleanAt({ kind: 'castle', id: 'abcdefghij' }), null);
  assert.equal(cleanAt({ kind: 'article', id: '<script>' }), null);
  assert.equal(cleanAt(null), null);
});
