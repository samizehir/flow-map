// Build step of the official site (Cloudflare Pages runs `node build.mjs` in
// this folder): copies the site's code from ../flows-site, so the official
// site and the test site always run the same code with their own settings.
// Usage: node build.mjs [output folder]   (default: this folder)
import { cpSync, existsSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(here, '../flows-site');
const out = resolve(process.argv[2] || here);

for (const dir of ['public', 'functions', 'lib']) {
  const from = join(source, dir);
  if (!existsSync(from)) throw new Error(`missing ${from}`);
  rmSync(join(out, dir), { recursive: true, force: true });
  cpSync(from, join(out, dir), { recursive: true });
}
console.log(`Copied public/, functions/ and lib/ from ${source} to ${out}.`);
