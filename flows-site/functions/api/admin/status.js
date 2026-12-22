// GET /api/admin/status — checks the key and reports what is (not) set up.
import { json } from '../../../lib/http.js';
import { TEST_SECRETS, TEST_SITE_KEYS } from '../../../lib/turnstile.js';

export async function onRequestGet({ env }) {
  const counts = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM articles WHERE status = 'published') AS published,
       (SELECT COUNT(*) FROM articles WHERE status = 'pending') AS pending,
       (SELECT COUNT(*) FROM articles WHERE status = 'rejected') AS rejected,
       (SELECT COUNT(*) FROM articles WHERE sample = 1) AS samples,
       (SELECT COUNT(*) FROM revisions) AS revisions,
       (SELECT COUNT(*) FROM sources) AS sources,
       (SELECT COUNT(*) FROM accounts) AS shepherds`,
  ).first();

  const checks = [
    {
      name: 'Admin key',
      ok: env.ADMIN_KEY.length >= 20,
      message: env.ADMIN_KEY.length >= 20 ? 'Set.' : 'Set, but shorter than 20 characters. Use a long random key.',
    },
    turnstileCheck('Turnstile secret key', env.TURNSTILE_SECRET, (v) => v in TEST_SECRETS),
    turnstileCheck('Turnstile site key', env.TURNSTILE_SITE_KEY, (v) => TEST_SITE_KEYS.includes(v)),
    {
      name: 'Signing secret',
      ok: Boolean(env.SIGNING_SECRET),
      message: env.SIGNING_SECRET
        ? 'Set. Never change it: every existing mark and author edit depends on it.'
        : 'Missing. Authors cannot sign or edit pieces until SIGNING_SECRET is set.',
    },
    {
      name: 'Rate limit storage',
      ok: true,
      message: env.RATE_LIMIT ? 'KV namespace bound (shared across servers).' : 'In memory (works; a KV binding named RATE_LIMIT makes it stricter).',
    },
    {
      name: 'Submissions',
      ok: true,
      message: env.SUBMISSIONS_OPEN === 'false' ? 'Closed to the public (SUBMISSIONS_OPEN = "false").' : 'Open to anyone, moderated.',
    },
  ];
  return json({ ok: true, counts, checks });
}

function turnstileCheck(name, value, isTest) {
  if (!value) return { name, ok: false, message: 'Missing. Public submissions will fail until it is set.' };
  if (isTest(value)) return { name, ok: false, message: 'This is a Cloudflare test key: fine locally, replace it before going live.' };
  return { name, ok: true, message: 'Set.' };
}
