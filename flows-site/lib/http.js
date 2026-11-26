export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export function json(data, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

export function errorResponse(err) {
  if (err instanceof HttpError) {
    const headers = err.extra.retryAfter ? { 'retry-after': String(err.extra.retryAfter) } : {};
    return json({ error: err.message, ...(err.extra.errors ? { errors: err.extra.errors } : {}) }, { status: err.status, headers });
  }
  console.error(err && err.stack ? err.stack : err);
  return json({ error: 'Something went wrong on the server.' }, { status: 500 });
}

/** Reads a JSON body, refusing anything larger than maxBytes. */
export async function readJson(request, maxBytes = 256 * 1024) {
  // Requiring a JSON content type means a cross-site page can't send a body
  // here without a CORS preflight, which this API never grants.
  if (!(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'Send the request as JSON.');
  }
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > maxBytes) throw new HttpError(413, 'That submission is too large.');
  const text = await request.text();
  if (new TextEncoder().encode(text).length > maxBytes) throw new HttpError(413, 'That submission is too large.');
  if (!text) return {};
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not an object');
    return data;
  } catch {
    throw new HttpError(400, 'The request body must be a JSON object.');
  }
}

/** Today's date only (YYYY-MM-DD, UTC) — precise timestamps are never stored. */
export const today = () => new Date().toISOString().slice(0, 10);

export const ID_RE = /^[0-9a-z]{10}$/;

export function requireId(params) {
  const id = String(params.id || '');
  if (!ID_RE.test(id)) throw new HttpError(404, 'No such article.');
  return id;
}
