// API de contas e pedidos — usada pela função da Vercel (api/index.mjs)
// e pelo servidor local (server/server.mjs).
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { getDb } from './db.mjs';
import { KIT_PRICE, BULK_MIN, BULK_OFF, MAX_QTY, RECEIVE, STATUS, NEXT_STATUS, lineTotal, round2 } from './catalog.mjs';

const scrypt = promisify(scryptCb);
const SESSION_DAYS = 30;
const COOKIE = 'v073_sid';
const FORCE_SECURE = process.env.COOKIE_SECURE === '1';

/* ---------------- helpers ---------------- */
const sha256 = s => createHash('sha256').update(s).digest('hex');
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

async function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = await scrypt(pw.normalize('NFKC'), salt, 64, SCRYPT);
  return `scrypt$16384$8$1$${salt.toString('base64')}$${key.toString('base64')}`;
}
async function verifyPassword(pw, stored) {
  const [alg, N, r, p, saltB64, keyB64] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const want = Buffer.from(keyB64, 'base64');
  const got = await scrypt(pw.normalize('NFKC'), Buffer.from(saltB64, 'base64'), want.length, { N: +N, r: +r, p: +p, maxmem: SCRYPT.maxmem });
  return got.length === want.length && timingSafeEqual(got, want);
}
// trabalho constante para e-mails inexistentes: o tempo de resposta não revela quais contas existem
let dummyHash = null;
const getDummyHash = () => (dummyHash ??= hashPassword(randomBytes(12).toString('hex')));

function ageOn(birth, now = new Date()) {
  const [y, m, d] = birth.split('-').map(Number);
  let a = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) a--;
  return a;
}
const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const validEmail = s => typeof s === 'string' && s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
const iso = s => String(s).replace(' ', 'T') + 'Z';

async function one(sql, args = []) { const r = await (await getDb()).execute({ sql, args }); return r.rows[0] || null; }
async function all(sql, args = []) { return (await (await getDb()).execute({ sql, args })).rows; }
async function run(sql, args = []) { return (await getDb()).execute({ sql, args }); }

// limite de tentativas guardado no banco (funciona entre instâncias serverless)
async function limited(key, max, windowMs) {
  const db = await getDb(), now = Date.now();
  const [, r] = await db.batch([
    { sql: 'INSERT INTO attempts (key, at) VALUES (?, ?)', args: [key, now] },
    { sql: 'SELECT COUNT(*) AS n FROM attempts WHERE key = ? AND at > ?', args: [key, now - windowMs] },
  ], 'write');
  if (Math.random() < 0.02) db.execute({ sql: 'DELETE FROM attempts WHERE at < ?', args: [now - 864e5] }).catch(() => { });
  return Number(r.rows[0].n) > max;
}

function parseCookies(h = '') {
  const out = {};
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { } }
  }
  return out;
}
const isSecure = req => FORCE_SECURE || req.headers['x-forwarded-proto'] === 'https' || !!req.socket?.encrypted;
const sessionCookie = (req, token, maxAge) =>
  `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isSecure(req) ? '; Secure' : ''}`;
// na Vercel o IP real vem do proxy; localmente, do socket (cabeçalhos podem ser forjados)
const clientIp = req => (process.env.VERCEL && (req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim())) || req.socket?.remoteAddress || '?';

function send(res, status, body, headers = {}) {
  const data = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(data);
}
const fail = (res, status, error) => send(res, status, { error });

async function readJSON(req, limit = 16 * 1024) {
  // a Vercel já entrega o corpo pronto em req.body
  if ('body' in req) {
    let b; try { b = req.body; } catch { throw Object.assign(new Error('json'), { status: 400 }); }
    if (b && typeof b === 'object' && !Buffer.isBuffer(b)) return b;
    if (typeof b === 'string' || Buffer.isBuffer(b)) {
      if (b.length > limit) throw Object.assign(new Error('payload'), { status: 413 });
      try { return JSON.parse(String(b) || '{}'); } catch { throw Object.assign(new Error('json'), { status: 400 }); }
    }
  }
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error('payload'), { status: 413 }); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('json'), { status: 400 }); }
}

