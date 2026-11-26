// Creates .dev.vars from the example so `npm run dev` works on a fresh clone.
import { copyFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const target = join(root, '.dev.vars');
if (existsSync(target)) console.log('.dev.vars already exists; leaving it alone.');
else {
  copyFileSync(join(root, '.dev.vars.example'), target);
  console.log('Created .dev.vars with local test values. Run `npm run dev` and open http://localhost:8788');
}
