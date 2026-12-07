// Conexão com o banco (libSQL).
//  • Produção (Vercel): Turso — defina TURSO_DATABASE_URL e TURSO_AUTH_TOKEN.
//  • Local: sem variáveis, usa o arquivo data/vapor073.db (SQLite).
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const SCHEMA = `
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
CREATE INDEX IF NOT EXISTS order_items_order ON order_items(order_id);
CREATE TABLE IF NOT EXISTS attempts (
  key TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS attempts_key ON attempts(key, at);
`;

let ready = null;

/** Cliente libSQL pronto, com o schema criado. Reaproveitado entre requisições. */
export function getDb() {
  ready ??= (async () => {
    let url = process.env.TURSO_DATABASE_URL;
    const authToken = process.env.TURSO_AUTH_TOKEN;
    let createClient;
    if (url) {
      // remoto: cliente HTTP puro, sem binário nativo (ideal para a Vercel)
      ({ createClient } = await import('@libsql/client/web'));
    } else {
      if (process.env.VERCEL) throw Object.assign(new Error('TURSO_DATABASE_URL não configurada'), { status: 503 });
      const dir = process.env.DATA_DIR || join(ROOT, 'data');
      mkdirSync(dir, { recursive: true });
      url = pathToFileURL(join(dir, 'vapor073.db')).href;
      ({ createClient } = await import('@libsql/client'));
    }
    const db = createClient({ url, authToken });
    await db.executeMultiple(SCHEMA);
    return db;
  })().catch(e => { ready = null; throw e; });
  return ready;
}
