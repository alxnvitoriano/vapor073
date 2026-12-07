// Função da Vercel: todas as rotas /api/* chegam aqui (ver rewrites em vercel.json).
import { handleApi } from '../server/app.mjs';

export default async function handler(req, res) {
  const u = new URL(req.url, 'http://x');
  let path = u.pathname.replace(/\/+$/, '');
  // depois do rewrite a URL pode chegar como /api/index?route=auth/me
  if (path === '/api' || path === '/api/index') path = '/api/' + (u.searchParams.get('route') || '');
  return handleApi(req, res, path);
}
