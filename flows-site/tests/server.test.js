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
    connections: Array.from({ length: 21 }, (_, i) => ({ id: `a${String(i).padStart(9, '0')}`, kind: 'comment' })),
  });
  const fields = new Set(errors.map((e) => e.field));
  for (const f of ['title', 'pen_name', 'summary', 'body', 'tags', 'connections']) assert.ok(fields.has(f), f);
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

test('validation: connections need a valid id, a known type, and no self-loops', () => {
  assert.ok(validateArticle({ ...ok, connections: [{ id: '../../etc', kind: 'comment' }] }).errors.length);
  assert.ok(validateArticle({ ...ok, connections: [{ id: 'abcdefghij', kind: 'praise' }] }).errors.length);
  assert.ok(validateArticle({ ...ok, connections: [{ id: 'abcdefghij' }] }).errors.length, 'a type is required');
  assert.ok(validateArticle({ ...ok, connections: [{ id: 'abcdefghij', kind: 'related' }] }, { selfId: 'abcdefghij' }).errors.length);
  const { value } = validateArticle({
    ...ok,
    connections: [
      { id: 'abcdefghij', kind: 'critique', note: ' how ' },
      { id: 'abcdefghij', kind: 'related' },
      { id: 'bcdefghijk', kind: 'related' },
    ],
  });
  assert.deepEqual(value.connections, [
    { id: 'abcdefghij', kind: 'critique', note: 'how' },
    { id: 'bcdefghijk', kind: 'related', note: null },
  ]);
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

// --- shepherd accounts ---------------------------------------------------------------

import { accountKey, openText, passCheckFor, sealText } from '../lib/crypto.js';
import { checkPassphrase, checkUsername, nameId } from '../lib/accounts.js';
import { cleanOutfit, DEFAULT_OUTFIT } from '../public/js/outfit.js';

test('an account key is the same key a signed pen name always had', async () => {
  // So anyone who signed pieces before accounts existed finds their shepherd under the same name.
  assert.equal(await accountKey(SALT, nameId('  Wren  '), 'a long passphrase here'), await computeSigKey(SALT, 'Wren', 'a long passphrase here'));
  assert.equal(await accountKey(SALT, nameId('WREN'), ' a long passphrase here '), await computeSigKey(SALT, 'wren', 'a long passphrase here'));
  assert.notEqual(await passCheckFor(SECRET, 'a'.repeat(64)), await passCheckFor(`${SECRET}2`, 'a'.repeat(64)));
});

test('passphrases are stored encrypted, and only the signing secret opens them', async () => {
  const sealed = await sealText(SECRET, 'correct horse battery staple');
  assert.ok(sealed.startsWith('v1.') && !sealed.includes('horse'));
  assert.notEqual(sealed, await sealText(SECRET, 'correct horse battery staple'), 'a fresh IV each time');
  assert.equal(await openText(SECRET, sealed), 'correct horse battery staple');
  assert.equal(await openText('another secret', sealed), null);
  assert.equal(await openText(SECRET, 'v1.garbage.data'), null);
});

test('usernames: 2 to 40 characters, not reserved; passphrases at least 8 characters', () => {
  assert.equal(checkUsername('  Ewe   Tester ').value, 'Ewe Tester');
  assert.equal(checkUsername('Ewe Tester').id, 'ewe tester');
  for (const bad of ['x', 'Anonymous', 'admin', '---', 'y'.repeat(41)]) assert.throws(() => checkUsername(bad), undefined, bad);
  assert.throws(() => checkPassphrase('short'));
  assert.equal(checkPassphrase('  long enough  '), 'long enough');
});

test('outfits: anything unknown falls back to the default', () => {
  assert.deepEqual(cleanOutfit(null), DEFAULT_OUTFIT);
  assert.deepEqual(cleanOutfit({ hat: 'cap', tunic: 'loch', cloak: '<script>', hatColour: 'peat' }), { hat: 'cap', hatColour: 'peat', tunic: 'loch', cloak: DEFAULT_OUTFIT.cloak });
});
