// Every /api/admin/* route requires the X-Admin-Key header. Wrong keys are
// rate-limited so the key can't be guessed by brute force.
import { isAdmin } from '../../../lib/auth.js';
import { HttpError } from '../../../lib/http.js';
import { rateLimit } from '../../../lib/ratelimit.js';

export async function onRequest(context) {
  const { env, request } = context;
  if (!env.ADMIN_KEY) throw new HttpError(503, 'Admin is not set up yet (no ADMIN_KEY secret).');
  if (!(await isAdmin(env, request))) {
    await rateLimit(env, request, 'admin-fail', 20);
    throw new HttpError(401, 'That admin key is not right.');
  }
  return context.next();
}
