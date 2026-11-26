// Runs before every /api/* route: makes sure the database is ready, turns
// thrown errors into JSON, and adds security headers.
import { ensureSchema } from '../../lib/db.js';
import { errorResponse } from '../../lib/http.js';

const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
};

export async function onRequest(context) {
  let response;
  try {
    await ensureSchema(context.env);
    response = await context.next();
  } catch (err) {
    response = errorResponse(err);
  }
  response = new Response(response.body, response);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.headers.set(name, value);
  return response;
}
