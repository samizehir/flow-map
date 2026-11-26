import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, highlightFor, lineage, nodeRadius, search, seedPosition, similarityPairs } from '../public/js/graph.js';
import { SAMPLE_ARTICLES, SAMPLE_FLOWS } from '../lib/samples.js';

const articles = SAMPLE_ARTICLES.map(({ id, title, pen_name, tags }) => ({ id, title, pen_name, tags }));
const flows = SAMPLE_FLOWS.map(([source, target, note]) => ({ source, target, note }));
const index = buildIndex(articles, flows);
const ids = (m) => [...m.keys()].sort();

test('drops self-loops, duplicates and dangling flows', () => {
  const i = buildIndex(articles, [...flows, { source: 'sample0001', target: 'sample0001' }, { source: 'sample0001', target: 'nope000000' }, flows[0]]);
  assert.equal(i.edges.length, flows.length);
});

test('lineage follows flows transitively and terminates on the cycle', () => {
  // follow-the-actors -> map-is-a-claim -> notes-that-talk -> thinking-in-loops -> follow-the-actors
  const up = lineage(index, 'sample0003', 'up');
  assert.deepEqual(ids(up.distance), ['sample0001', 'sample0004', 'sample0005', 'sample0006', 'sample0011']);
  assert.equal(up.distance.get('sample0001'), 1);
  assert.equal(up.distance.get('sample0011'), 2);
  assert.equal(up.distance.get('sample0004'), 5);
  assert.equal(up.loops, true);
  assert.ok(!up.distance.has('sample0003'), 'the start is never its own ancestor in the list');

  const down = lineage(index, 'sample0003', 'down');
  assert.deepEqual(ids(down.distance), ['sample0001', 'sample0002', 'sample0006', 'sample0008', 'sample0010', 'sample0011', 'sample0012']);
});

test('an article outside the cycle has no loop', () => {
  const up = lineage(index, 'sample0009', 'up');
  assert.deepEqual(ids(up.distance), ['sample0004', 'sample0007']);
  assert.equal(up.loops, false);
  assert.equal(lineage(index, 'sample0004', 'up').distance.size, 0);
});

test('highlight classifies edges up/down, with cycle edges in both', () => {
  const hl = highlightFor(index, 'sample0003');
  assert.ok(hl.upEdges.has('sample0001>sample0003'));
  assert.ok(hl.downEdges.has('sample0003>sample0012'));
  assert.ok(!hl.upEdges.has('sample0003>sample0012'));
  // Inside the loop an edge carries ideas both toward and away from the selection.
  assert.ok(hl.upEdges.has('sample0006>sample0011') && hl.downEdges.has('sample0006>sample0011'));
  // An edge into an unrelated branch is neither.
  assert.ok(!hl.upEdges.has('sample0007>sample0009') && !hl.downEdges.has('sample0007>sample0009'));
});

test('similarity pairs: unlinked articles sharing neighbours or tags, above the threshold', () => {
  const pairs = similarityPairs(index);
  for (const p of pairs) {
    assert.ok(p.s > 0.15 && p.s <= 1);
    assert.ok(p.source < p.target);
    assert.ok(!index.edges.some((e) => (e.source === p.source && e.target === p.target) || (e.source === p.target && e.target === p.source)));
  }
  // Two walking/cities pieces share tags but no direct flow.
  assert.ok(pairs.some((p) => p.source === 'sample0008' && p.target === 'sample0009'));
});

test('node radius grows with degree', () => {
  assert.equal(nodeRadius(0), 7);
  assert.equal(nodeRadius(4), 12);
});

test('seed positions are deterministic', () => {
  assert.deepEqual(seedPosition('sample0001', 12), seedPosition('sample0001', 12));
  assert.notDeepEqual(seedPosition('sample0001', 12), seedPosition('sample0002', 12));
});

test('search matches title, pen name and tag, accent-insensitively', () => {
  const list = [...articles, { id: 'x000000001', title: 'Café society', pen_name: 'Zoë', tags: ['cafés'] }];
  assert.equal(search(list, 'cafe')[0].id, 'x000000001');
  assert.equal(search(list, 'zoe')[0].id, 'x000000001');
  assert.ok(search(list, 'walking').some((a) => a.id === 'sample0007'));
  assert.equal(search(list, 'follow')[0].id, 'sample0001');
  assert.deepEqual(search(list, '   '), []);
});
