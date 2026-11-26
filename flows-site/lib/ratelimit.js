// Rate limiting that never touches D1. Visitors are identified by a hash of
// their IP address that changes every day, so even the short-lived counters
// never contain a raw address.
//
// If a KV namespace is bound as RATE_LIMIT, counters live there (shared across
// Cloudflare's servers, expiring on their own). Otherwise they live in the
// memory of the running worker, which is weaker (each server counts on its
// own, and counts reset when the worker restarts) but needs no setup.

import { HttpError } from './http.js';
import { hex, sha256 } from './crypto.js';

const memory = new Map();

async function visitorKey(request, bucket) {
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  const day = new Date().toISOString().slice(0, 10);
  return `rl:${bucket}:${hex(await sha256(`${day}|${bucket}|${ip}`)).slice(0, 32)}`;
}

/** Counts one attempt and throws 429 when `limit` attempts per window are exceeded. */
export async function rateLimit(env, request, bucket, limit, windowSeconds = 3600) {
  const key = await visitorKey(request, bucket);
  const now = Date.now();

  if (env.RATE_LIMIT) {
    const stored = await env.RATE_LIMIT.get(key, 'json');
    const entry = stored && stored.reset > now ? stored : { count: 0, reset: now + windowSeconds * 1000 };
    entry.count += 1;
    const ttl = Math.max(60, Math.ceil((entry.reset - now) / 1000));
    await env.RATE_LIMIT.put(key, JSON.stringify(entry), { expirationTtl: ttl });
    if (entry.count > limit) throw tooMany(entry.reset - now);
    return;
  }

  if (memory.size > 10000) {
    for (const [k, e] of memory) if (e.reset <= now) memory.delete(k);
  }
  let entry = memory.get(key);
  if (!entry || entry.reset <= now) {
    entry = { count: 0, reset: now + windowSeconds * 1000 };
    memory.set(key, entry);
  }
  entry.count += 1;
  if (entry.count > limit) throw tooMany(entry.reset - now);
}

function tooMany(ms) {
  const retryAfter = Math.max(1, Math.ceil(ms / 1000));
  const minutes = Math.ceil(retryAfter / 60);
  return new HttpError(429, `Too many attempts from this connection. Please try again in about ${minutes} minute${minutes === 1 ? '' : 's'}.`, {
    retryAfter,
  });
}