// O painel /admin é exclusivo desta conta. Nenhuma outra tem acesso, nem por variável de ambiente nem pelo banco.
const ADMIN_EMAIL = 'admin@admin.com';
const isAdmin = u => !!u && String(u.email).trim().toLowerCase() === ADMIN_EMAIL;
const USER_COLS = 'id, name, email, created_at';

async function currentUser(req) {
  const tok = parseCookies(req.headers.cookie)[COOKIE];
  if (!tok || tok.length > 100) return null;
  const s = await one('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?', [sha256(tok)]);
  if (!s) return null;
  if (Number(s.expires_at) < Date.now()) { await run('DELETE FROM sessions WHERE token_hash = ?', [sha256(tok)]); return null; }
  return one(`SELECT ${USER_COLS} FROM users WHERE id = ?`, [s.user_id]);
}
async function startSession(req, res, userId) {
  const token = randomBytes(32).toString('base64url');
  await (await getDb()).batch([
    { sql: 'DELETE FROM sessions WHERE expires_at < ?', args: [Date.now()] },
    { sql: 'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', args: [sha256(token), userId, Date.now() + SESSION_DAYS * 864e5] },
  ], 'write');
  res.setHeader('Set-Cookie', sessionCookie(req, token, SESSION_DAYS * 86400));
}
const publicUser = u => ({ id: Number(u.id), name: u.name, email: u.email, since: iso(u.created_at), admin: isAdmin(u) });

/* ---------------- catálogo ---------------- */
async function loadCatalog(includeInactive = false) {
  const [pr, fl] = await (await getDb()).batch([
    `SELECT id, name, em, price, active FROM products ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY sort, id`,
    'SELECT id, product_id, name, color, stock FROM flavors ORDER BY sort, id',
  ], 'read');
  return pr.rows.map(p => ({
    id: p.id, name: p.name, em: p.em, price: Number(p.price), active: !!Number(p.active),
    flavors: fl.rows.filter(f => f.product_id === p.id).map(f => ({ id: Number(f.id), name: f.name, color: f.color, stock: f.stock == null ? null : Number(f.stock) })),
  }));
}
const stockMsg = (p, f) => f.stock > 0
  ? `Só ${f.stock === 1 ? 'resta 1 unidade' : `restam ${f.stock} unidades`} de ${p.name} ${p.em} — ${f.name}.`
  : `${p.name} ${p.em} — ${f.name} esgotou.`;

