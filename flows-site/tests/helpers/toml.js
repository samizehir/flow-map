import { readFileSync } from 'node:fs';

/**
 * A wrangler.toml as { section: [lines] }: each [section] (or [[table]]) with its
 * settings in order, comments and blank lines dropped; '' is the top of the file.
 */
export function tomlSections(url) {
  const sections = {};
  let current = '';
  for (const raw of readFileSync(url, 'utf8').split('\n')) {
    const line = raw.replace(/\s+#.*$|^#.*$/, '').trim();
    if (!line) continue;
    const header = line.match(/^\[\[?([^\]]+)\]\]?$/);
    if (header) current = header[1];
    else (sections[current] ||= []).push(line);
  }
  return sections;
}

/** The settings of one section as { key: value }, quotes removed. */
export const settings = (lines = []) => Object.fromEntries(lines.map((l) => l.split(/\s*=\s*/)).map(([k, v]) => [k, v.replace(/^"|"$/g, '')]));
