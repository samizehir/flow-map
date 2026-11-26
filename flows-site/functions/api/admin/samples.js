// POST   /api/admin/samples — (re)load the sample articles.
// DELETE /api/admin/samples — remove every sample article and its flows.
import { clearSamples, insertSamples } from '../../../lib/db.js';
import { json } from '../../../lib/http.js';

export async function onRequestPost({ env }) {
  return json({ loaded: await insertSamples(env.DB) });
}

export async function onRequestDelete({ env }) {
  return json({ removed: await clearSamples(env.DB) });
}
