// A reader's herd, as kept on the site when they link it (see functions/api/herd.js).
import { ID_RE } from './http.js';

export const MAX_READ = 5000;

export function cleanRead(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const id of list) {
    const v = String(id || '');
    if (ID_RE.test(v) && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

export function cleanAt(at) {
  if (!at || typeof at !== 'object') return null;
  const kind = at.kind === 'village' ? 'village' : at.kind === 'article' ? 'article' : null;
  const id = String(at.id || '');
  return kind && ID_RE.test(id) ? { kind, id } : null;
}

/** Everything either side has read, in reading order (what was kept first, then what's new). */
export function mergeRead(kept, incoming) {
  const out = cleanRead([...kept, ...incoming]);
  return out.slice(-MAX_READ);
}

