// Ferramenta da loja para atualizar o status dos pedidos (rodar no servidor).
//   node server/admin.mjs list                      → últimos 30 pedidos
//   node server/admin.mjs status V073-1A2B3C confirmado
// Status: aguardando | confirmado | entregue | cancelado
import { DatabaseSync } from 'node:sqlite';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const DATA = process.env.DATA_DIR || join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
const db = new DatabaseSync(join(DATA, 'vapor073.db'));
const STATUS = ['aguardando', 'confirmado', 'entregue', 'cancelado'];
const [cmd, code, status] = process.argv.slice(2);

if (cmd === 'list') {
  const rows = db.prepare(`SELECT o.code, o.status, o.total, o.receive, o.created_at, u.name, u.email
    FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.id DESC LIMIT 30`).all();
  console.table(rows);
} else if (cmd === 'status' && code && STATUS.includes(status)) {
  const r = db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE code = ?").run(status, code.toUpperCase());
  console.log(r.changes ? `${code} → ${status}` : `Pedido ${code} não encontrado.`);
} else {
  console.log('Uso:\n  node server/admin.mjs list\n  node server/admin.mjs status <CÓDIGO> <' + STATUS.join('|') + '>');
}
