// Ferramenta da loja para ver pedidos e atualizar o status.
//   npm run pedidos                                 → últimos 30 pedidos
//   npm run status -- V073-1A2B3C confirmado        → muda o status
// Status: aguardando | confirmado | entregue | cancelado
// Com TURSO_DATABASE_URL/TURSO_AUTH_TOKEN no .env, age sobre o banco de produção;
// sem elas, sobre o banco local em data/.
import { getDb } from './db.mjs';

const STATUS = ['aguardando', 'confirmado', 'entregue', 'cancelado'];
const [cmd, code, status] = process.argv.slice(2);
const db = await getDb();
console.log(process.env.TURSO_DATABASE_URL ? '· banco: Turso (produção)' : '· banco: local (data/)');

if (cmd === 'list') {
  const { rows, columns } = await db.execute(`SELECT o.code, o.status, o.total, o.receive, o.created_at, u.name, u.email
    FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.id DESC LIMIT 30`);
  console.table(rows.map(r => Object.fromEntries(columns.map(c => [c, r[c]]))));
} else if (cmd === 'status' && code && STATUS.includes(status)) {
  const r = await db.execute({ sql: "UPDATE orders SET status = ?, updated_at = datetime('now') WHERE code = ?", args: [status, code.toUpperCase()] });
  console.log(r.rowsAffected ? `${code.toUpperCase()} → ${status}` : `Pedido ${code} não encontrado.`);
} else {
  console.log('Uso:\n  npm run pedidos\n  npm run status -- <CÓDIGO> <' + STATUS.join('|') + '>');
}
db.close();
