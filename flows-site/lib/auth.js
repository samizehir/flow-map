import { safeEqual } from './crypto.js';

/** True when the request carries the admin key (compared in constant time). */
export async function isAdmin(env, request) {
  const given = request.headers.get('x-admin-key');
  if (!given || !env.ADMIN_KEY) return false;
  return safeEqual(given, env.ADMIN_KEY);
}
