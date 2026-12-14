// The market's JSON API, shared by the local server (server/server.ts) and the Vercel function
// (server/vercel.ts). Credentials stay on the server; the browser only ever sees the trimmed shapes in
// shared/types.ts.
//
// Access: when MARKET_PASSWORD is set (always on Vercel), every route except /api/login and /api/health
// needs the session cookie that /api/login sets after the right password. Without it (local development)
// the API is open, as the server only listens on 127.0.0.1.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  ShopError,
  addCode,
  addLine,
  catalog,
  checkout,
  createCart,
  getCart,
  marketOf,
  rememberImages,
  removeCode,
  setAddress,
  setLineQuantity,
  setShipping,
  shippingOptions,
} from './shop.ts';

type Handler = (m: RegExpMatchArray, body: any, url: URL) => Promise<unknown>;
const routes: [string, RegExp, Handler][] = [
  ['GET', /^\/api\/catalog$/, async (_m, _b, url) => {
    const c = await catalog(marketOf(url.searchParams.get('country')).country, url.searchParams.has('fresh'));
    rememberImages(c);
    return c;
  }],
  ['POST', /^\/api\/carts$/, (_m, b) => createCart(marketOf(b?.country).country)],
  ['GET', /^\/api\/carts\/([\w-]+)$/, (m) => getCart(m[1])],
  ['POST', /^\/api\/carts\/([\w-]+)\/lines$/, (m, b) => addLine(m[1], b?.sku, b?.quantity ?? 1)],
  ['PATCH', /^\/api\/carts\/([\w-]+)\/lines\/([\w-]+)$/, (m, b) => setLineQuantity(m[1], m[2], b?.quantity)],
  ['POST', /^\/api\/carts\/([\w-]+)\/codes$/, (m, b) => addCode(m[1], b?.code)],
  ['DELETE', /^\/api\/carts\/([\w-]+)\/codes\/([\w-]+)$/, (m) => removeCode(m[1], m[2])],
  ['GET', /^\/api\/carts\/([\w-]+)\/shipping-methods$/, (m) => shippingOptions(m[1])],
  ['PUT', /^\/api\/carts\/([\w-]+)\/shipping-method$/, (m, b) => setShipping(m[1], b?.id)],
  ['PUT', /^\/api\/carts\/([\w-]+)\/address$/, (m, b) => setAddress(m[1], b?.address)],
  ['POST', /^\/api\/carts\/([\w-]+)\/checkout$/, (m, b) => checkout(m[1], b)],
];

export function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 32_000) throw new ShopError(413, 'Request too large');
    chunks.push(c as Buffer);
  }
  if (!chunks.length) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ShopError(400, 'Invalid JSON');
  }
}

// ---- session ------------------------------------------------------------------------------------------

const COOKIE = 'market_session';
const SESSION_DAYS = 7;
const password = () => process.env.MARKET_PASSWORD || '';
const secret = () => process.env.MARKET_SECRET || process.env.MARKET_PASSWORD || '';

function sign(expires: number) {
  return createHmac('sha256', secret()).update(`coffee-market:${expires}`).digest('base64url');
}

function sameText(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function hasSession(req: IncomingMessage) {
  const raw = req.headers.cookie?.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE}=`));
  if (!raw) return false;
  const [exp, sig] = raw.slice(COOKIE.length + 1).split('.');
  const expires = Number(exp);
  return Number.isFinite(expires) && expires > Date.now() && !!sig && sameText(sig, sign(expires));
}

// Slow down password guessing: a short pause on every wrong attempt, per running instance.
let wrongAttempts = 0;

/** Browser requests must come from the page itself (same host) or a local development origin. */
function allowedOrigin(req: IncomingMessage) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const o = new URL(origin);
    if (/^(127\.0\.0\.1|localhost)$/.test(o.hostname)) return true;
    const host = (req.headers['x-forwarded-host'] as string | undefined) ?? req.headers.host;
    return !!host && o.host === host.split(',')[0].trim();
  } catch {
    return false;
  }
}

/** Handle one /api request. */
export async function handleApi(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://market.local');
  if (!allowedOrigin(req)) return send(res, 403, { error: 'Forbidden' });
  const t0 = Date.now();
  try {
    if (url.pathname === '/api/health') return send(res, 200, { ok: true, locked: !!password() });

    if (url.pathname === '/api/login' && req.method === 'POST') {
      if (!password()) return send(res, 200, { ok: true });
      const body = (await readBody(req)) as { password?: unknown } | undefined;
      const given = typeof body?.password === 'string' ? body.password : '';
      if (!sameText(given, password())) {
        wrongAttempts++;
        await new Promise((r) => setTimeout(r, Math.min(4000, 400 * wrongAttempts)));
        return send(res, 401, { error: 'Wrong password', code: 'Locked' });
      }
      wrongAttempts = 0;
      const expires = Date.now() + SESSION_DAYS * 86_400_000;
      const secure = (req.headers['x-forwarded-proto'] ?? '').toString().includes('https') ? '; Secure' : '';
      return send(res, 200, { ok: true }, {
        'Set-Cookie': `${COOKIE}=${expires}.${sign(expires)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}${secure}`,
      });
    }

    if (password() && !hasSession(req)) return send(res, 401, { error: 'Enter the password to open the market', code: 'Locked' });

    const route = routes.find(([method, re]) => method === req.method && re.test(url.pathname));
    if (!route) return send(res, 404, { error: 'Not found' });
    const body = req.method === 'GET' ? undefined : await readBody(req);
    if (body !== undefined && req.headers['content-type']?.split(';')[0] !== 'application/json') throw new ShopError(415, 'Send JSON');
    const result = await route[2](url.pathname.match(route[1])!, body, url);
    send(res, 200, result);
    console.log(`${req.method} ${url.pathname} 200 ${Date.now() - t0}ms`);
  } catch (e) {
    const status = e instanceof ShopError ? e.status : 502;
    const message = e instanceof ShopError ? e.message : 'commercetools could not be reached';
    console.log(`${req.method} ${url.pathname} ${status} ${Date.now() - t0}ms ${e instanceof Error ? e.message : e}`);
    send(res, status, { error: message, code: e instanceof ShopError ? e.code : undefined });
  }
}
