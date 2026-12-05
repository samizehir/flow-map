// Reference addresses, shared by the browser and the server (lib/validate.js
// imports this file), so both agree on when two citations are the same source.

const DOI_RE = /^(?:doi:\s*|https:\/\/(?:dx\.)?doi\.org\/)?(10\.\d{4,9}\/\S+)$/i;
const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|_hsenc|_hsmi|ref_src|igshid)$/i;
export const MAX_URL = 500;

/**
 * Normalises a reference address. Accepts https:// links and DOIs ("10.1038/30918",
 * "doi:10.1038/30918" or a doi.org link). Returns { value, kind } or { error }.
 * kind is 'doi', 'pdf' or 'web'.
 */
export function normaliseSourceUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return { error: 'add its https:// address or DOI.' };
  if (s.length > MAX_URL) return { error: `the address must be at most ${MAX_URL} characters.` };
  const doi = s.match(DOI_RE);
  if (doi) return { value: `https://doi.org/${doi[1].toLowerCase()}`, kind: 'doi' };
  let url;
  try {
    url = new URL(s);
  } catch {
    return { error: 'that is not a web address or DOI.' };
  }
  if (url.protocol !== 'https:') return { error: 'the address must start with https:// (or be a DOI).' };
  if (url.username || url.password) return { error: 'the address must not contain a username or password.' };
  url.hash = '';
  const tracking = [...url.searchParams.keys()].filter((k) => TRACKING.test(k));
  for (const k of tracking) url.searchParams.delete(k);
  const isPdf = /\.pdf$/i.test(url.pathname) || (url.hostname === 'arxiv.org' && url.pathname.startsWith('/pdf/'));
  return { value: url.href, kind: isPdf ? 'pdf' : 'web' };
}

/** "PDF · arxiv.org", "DOI 10.1038/30918", "en.wikipedia.org" */
export function describeSource({ url, kind }) {
  try {
    const u = new URL(url);
    if (kind === 'doi') return `DOI ${decodeURIComponent(u.pathname.slice(1))}`;
    const host = u.hostname.replace(/^www\./, '');
    return kind === 'pdf' ? `PDF · ${host}` : host;
  } catch {
    return '';
  }
}
