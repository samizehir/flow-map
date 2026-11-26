// Regenerates schema.sql from lib/schema.js.
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { schemaSql } from '../lib/schema.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
writeFileSync(join(root, 'schema.sql'), schemaSql());
console.log('Wrote schema.sql');
