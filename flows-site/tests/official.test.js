// The official site (../official): the same code as this folder, with its own
// settings. These tests keep its configuration in step with this one's and
// check that the build step copies everything the server needs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { settings, tomlSections } from './helpers/toml.js';

const official = tomlSections(new URL('../../official/wrangler.toml', import.meta.url));
const test_site = tomlSections(new URL('../wrangler.toml', import.meta.url));

test('the official site has its own name, database, salt and Turnstile key, and no samples', () => {
  const top = settings(official['']);
  assert.equal(top.name, 'pondering-on-plateaus');
  assert.equal(top.compatibility_date, settings(test_site['']).compatibility_date, 'same runtime as the test site');
  const vars = settings(official.vars);
  const testVars = settings(test_site.vars);
  assert.equal(vars.SEED_SAMPLES, 'false', 'a blank canvas');
  assert.notEqual(vars.SITE_SALT, testVars.SITE_SALT);
  assert.notEqual(vars.TURNSTILE_SITE_KEY, testVars.TURNSTILE_SITE_KEY);
  assert.notEqual(settings(official.d1_databases).database_id, settings(test_site.d1_databases).database_id, 'never the test site’s database');
  for (const key of Object.keys(testVars)) assert.ok(key in vars, `${key} is set on the official site too`);
});

test('the official site’s live settings repeat its local ones, and only they have Workers AI', () => {
  const sorted = (name) => [...(official[name] || [])].sort();
  assert.deepEqual(sorted('env.production.vars'), sorted('vars'));
  assert.deepEqual(sorted('env.production.d1_databases'), sorted('d1_databases'));
  assert.equal(official.ai, undefined);
  assert.deepEqual(official['env.production.ai'], ['binding = "AI"']);
});

test('the build copies the site’s code, and every server import stays inside the copy', () => {
  const out = mkdtempSync(join(tmpdir(), 'official-'));
  try {
    execFileSync(process.execPath, [fileURLToPath(new URL('../../official/build.mjs', import.meta.url)), out], { stdio: 'pipe' });
    for (const f of ['public/index.html', 'public/8bit/index.html', 'public/admin.html', 'functions/api/graph.js', 'lib/db.js']) assert.ok(existsSync(join(out, f)), f);
    const files = (dir) => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
    for (const file of [...files(join(out, 'functions')), ...files(join(out, 'lib'))].filter((f) => f.endsWith('.js'))) {
      for (const [, spec] of readFileSync(file, 'utf8').matchAll(/from\s+'([^']+)'/g)) {
        assert.ok(spec.startsWith('.'), `${file}: only relative imports (${spec})`);
        const target = resolve(dirname(file), spec);
        assert.ok(target.startsWith(out) && existsSync(target), `${file} imports ${spec}`);
      }
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
