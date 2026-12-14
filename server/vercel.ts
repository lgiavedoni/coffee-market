// Vercel function: every /api/* request lands here (see tools/build-vercel.ts, which bundles this file
// into .vercel/output/functions/api.func and routes /api/(.*) to it). Credentials and the password come
// from the project's environment variables.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleApi, send } from './api.ts';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (!process.env.MARKET_PASSWORD) return send(res, 503, { error: 'MARKET_PASSWORD is not set for this deployment' });
  // The route rewrites /api/<path> to /api?__path=<path>: put the original path back.
  const url = new URL(req.url ?? '/', 'http://market.local');
  const path = url.searchParams.get('__path');
  if (path !== null) {
    url.searchParams.delete('__path');
    const qs = url.searchParams.toString();
    req.url = `/api/${path}${qs ? `?${qs}` : ''}`;
  }
  return handleApi(req, res);
}
