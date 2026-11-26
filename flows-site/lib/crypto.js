// Small crypto helpers built on Web Crypto, so they run unchanged in
// Cloudflare Workers, in browsers and in Node 20+.

const enc = new TextEncoder();
export const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Crockford base32 (no I, L, O, U), most significant bits first. */
export function base32(bytes) {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(buffer >>> (bits - 5)) & 31];
      bits -= 5;
    }
    buffer &= (1 << bits) - 1;
  }
  if (bits > 0) out += CROCKFORD[(buffer << (5 - bits)) & 31];
  return out;
}

export const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** A short random id for URLs, e.g. "k3f9qx2a7m" (50 bits). */
export function randomId(length = 10) {
  const bytes = crypto.getRandomValues(new Uint8Array(Math.ceil((length * 5) / 8)));
  return base32(bytes).slice(0, length).toLowerCase();
}

export async function sha256(input) {
  const data = typeof input === 'string' ? enc.encode(input) : input;
  return new Uint8Array(await crypto.subtle.digest('SHA-256', data));
}

export async function hmac(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
}

/** Constant-time string comparison (both sides are hashed first, so lengths never leak). */
export async function safeEqual(a, b) {
  const [x, y] = await Promise.all([sha256(String(a ?? '')), sha256(String(b ?? ''))]);
  if (typeof crypto.subtle.timingSafeEqual === 'function') return crypto.subtle.timingSafeEqual(x, y);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

// --- Signatures (tripcodes) -------------------------------------------------
//
// The browser computes  sig_key = SHA-256(SITE_SALT + lower(pen_name) + ":" + passphrase)
// and sends only that hash, never the passphrase. The server then keys it with
// SIGNING_SECRET. Keying matters: a mark computed in the browser alone could be
// copied by anyone (the server could not tell a real one from a pasted one),
// and its 40 bits could be brute-forced offline to recover short passphrases.

export const SIG_KEY_RE = /^[0-9a-f]{64}$/;

/** The public 8-character mark shown as ◆XXXXXXXX next to the pen name. */
export async function signatureFor(secret, sigKey) {
  return base32(await hmac(secret, `sig|${sigKey}`)).slice(0, 8);
}

/** Per-article secret check that lets the author edit or withdraw a piece. */
export async function editHashFor(secret, articleId, sigKey) {
  return hex(await hmac(secret, `edit|${articleId}|${sigKey}`));
}
