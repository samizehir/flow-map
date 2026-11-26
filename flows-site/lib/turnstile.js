// Cloudflare Turnstile verification. The visitor's IP is deliberately not sent.

import { HttpError } from './http.js';

// Cloudflare's documented test secrets. They behave the same without a network
// call, which keeps local development working offline.
export const TEST_SECRETS = {
  '1x0000000000000000000000000000000AA': true, // always passes
  '2x0000000000000000000000000000000AA': false, // always fails
  '3x0000000000000000000000000000000AA': false, // "token already spent"
};
export const TEST_SITE_KEYS = [
  '1x00000000000000000000AA',
  '2x00000000000000000000AB',
  '1x00000000000000000000BB',
  '2x00000000000000000000BB',
  '3x00000000000000000000FF',
];

export async function verifyTurnstile(env, token) {
  const secret = env.TURNSTILE_SECRET;
  if (!secret) throw new HttpError(503, 'Submissions are not set up yet (the spam check has no secret key).');
  if (!token || typeof token !== 'string' || token.length > 4096) return false;
  if (secret in TEST_SECRETS) return TEST_SECRETS[secret];

  const form = new FormData();
  form.append('secret', secret);
  form.append('response', token);
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
    const data = await res.json();
    return data.success === true;
  } catch (err) {
    console.error('Turnstile verification failed:', err);
    throw new HttpError(503, 'The spam check could not be reached. Please try again.');
  }
}

export async function requireTurnstile(env, token) {
  if (!(await verifyTurnstile(env, token))) {
    throw new HttpError(400, 'The spam check did not pass. Please complete it again and resubmit.');
  }
}
