// Ferramenta da loja pela linha de comando (o painel em /admin, exclusivo da conta admin@admin.com, faz o mesmo pelo navegador).
//   npm run pedidos                                 → últimos 30 pedidos
//   npm run status -- V073-1A2B3C confirmado        → muda o status (cancelar devolve ao estoque)
// Com TURSO_DATABASE_URL/TURSO_AUTH_TOKEN no .env, age sobre o banco de produção;
// sem elas, sobre o banco local em data/.
import { getDb } from './db.mjs';
import { STATUS } from './catalog.mjs';

const [cmd, arg, status] = process.argv.slice(2);
const db = await getDb();
console.log(process.env.TURSO_DATABASE_URL ? '· banco: Turso (produção)' : '· banco: local (data/)');

if (cmd === 'list') {
  const { rows, columns } = await db.execute(`SELECT o.code, o.status, o.total, o.receive, o.created_at, u.name, u.email
    FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.id DESC LIMIT 30`);
  console.table(rows.map(r => Object.fromEntries(columns.map(c => [c, r[c]]))));
} else if (cmd === 'status' && arg && STATUS.includes(status)) {
  const code = arg.toUpperCase();
  const o = (await db.execute({ sql: 'SELECT id, status FROM orders WHERE code = ?', args: [code] })).rows[0];
  if (!o) console.log(`Pedido ${code} não encontrado.`);
  else if (o.status === status) console.log(`${code} já está "${status}".`);
  else {
    const id = Number(o.id), stmts = [];
    // saindo de cancelado → volta a reservar; entrando em cancelado → devolve ao estoque
    const sign = status === 'cancelado' ? '+' : o.status === 'cancelado' ? '-' : null;
    if (sign) stmts.push({
      sql: `UPDATE flavors SET stock = stock ${sign} (SELECT COALESCE(SUM(qty), 0) FROM order_items WHERE order_id = ? AND flavor_id = flavors.id)
            WHERE stock IS NOT NULL AND id IN (SELECT flavor_id FROM order_items WHERE order_id = ?)`, args: [id, id] });
    stmts.push({ sql: "UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?", args: [status, id] });
    try { await db.batch(stmts, 'write'); console.log(`${code}: ${o.status} → ${status}`); }
    catch (e) { console.log(/CHECK/i.test(String(e.message)) ? 'Sem estoque suficiente para reabrir este pedido.' : e.message); }
  }
} else {
  console.log('Uso:\n  npm run pedidos\n  npm run status -- <CÓDIGO> <' + STATUS.join('|') + '>');
}
db.close();
