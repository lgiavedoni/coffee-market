// commercetools HTTP client for the market server (client-credentials token, zero dependencies).
// Settings come from the environment: CTP_PROJECT_KEY, CTP_CLIENT_ID, CTP_CLIENT_SECRET, CTP_AUTH_URL,
// CTP_API_URL and optionally CTP_SCOPES. Locally they can sit in .env (this folder, or its parent when
// the market lives inside the promo-prediction repo); on Vercel they are project environment variables.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function loadEnv() {
  for (const file of [resolve(import.meta.dirname ?? '.', '..', '.env'), resolve(import.meta.dirname ?? '.', '..', '..', '.env')]) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*"?([^"\n]*)"?\s*$/);
      if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
    }
  }
}
loadEnv();

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name}: set it in .env (local) or in the Vercel project's environment variables`);
  return v;
}

export class CtHttpError extends Error {
  status: number;
  body: unknown;
  constructor(status: number, body: unknown, what: string) {
    super(`commercetools ${status} on ${what}: ${typeof body === 'string' ? body : JSON.stringify(body)}`);
    this.status = status;
    this.body = body;
  }
}

let cfg: { projectKey: string; authUrl: string; apiUrl: string; clientId: string; clientSecret: string; scopes?: string } | undefined;
const config = () =>
  (cfg ??= {
    projectKey: env('CTP_PROJECT_KEY'),
    authUrl: env('CTP_AUTH_URL').replace(/\/$/, ''),
    apiUrl: env('CTP_API_URL').replace(/\/$/, ''),
    clientId: env('CTP_CLIENT_ID'),
    clientSecret: env('CTP_CLIENT_SECRET'),
    scopes: process.env.CTP_SCOPES || undefined,
  });

let cachedToken: { value: string; expiresAt: number } | undefined;

async function token(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.value;
  const c = config();
  const form = new URLSearchParams({ grant_type: 'client_credentials' });
  if (c.scopes) form.set('scope', c.scopes);
  const res = await fetch(`${c.authUrl}/oauth/token`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${c.clientId}:${c.clientSecret}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
  });
  if (!res.ok) throw new Error(`commercetools auth failed: ${res.status}`);
  const body = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
  return cachedToken.value;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const c = config();
  const res = await fetch(`${c.apiUrl}/${c.projectKey}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const parsed = text ? JSON.parse(text) : undefined;
  if (!res.ok) throw new CtHttpError(res.status, parsed, `${method} ${path}`);
  return parsed as T;
}

/** Every result of a query endpoint, paged by id (offset is capped by commercetools). */
async function all<T extends { id: string } = any>(resource: string, params: Record<string, string> = {}): Promise<T[]> {
  const out: T[] = [];
  let last: string | undefined;
  for (;;) {
    const qs = new URLSearchParams({ ...params, limit: '500', sort: 'id asc', withTotal: 'false' });
    if (last) qs.append('where', `id > "${last}"`);
    const page = await request<{ results: T[] }>('GET', `/${resource}?${qs}`);
    out.push(...page.results);
    if (page.results.length < 500) return out;
    last = page.results[page.results.length - 1].id;
  }
}

export const ct = {
  get: <T = any>(path: string) => request<T>('GET', path),
  post: <T = any>(path: string, body: unknown) => request<T>('POST', path, body),
  del: <T = any>(path: string) => request<T>('DELETE', path),
  all,
  projectKey: () => config().projectKey,
};
