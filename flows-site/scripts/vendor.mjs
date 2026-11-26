// Copies the pinned third-party front-end code and fonts into public/ so the
// site loads nothing from a CDN at runtime. Run after changing a version in
// package.json:  npm install && npm run vendor
// The output is committed, so deploying needs no build step.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = (p) => join(root, 'node_modules', p);
const out = (p) => join(root, 'public', p);
const version = (pkg) => JSON.parse(readFileSync(nm(`${pkg}/package.json`), 'utf8')).version;

mkdirSync(out('vendor'), { recursive: true });
mkdirSync(out('fonts'), { recursive: true });

// d3-force and its three dependencies, bundled into one ES module.
const d3 = ['d3-force', 'd3-quadtree', 'd3-dispatch', 'd3-timer'].map((p) => `${p}@${version(p)}`).join(', ');
await build({
  stdin: {
    contents: "export { forceSimulation, forceManyBody, forceLink, forceCollide, forceX, forceY, forceCenter } from 'd3-force';",
    resolveDir: root,
    loader: 'js',
  },
  bundle: true,
  format: 'esm',
  minify: true,
  outfile: out('vendor/d3-force.js'),
  banner: { js: `/* ${d3} | ISC License, Copyright 2010-2021 Mike Bostock | https://github.com/d3/d3-force */` },
  logLevel: 'warning',
});

// Copied as-is, minus the source-map comment (the map files are not shipped).
const copyModule = (from, to) =>
  writeFileSync(out(to), readFileSync(nm(from), 'utf8').replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '\n'));
copyModule('marked/lib/marked.esm.js', 'vendor/marked.js');
copyModule('dompurify/dist/purify.es.mjs', 'vendor/purify.js');

// Source Serif 4 (SIL Open Font License), variable weight, Latin + Latin Extended.
const fontDir = nm('@fontsource-variable/source-serif-4/files');
for (const style of ['normal', 'italic']) {
  for (const subset of ['latin', 'latin-ext']) {
    const f = `source-serif-4-${subset}-wght-${style}.woff2`;
    copyFileSync(join(fontDir, f), out(`fonts/${f}`));
  }
}

// IBM Plex Mono (SIL Open Font License), for labels and metadata. Latin only.
const monoDir = nm('@fontsource/ibm-plex-mono/files');
for (const weight of ['400', '500']) {
  const f = `ibm-plex-mono-latin-${weight}-normal.woff2`;
  copyFileSync(join(monoDir, f), out(`fonts/${f}`));
}

writeFileSync(
  out('vendor/VERSIONS.txt'),
  [
    `${d3}`,
    `marked@${version('marked')} (MIT)`,
    `dompurify@${version('dompurify')} (MPL-2.0 or Apache-2.0)`,
    `@fontsource-variable/source-serif-4@${version('@fontsource-variable/source-serif-4')} (Source Serif 4: SIL OFL 1.1)`,
    `@fontsource/ibm-plex-mono@${version('@fontsource/ibm-plex-mono')} (IBM Plex Mono: SIL OFL 1.1)`,
    '',
  ].join('\n'),
);
console.log('Vendored:', d3, `marked@${version('marked')}`, `dompurify@${version('dompurify')}`);
