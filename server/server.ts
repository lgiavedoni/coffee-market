// Local market server: the JSON API (server/api.ts) and, after `vite build`, the game itself from dist/.
// In development Vite serves the game and proxies /api here (tools/dev.ts). On Vercel the same API runs as
// a function (server/vercel.ts) and the game is served as static files.
//
//   node --no-warnings server/server.ts        → http://127.0.0.1:5180
import { createServer, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, normalize, relative, resolve } from 'node:path';
import { handleApi, send } from './api.ts';

const PORT = Number(process.env.MARKET_PORT ?? 5180);
const HOST = '127.0.0.1';
const DIST = resolve(import.meta.dirname, '..', 'dist');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
};

async function serveStatic(path: string, res: ServerResponse) {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path === '/' ? '/index.html' : path);
  } catch {
    return send(res, 400, { error: 'Bad path' });
  }
  const file = normalize(join(DIST, decoded));
  // Only files inside dist/ (a sibling such as dist-old/ must not match by prefix).
  const rel = relative(DIST, file);
  if (rel.startsWith('..') || isAbsolute(rel)) return send(res, 404, { error: 'Not found' });
  try {
    if (!(await stat(file)).isFile()) throw new Error();
    res.writeHead(200, { 'Content-Type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(await readFile(file));
  } catch {
    try {
      res.writeHead(200, { 'Content-Type': MIME['.html'] });
      res.end(await readFile(join(DIST, 'index.html')));
    } catch {
      send(res, 404, { error: 'Not built yet: run `npm run build`, or use `npm run dev`.' });
    }
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://${HOST}`);
  if (url.pathname.startsWith('/api/')) return handleApi(req, res);
  return serveStatic(url.pathname, res);
});

server.listen(PORT, HOST, () => console.log(`Coffee market API on http://${HOST}:${PORT}`));
