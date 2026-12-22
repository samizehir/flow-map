// GET    /api/admin/:id — any article (any status), with its connections, pending edit,
//                        and the shepherd who signed it (with their passphrase).
// PATCH  /api/admin/:id — edit title, pen name, body, summary, link, tags and flows.
// DELETE /api/admin/:id — delete the article, its flows and any pending edit.
import { getAccount, revealPassphrase } from '../../../lib/accounts.js';
import { deleteArticle, getArticle, getRevision, requirePublishedTargets, updateStatements } from '../../../lib/db.js';
import { HttpError, json, readJson, requireId } from '../../../lib/http.js';
import { validateArticle } from '../../../lib/validate.js';

export async function onRequestGet({ env, params }) {
  const id = requireId(params);
  const article = await getArticle(env.DB, id, { status: null });
  if (!article) throw new HttpError(404, 'No such article.');
  const link = await env.DB.prepare('SELECT account FROM articles WHERE id = ?').bind(id).first('account');
  const account = link ? await getAccount(env.DB, link) : null;
  const shepherd = account ? { username: account.username, passphrase: await revealPassphrase(env, account) } : null;
  return json({ ...article, shepherd, revision: await getRevision(env.DB, id) });
}

export async function onRequestPatch({ env, params, request }) {
  const id = requireId(params);
  const exists = await env.DB.prepare('SELECT id FROM articles WHERE id = ?').bind(id).first();
  if (!exists) throw new HttpError(404, 'No such article.');
  const { value, errors } = validateArticle(await readJson(request), { selfId: id });
  if (errors.length) throw new HttpError(400, 'Please fix the highlighted fields.', { errors });
  await requirePublishedTargets(env.DB, value);
  await env.DB.batch(updateStatements(env.DB, id, value, { penName: true }));
  return json(await getArticle(env.DB, id, { status: null }));
}

export async function onRequestDelete({ env, params }) {
  const id = requireId(params);
  await deleteArticle(env.DB, id);
  return json({ id, deleted: true });
}
