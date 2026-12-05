// Signature keys, computed in the browser. The passphrase never leaves it:
//
//   sig_key = SHA-256(SITE_SALT + lower(pen_name) + ":" + passphrase)
//
// Only sig_key is sent. The server turns it into the public 8-character mark
// with a secret key, so marks can't be copied or brute-forced from outside.

// Mirrors the server's cleanText() so the pen name hashes the same way it is stored.
export function normalisePenName(name) {
  const cleaned = String(name || '')
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F‪-‮⁦-⁩]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return (cleaned || 'Anonymous').toLowerCase();
}

export async function computeSigKey(salt, penName, passphrase) {
  const pass = String(passphrase || '').normalize('NFC').trim();
  const data = new TextEncoder().encode(`${salt}${normalisePenName(penName)}:${pass}`);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Rough guidance only: length matters most for passphrases. */
export function passphraseAdvice(passphrase) {
  const p = String(passphrase || '').trim();
  if (!p) return '';
  if (p.length < 12) return 'Short passphrases can be guessed. Use a long one, such as four or five unrelated words.';
  if (p.length < 20) return 'Okay. Longer is safer.';
  return 'Good length.';
}

/**
 * The key a reader's herd is kept under on the site, when they link it:
 * SHA-256(SITE_SALT + "herd:" + passphrase). Different from the signature key,
 * so the same passphrase used for both can't link the two.
 */
export async function computeHerdKey(salt, passphrase) {
  const pass = String(passphrase || '').normalize('NFC').trim();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}herd:${pass}`)));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}
