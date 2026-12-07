// VAPOR 073 — site + API de contas e pedidos.
// Zero dependências: Node >= 22.13 (node:sqlite, scrypt, http).
// Uso:  node server/server.mjs          (PORT=5173 por padrão)
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { join, normalize, extname, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';
import { CATALOG, MAX_QTY, RECEIVE, lineTotal, round2 } from './catalog.mjs';

const scrypt = promisify(scryptCb);
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = normalize(join(HERE, '..'));
const DATA = process.env.DATA_DIR || join(ROOT, 'data');
const PORT = +process.env.PORT || 5173;
const SESSION_DAYS = 30;
const COOKIE = 'v073_sid';
const FORCE_SECURE = process.env.COOKIE_SECURE === '1';

/* ---------------- database ---------------- */
mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(join(DATA, 'vapor073.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_hash TEXT NOT NULL,
  birthdate TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'aguardando',
  receive TEXT NOT NULL,
  total REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, id DESC);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  label TEXT NOT NULL,
  flavor TEXT NOT NULL,
  qty INTEGER NOT NULL,
  kit INTEGER NOT NULL DEFAULT 0,
  unit_price REAL NOT NULL,
  total REAL NOT NULL
);
`);
const q = {
  userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
  userById: db.prepare('SELECT id, name, email, birthdate, created_at FROM users WHERE id = ?'),
  insertUser: db.prepare('INSERT INTO users (name, email, pass_hash, birthdate) VALUES (?, ?, ?, ?)'),
  insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)'),
  session: db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at < ?'),
  insertOrder: db.prepare('INSERT INTO orders (code, user_id, receive, total) VALUES (?, ?, ?, ?)'),
  insertItem: db.prepare('INSERT INTO order_items (order_id, product_id, label, flavor, qty, kit, unit_price, total) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
  ordersByUser: db.prepare('SELECT id, code, status, receive, total, created_at, updated_at FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 100'),
  itemsByOrder: db.prepare('SELECT product_id AS id, label, flavor, qty, kit, unit_price, total FROM order_items WHERE order_id = ? ORDER BY id'),
  orderByCode: db.prepare('SELECT * FROM orders WHERE code = ? AND user_id = ?'),
  setStatus: db.prepare("UPDATE orders SET status = ?, updated_at = datetime('now') WHERE id = ?"),
  codeExists: db.prepare('SELECT 1 FROM orders WHERE code = ?'),
};
q.purgeSessions.run(Date.now());

/* ---------------- helpers ---------------- */
const sha256 = s => createHash('sha256').update(s).digest('hex');

async function hashPassword(pw) {
  const salt = randomBytes(16);
  const key = await scrypt(pw.normalize('NFKC'), salt, 64, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$16384$8$1$${salt.toString('base64')}$${key.toString('base64')}`;
}
async function verifyPassword(pw, stored) {
  const [alg, N, r, p, saltB64, keyB64] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const want = Buffer.from(keyB64, 'base64');
  const got = await scrypt(pw.normalize('NFKC'), Buffer.from(saltB64, 'base64'), want.length, { N: +N, r: +r, p: +p, maxmem: 64 * 1024 * 1024 });
  return got.length === want.length && timingSafeEqual(got, want);
}
// constant work for unknown e-mails, so response time doesn't reveal which accounts exist
const DUMMY_HASH = await hashPassword(randomBytes(12).toString('hex'));

function ageOn(birth, now = new Date()) {
  const [y, m, d] = birth.split('-').map(Number);
  let a = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) a--;
  return a;
}
const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const validEmail = s => typeof s === 'string' && s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);

function newCode() {
  for (;;) {
    const c = 'V073-' + randomBytes(3).toString('hex').toUpperCase();
    if (!q.codeExists.get(c)) return c;
  }
}

// naive in-memory limiter: N attempts per key per window
const buckets = new Map();
function limited(key, max = 10, windowMs = 15 * 60 * 1000) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || b.reset < now) { buckets.set(key, { n: 1, reset: now + windowMs }); return false; }
  b.n++;
  return b.n > max;
}
setInterval(() => { const now = Date.now(); for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k); }, 60_000).unref();

