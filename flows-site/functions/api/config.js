// Public settings the front end needs. Nothing here is secret.
import { json } from '../../lib/http.js';
import { LIMITS } from '../../lib/validate.js';
import { LANGS, canTranslate } from '../../lib/translate.js';

export function onRequestGet({ env }) {
  return json(
    {
      siteName: env.SITE_NAME || 'Pondering on Plateaus',
      siteSalt: env.SITE_SALT || 'thought-flows:v1',
      turnstileSiteKey: env.TURNSTILE_SITE_KEY || null,
      submissionsOpen: env.SUBMISSIONS_OPEN !== 'false',
      signing: Boolean(env.SIGNING_SECRET),
      limits: LIMITS,
      languages: LANGS,
      // Whether pieces can be machine-translated here (Workers AI is bound).
      translation: canTranslate(env),
    },
    { headers: { 'cache-control': 'public, max-age=300' } },
  );
}
