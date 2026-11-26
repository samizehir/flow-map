// Public settings the front end needs. Nothing here is secret.
import { json } from '../../lib/http.js';
import { LIMITS } from '../../lib/validate.js';

export function onRequestGet({ env }) {
  return json(
    {
      siteName: env.SITE_NAME || 'Thought Flows',
      siteSalt: env.SITE_SALT || 'thought-flows:v1',
      turnstileSiteKey: env.TURNSTILE_SITE_KEY || null,
      submissionsOpen: env.SUBMISSIONS_OPEN !== 'false',
      signing: Boolean(env.SIGNING_SECRET),
      limits: LIMITS,
    },
    { headers: { 'cache-control': 'public, max-age=300' } },
  );
}
