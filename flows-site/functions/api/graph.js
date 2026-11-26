// GET /api/graph — every published article (no bodies) and the flows between them.
import { getGraph } from '../../lib/db.js';
import { json } from '../../lib/http.js';

export async function onRequestGet({ env, request }) {
  const fresh = new URL(request.url).searchParams.has('fresh');
  return json(await getGraph(env.DB), { headers: { 'cache-control': fresh ? 'no-store' : 'public, max-age=60' } });
}
