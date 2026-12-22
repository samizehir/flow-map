// GET /api/admin/map — the admin's map document (themes, painted rivers, placed pieces).
// PUT /api/admin/map — save it. The body names the rev it was loaded at; see lib/mapdoc.js.
import { getMap, saveMap } from '../../../lib/mapdoc.js';
import { json, readJson } from '../../../lib/http.js';

export async function onRequestGet({ env }) {
  return json(await getMap(env.DB), { headers: { 'cache-control': 'no-store' } });
}

export async function onRequestPut({ env, request }) {
  return json(await saveMap(env.DB, await readJson(request, 1024 * 1024)), { headers: { 'cache-control': 'no-store' } });
}