/* ---------------- pedidos ---------------- */
const ORDER_COLS = 'o.id, o.code, o.status, o.receive, o.total, o.created_at, o.updated_at';
async function withItems(orderRows) {
  if (!orderRows.length) return [];
  const ids = orderRows.map(o => Number(o.id));
  const items = await all(`SELECT order_id, product_id, label, flavor, qty, kit, unit_price, total FROM order_items WHERE order_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ids);
  return orderRows.map(o => ({
    code: o.code, status: o.status, receive: o.receive, total: Number(o.total),
    createdAt: iso(o.created_at), updatedAt: iso(o.updated_at),
    ...(o.customer_email ? { customer: { name: o.customer_name, email: o.customer_email } } : {}),
    items: items.filter(i => Number(i.order_id) === Number(o.id)).map(i => ({
      id: i.product_id, label: i.label, flavor: i.flavor, qty: Number(i.qty), kit: !!Number(i.kit), unit_price: Number(i.unit_price), total: Number(i.total),
    })),
  }));
}
const orderByCode = (code, userId) => one(`SELECT ${ORDER_COLS} FROM orders o WHERE o.code = ? AND o.user_id = ?`, [code, userId]);
const adminOrderByCode = code => one(`SELECT ${ORDER_COLS}, u.name AS customer_name, u.email AS customer_email FROM orders o JOIN users u ON u.id = o.user_id WHERE o.code = ?`, [code]);

// muda o status numa transação; ao cancelar, devolve ao estoque o que o pedido reservou.
// Tudo condicionado ao status atual, então dois cliques simultâneos não devolvem em dobro.
async function setOrderStatus(orderId, from, to) {
  const stmts = [];
  if (to === 'cancelado') stmts.push({
    sql: `UPDATE flavors SET stock = stock + (SELECT COALESCE(SUM(qty), 0) FROM order_items WHERE order_id = ? AND flavor_id = flavors.id)
          WHERE stock IS NOT NULL AND id IN (SELECT flavor_id FROM order_items WHERE order_id = ?)
            AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND status = ?)`,
    args: [orderId, orderId, orderId, from],
  });
  stmts.push({ sql: "UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ? AND status = ?", args: [to, orderId, from] });
  const res = await (await getDb()).batch(stmts, 'write');
  return res[res.length - 1].rowsAffected > 0;
}

/* ---------------- validação do painel ---------------- */
const cleanName = v => String(v ?? '').trim().replace(/\s+/g, ' ');
const parsePrice = v => { const n = round2(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 100000 ? n : null; };
// estoque: null/'' = sem controle; inteiro de 0 a 1.000.000; undefined = inválido
const parseStock = v => (v === null || v === '') ? null : (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 1e6 ? Number(v) : undefined);
const validColor = v => /^#[0-9a-f]{6}$/i.test(String(v));

/* ---------------- rotas ---------------- */
async function routes(req, res, path) {
  const method = req.method;
  // CSRF: chamadas que mudam estado precisam ser JSON e da mesma origem
  if (method !== 'GET') {
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return fail(res, 415, 'Envie JSON.');
    const origin = req.headers.origin;
    let oh = ''; try { oh = origin ? new URL(origin).host : ''; } catch { oh = '?'; }
    if (origin && oh !== req.headers.host) return fail(res, 403, 'Origem não permitida.');
  }
  const ip = clientIp(req);

  if (path === '/api/auth/me' && method === 'GET') {
    await getDb();   // sem banco configurado → 503, e o site esconde o botão de conta
    const u = await currentUser(req);
    return send(res, 200, { user: u ? publicUser(u) : null });
  }

  if (path === '/api/catalog' && method === 'GET') {
    const products = (await loadCatalog()).map(({ active, ...p }) => ({ ...p, flavors: p.flavors.map(({ id, ...f }) => f) }));
    return send(res, 200, { kitPrice: KIT_PRICE, bulkMin: BULK_MIN, bulkOff: BULK_OFF, maxQty: MAX_QTY, products });
  }

  if (path === '/api/auth/register' && method === 'POST') {
    const b = await readJSON(req);
    if (await limited('reg:' + ip, 8, 60 * 60 * 1000)) return fail(res, 429, 'Muitas tentativas. Tente de novo mais tarde.');
    const name = cleanName(b.name);
    const email = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '');
    const birthdate = String(b.birthdate || '');
    if (name.length < 2 || name.length > 60) return fail(res, 400, 'Informe seu nome (2 a 60 caracteres).');
    if (!validEmail(email)) return fail(res, 400, 'E-mail inválido.');
    if (password.length < 8 || password.length > 128) return fail(res, 400, 'A senha precisa ter pelo menos 8 caracteres.');
    if (!validDate(birthdate)) return fail(res, 400, 'Data de nascimento inválida.');
    const age = ageOn(birthdate);
    if (age < 18) return fail(res, 403, 'Cadastro permitido apenas para maiores de 18 anos.');
    if (age > 120) return fail(res, 400, 'Data de nascimento inválida.');
    if (await one('SELECT 1 FROM users WHERE email = ?', [email])) return fail(res, 409, 'Já existe uma conta com este e-mail. Entre com sua senha.');
    const hash = await hashPassword(password);
    let r;
    try { r = await run('INSERT INTO users (name, email, pass_hash, birthdate) VALUES (?, ?, ?, ?)', [name, email, hash, birthdate]); }
    catch (e) { if (/UNIQUE/i.test(String(e.message))) return fail(res, 409, 'Já existe uma conta com este e-mail. Entre com sua senha.'); throw e; }
    const id = Number(r.lastInsertRowid);
    await startSession(req, res, id);
    return send(res, 201, { user: publicUser(await one(`SELECT ${USER_COLS} FROM users WHERE id = ?`, [id])) });
  }

  if (path === '/api/auth/login' && method === 'POST') {
    const b = await readJSON(req);
    const email = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '');
    if (await limited('login:' + ip, 20, 15 * 60 * 1000) || await limited('login:' + email, 8, 15 * 60 * 1000)) return fail(res, 429, 'Muitas tentativas. Aguarde alguns minutos.');
    const u = validEmail(email) ? await one(`SELECT ${USER_COLS}, pass_hash FROM users WHERE email = ?`, [email]) : null;
    const ok = await verifyPassword(password, u ? u.pass_hash : await getDummyHash());
    if (!u || !ok) return fail(res, 401, 'E-mail ou senha incorretos.');
    await startSession(req, res, Number(u.id));
    return send(res, 200, { user: publicUser(u) });
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    const tok = parseCookies(req.headers.cookie)[COOKIE];
    if (tok && tok.length <= 100) await run('DELETE FROM sessions WHERE token_hash = ?', [sha256(tok)]);
    return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }

  if (path.startsWith('/api/admin/')) return adminRoutes(req, res, path, method);
  if (!path.startsWith('/api/orders')) return fail(res, 404, 'Rota não encontrada.');

  // ---- daqui para baixo precisa de sessão
  const user = await currentUser(req);
  if (!user) return fail(res, 401, 'Entre na sua conta para continuar.');
  const uid = Number(user.id);

  if (path === '/api/orders' && method === 'GET') {
    const rows = await all(`SELECT ${ORDER_COLS} FROM orders o WHERE o.user_id = ? ORDER BY o.id DESC LIMIT 100`, [uid]);
    return send(res, 200, { orders: await withItems(rows) });
  }

  if (path === '/api/orders' && method === 'POST') {
    const b = await readJSON(req);
    if (await limited('order:' + uid, 30, 60 * 60 * 1000)) return fail(res, 429, 'Muitos pedidos em pouco tempo. Fale com a gente no WhatsApp.');
    const items = Array.isArray(b.items) ? b.items.slice(0, 20) : [];
    const receive = b.receive;
    if (!RECEIVE.includes(receive)) return fail(res, 400, 'Escolha entrega ou retirada.');
    if (!items.length) return fail(res, 400, 'Pedido vazio.');
    const byId = Object.fromEntries((await loadCatalog()).map(p => [p.id, p]));
    const lines = [], need = new Map();   // flavorId → quantidade total pedida
    for (const it of items) {
      const p = byId[it?.id];
      const qty = Math.trunc(Number(it?.qty));
      if (!p) return fail(res, 400, 'Um dos produtos não está mais à venda. Atualize o carrinho.');
      const f = p.flavors.find(x => x.name === it.flavor);
      if (!f) return fail(res, 400, `Sabor indisponível para ${p.name} ${p.em}: ${String(it.flavor).slice(0, 40)}.`);
      if (!(qty >= 1 && qty <= MAX_QTY)) return fail(res, 400, `Quantidade deve ser de 1 a ${MAX_QTY}.`);
      const kit = !!it.kit;
      need.set(f.id, { qty: (need.get(f.id)?.qty || 0) + qty, f, p });
      lines.push({ id: p.id, flavorId: f.id, label: `${p.name} ${p.em}`, flavor: f.name, qty, kit, unit: p.price, total: lineTotal(p.price, qty, kit) });
    }
    for (const { qty, f, p } of need.values()) if (f.stock !== null && f.stock < qty) return fail(res, 409, stockMsg(p, f));
    const total = round2(lines.reduce((s, l) => s + l.total, 0));
    const db = await getDb();
    for (let attempt = 0; ; attempt++) {
      const code = 'V073-' + randomBytes(3).toString('hex').toUpperCase();
      try {
        // pedido + itens + baixa do estoque numa única transação (o CHECK do estoque desfaz tudo se faltar)
        await db.batch([
          { sql: 'INSERT INTO orders (code, user_id, receive, total) VALUES (?, ?, ?, ?)', args: [code, uid, receive, total] },
          ...lines.map(l => ({
            sql: 'INSERT INTO order_items (order_id, product_id, flavor_id, label, flavor, qty, kit, unit_price, total) VALUES ((SELECT id FROM orders WHERE code = ?), ?, ?, ?, ?, ?, ?, ?, ?)',
            args: [code, l.id, l.flavorId, l.label, l.flavor, l.qty, l.kit ? 1 : 0, l.unit, l.total],
          })),
          ...[...need].map(([fid, { qty }]) => ({ sql: 'UPDATE flavors SET stock = stock - ? WHERE id = ? AND stock IS NOT NULL', args: [qty, fid] })),
        ], 'write');
        const [order] = await withItems([await orderByCode(code, uid)]);
        return send(res, 201, { order });
      } catch (e) {
        const msg = String(e.message);
        if (attempt < 3 && /UNIQUE/i.test(msg)) continue;   // código repetido: sorteia outro
        if (/CHECK/i.test(msg)) return fail(res, 409, 'Um dos sabores acabou de esgotar. Atualize o carrinho e tente de novo.');
        throw e;
      }
    }
  }

  const m = path.match(/^\/api\/orders\/(V073-[0-9A-F]{4,8})\/cancel$/);
  if (m && method === 'POST') {
    const o = await orderByCode(m[1], uid);
    if (!o) return fail(res, 404, 'Pedido não encontrado.');
    if (o.status === 'cancelado') return fail(res, 409, 'Este pedido já está cancelado.');
    if (o.status !== 'aguardando' || !(await setOrderStatus(Number(o.id), 'aguardando', 'cancelado')))
      return fail(res, 409, 'Este pedido já foi confirmado — fale com a gente no WhatsApp para alterar.');
    const [order] = await withItems([await orderByCode(m[1], uid)]);
    return send(res, 200, { order });
  }

  return fail(res, 404, 'Rota não encontrada.');
}

/* ---------------- painel admin ---------------- */
async function adminRoutes(req, res, path, method) {
  const user = await currentUser(req);
  if (!user) return fail(res, 401, 'Entre na sua conta para continuar.');
  if (!isAdmin(user)) return fail(res, 403, 'Acesso restrito à conta administradora.');
  let m;

  // pedidos: /api/admin/orders  ou  /api/admin/orders/<status>
  if ((m = path.match(/^\/api\/admin\/orders(?:\/([a-z]+))?$/)) && method === 'GET') {
    const st = m[1] && STATUS.includes(m[1]) ? m[1] : null;
    const rows = await all(`SELECT ${ORDER_COLS}, u.name AS customer_name, u.email AS customer_email FROM orders o JOIN users u ON u.id = o.user_id
      ${st ? 'WHERE o.status = ?' : ''} ORDER BY o.id DESC LIMIT 200`, st ? [st] : []);
    const counts = Object.fromEntries(STATUS.map(s => [s, 0]));
    for (const r of await all('SELECT status, COUNT(*) AS n FROM orders GROUP BY status')) counts[r.status] = Number(r.n);
    return send(res, 200, { orders: await withItems(rows), counts });
  }

  if ((m = path.match(/^\/api\/admin\/orders\/(V073-[0-9A-F]{4,8})\/status$/)) && method === 'POST') {
    const b = await readJSON(req);
    const o = await adminOrderByCode(m[1]);
    if (!o) return fail(res, 404, 'Pedido não encontrado.');
    if (!(NEXT_STATUS[o.status] || []).includes(b.status)) return fail(res, 409, `Não dá para mudar de "${o.status}" para "${String(b.status).slice(0, 20)}".`);
    if (!(await setOrderStatus(Number(o.id), o.status, b.status))) return fail(res, 409, 'O pedido mudou enquanto você editava. Atualize a lista.');
    const [order] = await withItems([await adminOrderByCode(m[1])]);
    return send(res, 200, { order });
  }

  if (path === '/api/admin/catalog' && method === 'GET') {
    return send(res, 200, { kitPrice: KIT_PRICE, products: await loadCatalog(true) });
  }

  // produto: preço e se está à venda
  if ((m = path.match(/^\/api\/admin\/products\/([a-z0-9-]{1,40})$/)) && method === 'POST') {
    const b = await readJSON(req);
    const sets = [], args = [];
    if ('price' in b) { const p = parsePrice(b.price); if (p === null) return fail(res, 400, 'Preço inválido (de R$ 1 a R$ 100.000).'); sets.push('price = ?'); args.push(p); }
    if ('active' in b) { sets.push('active = ?'); args.push(b.active ? 1 : 0); }
    if (!sets.length) return fail(res, 400, 'Nada para salvar.');
    const r = await run(`UPDATE products SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`, [...args, m[1]]);
    if (!r.rowsAffected) return fail(res, 404, 'Produto não encontrado.');
    return send(res, 200, { product: (await loadCatalog(true)).find(p => p.id === m[1]) });
  }

  // novo sabor
  if ((m = path.match(/^\/api\/admin\/products\/([a-z0-9-]{1,40})\/flavors$/)) && method === 'POST') {
    const b = await readJSON(req);
    const name = cleanName(b.name), color = b.color || '#9b5cff', stock = parseStock(b.stock ?? null);
    if (name.length < 2 || name.length > 40) return fail(res, 400, 'Nome do sabor: de 2 a 40 caracteres.');
    if (!validColor(color)) return fail(res, 400, 'Cor inválida.');
    if (stock === undefined) return fail(res, 400, 'Estoque inválido: use um número inteiro (ou deixe vazio para não controlar).');
    if (!(await one('SELECT 1 FROM products WHERE id = ?', [m[1]]))) return fail(res, 404, 'Produto não encontrado.');
    try {
      await run('INSERT INTO flavors (product_id, name, color, stock, sort) VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(sort), -1) + 1 FROM flavors WHERE product_id = ?))', [m[1], name, color, stock, m[1]]);
    } catch (e) { if (/UNIQUE/i.test(String(e.message))) return fail(res, 409, 'Este produto já tem um sabor com esse nome.'); throw e; }
    return send(res, 201, { product: (await loadCatalog(true)).find(p => p.id === m[1]) });
  }

  // editar sabor (nome, cor, estoque)
  if ((m = path.match(/^\/api\/admin\/flavors\/(\d{1,9})$/)) && method === 'POST') {
    const b = await readJSON(req);
    const sets = [], args = [];
    if ('name' in b) { const n = cleanName(b.name); if (n.length < 2 || n.length > 40) return fail(res, 400, 'Nome do sabor: de 2 a 40 caracteres.'); sets.push('name = ?'); args.push(n); }
    if ('color' in b) { if (!validColor(b.color)) return fail(res, 400, 'Cor inválida.'); sets.push('color = ?'); args.push(b.color); }
    if ('stock' in b) { const s = parseStock(b.stock); if (s === undefined) return fail(res, 400, 'Estoque inválido: use um número inteiro (ou deixe vazio para não controlar).'); sets.push('stock = ?'); args.push(s); }
    if (!sets.length) return fail(res, 400, 'Nada para salvar.');
    let r;
    try { r = await run(`UPDATE flavors SET ${sets.join(', ')} WHERE id = ?`, [...args, Number(m[1])]); }
    catch (e) { if (/UNIQUE/i.test(String(e.message))) return fail(res, 409, 'Este produto já tem um sabor com esse nome.'); throw e; }
    if (!r.rowsAffected) return fail(res, 404, 'Sabor não encontrado.');
    const f = await one('SELECT product_id FROM flavors WHERE id = ?', [Number(m[1])]);
    return send(res, 200, { product: (await loadCatalog(true)).find(p => p.id === f.product_id) });
  }

  if ((m = path.match(/^\/api\/admin\/flavors\/(\d{1,9})\/delete$/)) && method === 'POST') {
    const f = await one('SELECT product_id FROM flavors WHERE id = ?', [Number(m[1])]);
    if (!f) return fail(res, 404, 'Sabor não encontrado.');
    await run('DELETE FROM flavors WHERE id = ?', [Number(m[1])]);
    return send(res, 200, { product: (await loadCatalog(true)).find(p => p.id === f.product_id) });
  }

  return fail(res, 404, 'Rota não encontrada.');
}

/** Atende uma requisição /api/*. `path` é o caminho já normalizado (ex.: /api/auth/me). */
export async function handleApi(req, res, path) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    return await routes(req, res, path);
  } catch (e) {
    if (res.headersSent) return;
    if (e.status === 413) return fail(res, 413, 'Dados grandes demais.');
    if (e.status === 400) return fail(res, 400, 'Requisição inválida.');
    if (e.status === 503) return fail(res, 503, 'Contas indisponíveis no momento.');
    console.error(e);
    return fail(res, 500, 'Erro interno. Tente de novo.');
  }
}
