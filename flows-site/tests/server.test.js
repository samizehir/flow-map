import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { base32, editHashFor, safeEqual, signatureFor } from '../lib/crypto.js';
import { cleanText, validateArticle } from '../lib/validate.js';
import { schemaSql, SCHEMA } from '../lib/schema.js';
import { computeSigKey, normalisePenName } from '../public/js/tripcode.js';

const SALT = 'thought-flows:v1';
const SECRET = 'test-secret';

test('same pen name + passphrase gives the same mark; a different passphrase does not', async () => {
  const a = await signatureFor(SECRET, await computeSigKey(SALT, 'Wren', 'correct horse battery staple'));
  const b = await signatureFor(SECRET, await computeSigKey(SALT, '  wren ', 'correct horse battery staple'));
  const c = await signatureFor(SECRET, await computeSigKey(SALT, 'Wren', 'correct horse battery stapler'));
  const d = await signatureFor('another-secret', await computeSigKey(SALT, 'Wren', 'correct horse battery staple'));
  assert.match(a, /^[0-9A-HJKMNP-TV-Z]{8}$/);
  assert.equal(a, b, 'pen name is case- and whitespace-insensitive');
  assert.notEqual(a, c);
  assert.notEqual(a, d, 'marks depend on the server secret');
});

test('sig_key follows SHA-256(salt + lower(pen) + ":" + passphrase)', async () => {
  const key = await computeSigKey(SALT, 'Wren', 'pass');
  const expected = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${SALT}wren:pass`))).toString('hex');
  assert.equal(key, expected);
});

test('browser pen-name normalisation matches how the server stores pen names', () => {
  for (const raw of ['Wren', '  Big   Wren ', 'Zoë Q', 'a\tb', 'x\r\ny', 'Ünïcode\u0007', '']) {
    assert.equal(normalisePenName(raw), (cleanText(raw) || 'Anonymous').toLowerCase(), JSON.stringify(raw));
  }
});

test('edit hashes are per article', async () => {
  const key = await computeSigKey(SALT, 'Wren', 'pass phrase');
  assert.notEqual(await editHashFor(SECRET, 'aaaaaaaaaa', key), await editHashFor(SECRET, 'bbbbbbbbbb', key));
  assert.equal(await editHashFor(SECRET, 'aaaaaaaaaa', key), await editHashFor(SECRET, 'aaaaaaaaaa', key));
});

test('constant-time compare', async () => {
  assert.equal(await safeEqual('abc', 'abc'), true);
  assert.equal(await safeEqual('abc', 'abd'), false);
  assert.equal(await safeEqual('abc', 'abcd'), false);
  assert.equal(await safeEqual('abc', undefined), false);
});

test('Crockford base32', () => {
  assert.equal(base32(new Uint8Array([0, 0, 0, 0, 0])), '00000000');
  assert.equal(base32(new Uint8Array([255, 255, 255, 255, 255])), 'ZZZZZZZZ');
});

const ok = { title: 'A title', body: 'Some text' };

test('validation: a minimal article passes and gets defaults', () => {
  const { value, errors } = validateArticle(ok);
  assert.deepEqual(errors, []);
  assert.equal(value.pen_name, 'Anonymous');
  assert.deepEqual(value.tags, []);
});

test('validation: length limits on every field', () => {
  const long = (n) => 'x'.repeat(n);
  const { errors } = validateArticle({
    title: long(161),
    pen_name: long(41),
    summary: long(301),
    body: long(100 * 1024 + 1),
    tags: Array.from({ length: 9 }, (_, i) => `t${i}`),
    builds_on: Array.from({ length: 21 }, (_, i) => ({ id: `a${String(i).padStart(9, '0')}` })),
  });
  const fields = new Set(errors.map((e) => e.field));
  for (const f of ['title', 'pen_name', 'summary', 'body', 'tags', 'builds_on']) assert.ok(fields.has(f), f);
});

test('validation: body or https link required; only https links', () => {
  assert.ok(validateArticle({ title: 't' }).errors.some((e) => e.field === 'body'));
  assert.deepEqual(validateArticle({ title: 't', external_url: 'https://example.org/p' }).errors, []);
  for (const url of ['http://example.org', 'javascript:alert(1)', 'https://user:pw@example.org', 'not a url']) {
    assert.ok(validateArticle({ ...ok, external_url: url }).errors.some((e) => e.field === 'external_url'), url);
  }
});

test('validation: tags are normalised and HTML in tags is rejected', () => {
  assert.deepEqual(validateArticle({ ...ok, tags: ' Cities, #walking,cities ,  Old  Town ' }).value.tags, ['cities', 'walking', 'old town']);
  assert.ok(validateArticle({ ...ok, tags: ['<script>'] }).errors.some((e) => e.field === 'tags'));
});

test('validation: flows need valid ids and no self-loops', () => {
  assert.ok(validateArticle({ ...ok, builds_on: [{ id: '../../etc' }] }).errors.length);
  assert.ok(validateArticle({ ...ok, feeds_into: [{ id: 'abcdefghij' }] }, { selfId: 'abcdefghij' }).errors.length);
  const { value } = validateArticle({ ...ok, builds_on: [{ id: 'abcdefghij', note: ' how ' }, { id: 'abcdefghij' }] });
  assert.deepEqual(value.builds_on, [{ id: 'abcdefghij', note: 'how' }]);
});

test('validation: control and bidi-override characters are stripped', () => {
  assert.equal(cleanText('a\u0000b‮c'), 'abc');
  assert.equal(cleanText('line\nbreak'), 'line break');
  assert.equal(cleanText('line\nbreak', { multiline: true }), 'line\nbreak');
});

test('schema.sql is in step with lib/schema.js', () => {
  const file = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
  assert.equal(file, schemaSql(), 'run `npm run schema`');
});

test('no column can hold an IP address, user agent or timestamp', () => {
  const sql = SCHEMA.join('\n').toLowerCase();
  for (const word of ['ip', 'ip_address', 'user_agent', 'useragent', 'timestamp', 'datetime']) {
    assert.ok(!new RegExp(`\\b${word}\\b\\s+(text|integer|blob)`).test(sql), word);
  }
});