function parseCookies(h = '') {
  const out = {};
  for (const part of h.split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}
const isSecure = req => FORCE_SECURE || req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted;
function sessionCookie(req, token, maxAge) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isSecure(req) ? '; Secure' : ''}`;
}

function send(res, status, body, headers = {}) {
  const data = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(data);
}
const fail = (res, status, error) => send(res, status, { error });

async function readJSON(req, limit = 16 * 1024) {
  let size = 0; const chunks = [];
  for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error('payload'), { status: 413 }); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('json'), { status: 400 }); }
}

function currentUser(req) {
  const tok = parseCookies(req.headers.cookie)[COOKIE];
  if (!tok || tok.length > 100) return null;
  const s = q.session.get(sha256(tok));
  if (!s) return null;
  if (s.expires_at < Date.now()) { q.deleteSession.run(sha256(tok)); return null; }
  return q.userById.get(s.user_id) || null;
}
function startSession(req, res, userId) {
  const token = randomBytes(32).toString('base64url');
  q.insertSession.run(sha256(token), userId, Date.now() + SESSION_DAYS * 864e5);
  res.setHeader('Set-Cookie', sessionCookie(req, token, SESSION_DAYS * 86400));
}
const publicUser = u => ({ id: u.id, name: u.name, email: u.email, since: u.created_at.replace(' ', 'T') + 'Z' });

function orderWithItems(o) {
  return { code: o.code, status: o.status, receive: o.receive, total: o.total, createdAt: o.created_at.replace(' ', 'T') + 'Z', updatedAt: o.updated_at.replace(' ', 'T') + 'Z', items: q.itemsByOrder.all(o.id).map(i => ({ ...i, kit: !!i.kit })) };
}

/* ---------------- API ---------------- */
async function api(req, res, path) {
  const method = req.method;
  // CSRF: state-changing calls must be same-origin JSON (forms can't send application/json cross-site without CORS)
  if (method !== 'GET') {
    if (!String(req.headers['content-type'] || '').startsWith('application/json')) return fail(res, 415, 'Envie JSON.');
    const origin = req.headers.origin;
    let oh = ''; try { oh = origin ? new URL(origin).host : ''; } catch { oh = '?'; }
    if (origin && oh !== req.headers.host) return fail(res, 403, 'Origem não permitida.');
  }
  const ip = req.socket.remoteAddress || '?';

  if (path === '/api/auth/me' && method === 'GET') {
    const u = currentUser(req);
    return send(res, 200, { user: u ? publicUser(u) : null });
  }

  if (path === '/api/auth/register' && method === 'POST') {
    if (limited('reg:' + ip, 8, 60 * 60 * 1000)) return fail(res, 429, 'Muitas tentativas. Tente de novo mais tarde.');
    const b = await readJSON(req);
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
    if (q.userByEmail.get(email)) return fail(res, 409, 'Já existe uma conta com este e-mail. Entre com sua senha.');
    const hash = await hashPassword(password);
    const { lastInsertRowid } = q.insertUser.run(name, email, hash, birthdate);
    startSession(req, res, Number(lastInsertRowid));
    return send(res, 201, { user: publicUser(q.userById.get(Number(lastInsertRowid))) });
  }

  if (path === '/api/auth/login' && method === 'POST') {
    const b = await readJSON(req);
    const email = String(b.email || '').trim().toLowerCase();
    const password = String(b.password || '');
    if (limited('login:' + ip, 20) || limited('login:' + email, 8)) return fail(res, 429, 'Muitas tentativas. Aguarde alguns minutos.');
    const u = validEmail(email) ? q.userByEmail.get(email) : null;
    const ok = await verifyPassword(password, u ? u.pass_hash : DUMMY_HASH);
    if (!u || !ok) return fail(res, 401, 'E-mail ou senha incorretos.');
    startSession(req, res, u.id);
    return send(res, 200, { user: publicUser(u) });
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    const tok = parseCookies(req.headers.cookie)[COOKIE];
    if (tok) q.deleteSession.run(sha256(tok));
    return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }

  // ---- everything below needs a session
  const user = currentUser(req);
  if (path.startsWith('/api/orders') && !user) return fail(res, 401, 'Entre na sua conta para continuar.');

  if (path === '/api/orders' && method === 'GET') {
    return send(res, 200, { orders: q.ordersByUser.all(user.id).map(orderWithItems) });
  }

  if (path === '/api/orders' && method === 'POST') {
    if (limited('order:' + user.id, 30, 60 * 60 * 1000)) return fail(res, 429, 'Muitos pedidos em pouco tempo. Fale com a gente no Direct.');
    const b = await readJSON(req);
    const items = Array.isArray(b.items) ? b.items.slice(0, 20) : [];
    const receive = RECEIVE.includes(b.receive) ? b.receive : 'Combinar no Direct';
    if (!items.length) return fail(res, 400, 'Pedido vazio.');
    const lines = [];
    for (const it of items) {
      const p = CATALOG[it.id];
      const qty = Math.trunc(Number(it.qty));
      if (!p) return fail(res, 400, 'Produto inválido.');
      if (!p.flavors.includes(it.flavor)) return fail(res, 400, `Sabor indisponível para ${p.name} ${p.em}.`);
      if (!(qty >= 1 && qty <= MAX_QTY)) return fail(res, 400, `Quantidade deve ser de 1 a ${MAX_QTY}.`);
      const kit = !!it.kit;
      lines.push({ id: it.id, label: `${p.name} ${p.em}`, flavor: it.flavor, qty, kit, unit: p.price, total: lineTotal(p.price, qty, kit) });
    }
    const total = round2(lines.reduce((s, l) => s + l.total, 0));
    const code = newCode();
    db.exec('BEGIN');
    try {
      const { lastInsertRowid } = q.insertOrder.run(code, user.id, receive, total);
      for (const l of lines) q.insertItem.run(lastInsertRowid, l.id, l.label, l.flavor, l.qty, l.kit ? 1 : 0, l.unit, l.total);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return send(res, 201, { order: orderWithItems(q.orderByCode.get(code, user.id)) });
  }

  const m = path.match(/^\/api\/orders\/(V073-[0-9A-F]{4,8})\/cancel$/);
  if (m && method === 'POST') {
    const o = q.orderByCode.get(m[1], user.id);
    if (!o) return fail(res, 404, 'Pedido não encontrado.');
    if (o.status !== 'aguardando') return fail(res, 409, 'Este pedido já foi confirmado — fale com a gente no Direct para alterar.');
    q.setStatus.run('cancelado', o.id);
    return send(res, 200, { order: orderWithItems(q.orderByCode.get(m[1], user.id)) });
  }

  return fail(res, 404, 'Rota não encontrada.');
}

/* ---------------- static files ---------------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json' };
const PUBLIC = ['index.html', 'js' + sep, 'assets' + sep];   // only these are served

async function serveStatic(req, res, path) {
  let rel = decodeURIComponent(path).replace(/^\/+/, '') || 'index.html';
  const file = normalize(join(ROOT, rel));
  rel = file.slice(ROOT.length + 1);
  if (!file.startsWith(ROOT + sep) || !PUBLIC.some(p => rel === p || rel.startsWith(p)) || !TYPES[extname(file).toLowerCase()]) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não encontrado');
  }
  try {
    const st = await stat(file); if (!st.isFile()) throw 0;
    const buf = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()], 'Content-Length': buf.length, 'Cache-Control': rel === 'index.html' ? 'no-cache' : 'public, max-age=3600' });
    res.end(req.method === 'HEAD' ? undefined : buf);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Não encontrado'); }
}

http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  const path = new URL(req.url, 'http://x').pathname;
  try {
    if (path.startsWith('/api/')) return await api(req, res, path);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    return await serveStatic(req, res, path);
  } catch (e) {
    if (e.status) return fail(res, e.status, e.status === 413 ? 'Dados grandes demais.' : 'Requisição inválida.');
    console.error(e);
    if (!res.headersSent) fail(res, 500, 'Erro interno. Tente de novo.');
  }
}).listen(PORT, () => console.log(`VAPOR 073 em http://localhost:${PORT}`));
