// API de contas e pedidos — usada pela função da Vercel (api/index.mjs)
// e pelo servidor local (server/server.mjs).
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { getDb } from './db.mjs';
import { CATALOG, MAX_QTY, RECEIVE, lineTotal, round2 } from './catalog.mjs';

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

async function currentUser(req) {
  const tok = parseCookies(req.headers.cookie)[COOKIE];
  if (!tok || tok.length > 100) return null;
  const s = await one('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?', [sha256(tok)]);
  if (!s) return null;
  if (Number(s.expires_at) < Date.now()) { await run('DELETE FROM sessions WHERE token_hash = ?', [sha256(tok)]); return null; }
  return one('SELECT id, name, email, created_at FROM users WHERE id = ?', [s.user_id]);
}
async function startSession(req, res, userId) {
  const token = randomBytes(32).toString('base64url');
  await (await getDb()).batch([
    { sql: 'DELETE FROM sessions WHERE expires_at < ?', args: [Date.now()] },
    { sql: 'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', args: [sha256(token), userId, Date.now() + SESSION_DAYS * 864e5] },
  ], 'write');
  res.setHeader('Set-Cookie', sessionCookie(req, token, SESSION_DAYS * 86400));
}
const publicUser = u => ({ id: Number(u.id), name: u.name, email: u.email, since: iso(u.created_at) });

const ORDER_COLS = 'id, code, status, receive, total, created_at, updated_at';
async function withItems(orderRows) {
  if (!orderRows.length) return [];
  const ids = orderRows.map(o => Number(o.id));
  const items = await all(`SELECT order_id, product_id, label, flavor, qty, kit, unit_price, total FROM order_items WHERE order_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ids);
  return orderRows.map(o => ({
    code: o.code, status: o.status, receive: o.receive, total: Number(o.total),
    createdAt: iso(o.created_at), updatedAt: iso(o.updated_at),
    items: items.filter(i => Number(i.order_id) === Number(o.id)).map(i => ({
      id: i.product_id, label: i.label, flavor: i.flavor, qty: Number(i.qty), kit: !!Number(i.kit), unit_price: Number(i.unit_price), total: Number(i.total),
    })),
  }));
}
const orderByCode = (code, userId) => one(`SELECT ${ORDER_COLS} FROM orders WHERE code = ? AND user_id = ?`, [code, userId]);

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

  if (path === '/api/auth/register' && method === 'POST') {
    const b = await readJSON(req);
    if (await limited('reg:' + ip, 8, 60 * 60 * 1000)) return fail(res, 429, 'Muitas tentativas. Tente de novo mais tarde.');
    const name = String(b.name || '').trim().replace(/\s+/g, ' ');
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
    return send(res, 201, { user: publicUser(await one('SELECT id, name, email, created_at FROM users WHERE id = ?', [id])) });
  }

  if (path === '/api/auth/login' && method === 'POST') {
    const b = await readJSON(req);
    const email = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '');
    if (await limited('login:' + ip, 20, 15 * 60 * 1000) || await limited('login:' + email, 8, 15 * 60 * 1000)) return fail(res, 429, 'Muitas tentativas. Aguarde alguns minutos.');
    const u = validEmail(email) ? await one('SELECT id, name, email, pass_hash, created_at FROM users WHERE email = ?', [email]) : null;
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

  if (!path.startsWith('/api/orders')) return fail(res, 404, 'Rota não encontrada.');

  // ---- daqui para baixo precisa de sessão
  const user = await currentUser(req);
  if (!user) return fail(res, 401, 'Entre na sua conta para continuar.');
  const uid = Number(user.id);

  if (path === '/api/orders' && method === 'GET') {
    const rows = await all(`SELECT ${ORDER_COLS} FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 100`, [uid]);
    return send(res, 200, { orders: await withItems(rows) });
  }

  if (path === '/api/orders' && method === 'POST') {
    const b = await readJSON(req);
    if (await limited('order:' + uid, 30, 60 * 60 * 1000)) return fail(res, 429, 'Muitos pedidos em pouco tempo. Fale com a gente no WhatsApp.');
    const items = Array.isArray(b.items) ? b.items.slice(0, 20) : [];
    const receive = b.receive;
    if (!RECEIVE.includes(receive)) return fail(res, 400, 'Escolha entrega ou retirada.');
    if (!items.length) return fail(res, 400, 'Pedido vazio.');
    const lines = [];
    for (const it of items) {
      const p = CATALOG[it?.id];
      const qty = Math.trunc(Number(it?.qty));
      if (!p) return fail(res, 400, 'Produto inválido.');
      if (!p.flavors.includes(it.flavor)) return fail(res, 400, `Sabor indisponível para ${p.name} ${p.em}.`);
      if (!(qty >= 1 && qty <= MAX_QTY)) return fail(res, 400, `Quantidade deve ser de 1 a ${MAX_QTY}.`);
      const kit = !!it.kit;
      lines.push({ id: it.id, label: `${p.name} ${p.em}`, flavor: it.flavor, qty, kit, unit: p.price, total: lineTotal(p.price, qty, kit) });
    }
    const total = round2(lines.reduce((s, l) => s + l.total, 0));
    const db = await getDb();
    for (let attempt = 0; ; attempt++) {
      const code = 'V073-' + randomBytes(3).toString('hex').toUpperCase();
      try {
        // pedido + itens numa única transação
        await db.batch([
          { sql: 'INSERT INTO orders (code, user_id, receive, total) VALUES (?, ?, ?, ?)', args: [code, uid, receive, total] },
          ...lines.map(l => ({
            sql: 'INSERT INTO order_items (order_id, product_id, label, flavor, qty, kit, unit_price, total) VALUES ((SELECT id FROM orders WHERE code = ?), ?, ?, ?, ?, ?, ?, ?)',
            args: [code, l.id, l.label, l.flavor, l.qty, l.kit ? 1 : 0, l.unit, l.total],
          })),
        ], 'write');
        const [order] = await withItems([await orderByCode(code, uid)]);
        return send(res, 201, { order });
      } catch (e) {
        if (attempt < 3 && /UNIQUE/i.test(String(e.message))) continue;   // código repetido: sorteia outro
        throw e;
      }
    }
  }

  const m = path.match(/^\/api\/orders\/(V073-[0-9A-F]{4,8})\/cancel$/);
  if (m && method === 'POST') {
    const o = await orderByCode(m[1], uid);
    if (!o) return fail(res, 404, 'Pedido não encontrado.');
    if (o.status === 'cancelado') return fail(res, 409, 'Este pedido já está cancelado.');
    if (o.status !== 'aguardando') return fail(res, 409, 'Este pedido já foi confirmado — fale com a gente no WhatsApp para alterar.');
    await run("UPDATE orders SET status = 'cancelado', updated_at = datetime('now') WHERE id = ? AND status = 'aguardando'", [Number(o.id)]);
    const [order] = await withItems([await orderByCode(m[1], uid)]);
    return send(res, 200, { order });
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
