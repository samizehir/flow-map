import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeSource, normaliseSourceUrl } from '../public/js/sources.js';
import { validateArticle } from '../lib/validate.js';
import { buildIndex, nodeRadius, degree, placeSources } from '../public/js/graph.js';
import { SAMPLE_ARTICLES, SAMPLE_FLOWS, SAMPLE_REFERENCES } from '../lib/samples.js';

test('DOIs in any common form become the same https://doi.org link', () => {
  const forms = ['10.1038/30918', 'doi:10.1038/30918', 'DOI: 10.1038/30918', 'https://doi.org/10.1038/30918', 'https://dx.doi.org/10.1038/30918'];
  for (const f of forms) assert.deepEqual(normaliseSourceUrl(f), { value: 'https://doi.org/10.1038/30918', kind: 'doi' }, f);
});

test('the same page with tracking parameters or a #fragment is the same source', () => {
  const a = normaliseSourceUrl('https://example.org/paper?id=7');
  const b = normaliseSourceUrl('https://example.org/paper?id=7&utm_source=news&fbclid=xyz#section-2');
  assert.equal(a.value, b.value);
  assert.equal(a.kind, 'web');
});

test('PDFs are recognised by extension and on arXiv', () => {
  assert.equal(normaliseSourceUrl('https://example.org/files/Report.PDF').kind, 'pdf');
  assert.equal(normaliseSourceUrl('https://arxiv.org/pdf/cond-mat/0303516').kind, 'pdf');
  assert.equal(normaliseSourceUrl('https://arxiv.org/abs/cond-mat/0303516').kind, 'web');
});

test('only https addresses and DOIs are accepted', () => {
  for (const bad of ['http://example.org', 'javascript:alert(1)', 'data:text/html,hi', 'ftp://example.org/x.pdf', 'https://user:pw@example.org', 'not an address', '']) {
    assert.ok(normaliseSourceUrl(bad).error, bad);
  }
});

test('describeSource gives a short, readable origin', () => {
  assert.equal(describeSource({ url: 'https://www.example.org/a.pdf', kind: 'pdf' }), 'PDF · example.org');
  assert.equal(describeSource({ url: 'https://doi.org/10.1038/30918', kind: 'doi' }), 'DOI 10.1038/30918');
  assert.equal(describeSource({ url: 'https://en.wikipedia.org/wiki/X', kind: 'web' }), 'en.wikipedia.org');
});

const ok = { title: 'T', body: 'B' };

test('references: blank rows skipped, fields normalised, kinds recorded', () => {
  const { value, errors } = validateArticle({
    ...ok,
    references: [{ title: '  A  ', url: '10.1086/225469', note: ' why ' }, { title: '', url: '', note: '' }, { title: 'B', url: 'https://example.org/b.pdf' }],
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(value.references, [
    { title: 'A', url: 'https://doi.org/10.1086/225469', kind: 'doi', note: 'why' },
    { title: 'B', url: 'https://example.org/b.pdf', kind: 'pdf', note: null },
  ]);
});

test('references: no field means "unchanged"; an empty list clears them', () => {
  assert.equal(validateArticle(ok).value.references, undefined);
  assert.deepEqual(validateArticle({ ...ok, references: [] }).value.references, []);
});

test('references: missing titles, bad addresses, duplicates and too many are refused', () => {
  const msg = (refs) => validateArticle({ ...ok, references: refs }).errors.map((e) => e.message).join(' | ');
  assert.match(msg([{ title: '', url: 'https://example.org' }]), /needs a title/);
  assert.match(msg([{ title: 'x', url: 'javascript:alert(1)' }]), /https:\/\//);
  assert.match(msg([{ title: 'a', url: 'https://example.org/p' }, { title: 'b', url: 'https://example.org/p#2' }]), /References 1 and 2 are the same source/);
  assert.match(msg([{ title: 'x'.repeat(201), url: 'https://example.org' }]), /at most 200/);
  assert.match(msg(Array.from({ length: 31 }, (_, i) => ({ title: `r${i}`, url: `https://example.org/${i}` }))), /At most 30/);
});

// The sample map, with the reference sub-layer.
function sampleIndex() {
  const articles = SAMPLE_ARTICLES.map(({ id, title, tags }) => ({ id, title, tags }));
  const flows = SAMPLE_FLOWS.map(([source, target]) => ({ source, target }));
  const byUrl = new Map();
  const citations = [];
  for (const [article, refs] of Object.entries(SAMPLE_REFERENCES)) {
    refs.forEach((r, i) => {
      const { value, kind } = normaliseSourceUrl(r.url);
      if (!byUrl.has(value)) byUrl.set(value, { id: `src${byUrl.size}`, title: r.title, url: value, kind });
      citations.push({ article, source: byUrl.get(value).id, n: i + 1 });
    });
  }
  return buildIndex(articles, flows, [...byUrl.values()], citations);
}

test('index: shared sources know every article citing them', () => {
  const index = sampleIndex();
  const ant = [...index.sources.values()].find((s) => s.title === 'Actor–network theory');
  assert.deepEqual(ant.citedBy.sort(), ['sample0001', 'sample0002', 'sample0003']);
  assert.equal(index.citations.get('sample0006').length, 3);
  assert.equal(index.sources.size, 12);
});

test('index: a source nobody (listed) cites is dropped', () => {
  const index = buildIndex([{ id: 'a000000001', title: 'A', tags: [] }], [], [{ id: 's1', title: 'S', url: 'https://x.org', kind: 'web' }], []);
  assert.equal(index.sources.size, 0);
});

test('placement: marks sit beside their article, shared ones between their citers, none on top of anything', () => {
  const index = sampleIndex();
  // A simple deterministic layout: articles on a wide grid.
  const pos = new Map(
    [...index.byId.keys()].sort().map((id, i) => [id, { x: (i % 4) * 160, y: Math.floor(i / 4) * 140, r: nodeRadius(degree(index, id)), labelLeft: false, labelW: 120 }]),
  );
  const placed = placeSources(index, pos);
  assert.equal(placed.size, index.sources.size);
  const marks = [...placed.entries()];
  for (const [id, p] of marks) {
    const src = index.sources.get(id);
    const citers = src.citedBy.map((a) => pos.get(a));
    if (citers.length === 1) {
      const d = Math.hypot(p.x - citers[0].x, p.y - citers[0].y);
      assert.ok(d >= citers[0].r + 15 && d <= citers[0].r + 60, `${src.title} is ${d.toFixed(0)} from its article`);
    } else {
      const cx = citers.reduce((s, c) => s + c.x, 0) / citers.length;
      const cy = citers.reduce((s, c) => s + c.y, 0) / citers.length;
      assert.ok(Math.hypot(p.x - cx, p.y - cy) <= 60, `${src.title} strays from its citers`);
    }
    for (const a of pos.values()) assert.ok(Math.hypot(p.x - a.x, p.y - a.y) > a.r + 4, `${src.title} overlaps an article`);
  }
  for (let i = 0; i < marks.length; i++)
    for (let j = i + 1; j < marks.length; j++) assert.ok(Math.hypot(marks[i][1].x - marks[j][1].x, marks[i][1].y - marks[j][1].y) >= 8, 'two marks collide');
  // Deterministic.
  assert.deepEqual([...placeSources(index, pos)], marks);
});
