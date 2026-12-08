// VAPOR 073 — servidor local: site + API (a mesma usada na Vercel).
// Uso:  npm start          (PORT=5173 por padrão; banco em data/ ou no Turso se houver .env)
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { join, normalize, extname, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleApi } from './app.mjs';

const ROOT = normalize(join(dirname(fileURLToPath(import.meta.url)), '..'));
const PORT = +process.env.PORT || 5173;

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json' };
const PUBLIC = ['index.html', 'admin.html', 'js' + sep, 'assets' + sep];   // só isto é servido

async function serveStatic(req, res, path) {
  let rel; try { rel = decodeURIComponent(path).replace(/^\/+/, '') || 'index.html'; } catch { rel = '?'; }
  if (rel === 'admin') rel = 'admin.html';   // igual ao cleanUrls da Vercel
  const file = normalize(join(ROOT, rel));
  rel = file.slice(ROOT.length + 1);
  if (!file.startsWith(ROOT + sep) || !PUBLIC.some(p => rel === p || rel.startsWith(p)) || !TYPES[extname(file).toLowerCase()]) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não encontrado');
  }
  try {
    const st = await stat(file); if (!st.isFile()) throw 0;
    const buf = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()], 'Content-Length': buf.length, 'Cache-Control': rel === 'index.html' ? 'no-cache' : rel === 'admin.html' ? 'no-store' : 'public, max-age=3600',
      ...(rel === 'admin.html' ? { 'X-Robots-Tag': 'noindex, nofollow' } : {}) });
    res.end(req.method === 'HEAD' ? undefined : buf);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Não encontrado'); }
}

http.createServer(async (req, res) => {
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  const path = new URL(req.url, 'http://x').pathname;
  if (path.startsWith('/api/')) return handleApi(req, res, path.replace(/\/+$/, ''));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  return serveStatic(req, res, path);
}).listen(PORT, () => console.log(`VAPOR 073 em http://localhost:${PORT}`));
