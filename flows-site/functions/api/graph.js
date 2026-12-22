// GET /api/graph — every published article (no bodies) and the flows between them.
// With ?lang=tr (or en), titles, summaries, notes, tags and theme names are
// given in that language where a piece was written in the other one.
import { getGraph } from '../../lib/db.js';
import { json } from '../../lib/http.js';
import { isLang, translateGraph } from '../../lib/translate.js';

export async function onRequestGet({ env, request, waitUntil }) {
  const params = new URL(request.url).searchParams;
  const fresh = params.has('fresh');
  const lang = params.get('lang');
  let graph = await getGraph(env.DB);
  if (isLang(lang)) graph = await translateGraph(env, graph, lang, { waitUntil });
  // A map still being translated is not kept in caches.
  const cache = fresh || graph.translation?.pending ? 'no-store' : 'public, max-age=60';
  return json(graph, { headers: { 'cache-control': cache } });
}
