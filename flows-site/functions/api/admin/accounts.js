// GET /api/admin/accounts — every shepherd account, with its passphrase, how
// many animals are in its herd and how many pieces it has signed.
import { revealPassphrase } from '../../../lib/accounts.js';
import { json } from '../../../lib/http.js';

export async function onRequestGet({ env }) {
  const { results } = await env.DB.prepare(
    `SELECT a.*, (SELECT COUNT(*) FROM articles p WHERE p.account = a.id) AS pieces
       FROM accounts a ORDER BY a.created_at DESC, a.id`,
  ).all();
  const accounts = [];
  for (const row of results) {
    let herd = 0;
    try {
      herd = JSON.parse(row.read).length;
    } catch {
      /* an unreadable herd counts as empty */
    }
    accounts.push({
      id: row.id,
      username: row.username,
      signature: row.signature,
      passphrase: await revealPassphrase(env, row),
      herd,
      pieces: row.pieces,
      created_at: row.created_at,
      updated_at: row.updated_at,
    });
  }
  return json({ accounts });
}
