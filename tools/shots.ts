// Play-test from the command line: headless Chrome (raw DevTools protocol, no npm packages) opens the
// market, runs a list of steps through the page's debug hooks (window.__market) and saves screenshots.
//
//   node --no-warnings tools/shots.ts --steps steps.json --out ./shots [--url http://127.0.0.1:5173/?autostart]
//
// A step is one of: {"wait": ms} · {"shot": "name"} · {"eval": "js expression"} · {"teleport": [x, z, yaw]}
//   · {"view": [yaw, pitch, dist]} · {"cam": [px, py, pz, tx, ty, tz]} · {"hold": ["KeyW", ms]} · {"press": "KeyE"}
//   · {"hud": false} · {"size": [w, h]}
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const arg = (name: string, def?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const URL_ = arg('url', 'http://127.0.0.1:5173/?autostart')!;
const OUT = resolve(arg('out', 'shots')!);
const STEPS = JSON.parse(readFileSync(resolve(arg('steps')!), 'utf8')) as Record<string, unknown>[];
const W = Number(arg('w', '1600'));
const H = Number(arg('h', '900'));
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9400 + Math.floor(Math.random() * 400);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

mkdirSync(OUT, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'market-shots-'));
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--hide-scrollbars',
  `--window-size=${W},${H}`, '--force-device-scale-factor=1', '--no-first-run', '--no-default-browser-check',
  '--enable-gpu', '--use-angle=metal', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', 'about:blank',
], { stdio: 'ignore' });

let ws: WebSocket;
let nextId = 1;
const pending = new Map<number, { res: (v: any) => void; rej: (e: Error) => void }>();
const send = (method: string, params: object = {}) =>
  new Promise<any>((res, rej) => {
    const id = nextId++;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
async function evaluate(expression: string) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? JSON.stringify(r.exceptionDetails));
  return r.result.value;
}

async function main() {
  let targets: any[] = [];
  for (let i = 0; i < 100; i++) {
    try {
      targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      if (targets.length) break;
    } catch {}
    await sleep(100);
  }
  ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  ws.addEventListener('message', (m) => {
    const msg = JSON.parse(String(m.data));
    if (msg.id && pending.has(msg.id)) {
      const p = pending.get(msg.id)!;
      pending.delete(msg.id);
      msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result);
    } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
      console.error(`[console.${msg.params.type}]`, msg.params.args.map((a: any) => a.value ?? a.description).join(' ').slice(0, 400));
    } else if (msg.method === 'Runtime.exceptionThrown') {
      console.error('[exception]', msg.params.exceptionDetails.exception?.description?.slice(0, 600));
    }
  });
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.enable');
  await send('Page.navigate', { url: URL_ });
  const t0 = Date.now();
  for (;;) {
    const ready = await evaluate('!!window.__market?.ready').catch(() => false);
    if (ready) break;
    if (Date.now() - t0 > 90_000) throw new Error('market did not become ready');
    await sleep(250);
  }
  console.error(`ready after ${((Date.now() - t0) / 1000).toFixed(1)} s; GPU: ${await evaluate(`(() => { const g = document.createElement('canvas').getContext('webgl2'); const e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; })()`)}`);
  for (const s of STEPS) {
    const [k, v] = Object.entries(s)[0] as [string, any];
    if (k === 'wait') await sleep(v);
    else if (k === 'eval') console.log(JSON.stringify(await evaluate(v)));
    else if (k === 'teleport') await evaluate(`__market.teleport(${v.join(',')})`);
    else if (k === 'view') await evaluate(`__market.view(${v.join(',')})`);
    else if (k === 'cam') await evaluate(`__market.freeCam(${v.join(',')})`);
    else if (k === 'hold') await evaluate(`__market.hold(${JSON.stringify(v[0])}, ${v[1]})`);
    else if (k === 'press') await evaluate(`__market.press(${JSON.stringify(v)})`);
    else if (k === 'hud') await evaluate(`__market.shot(${!v})`);
    else if (k === 'size') await send('Emulation.setDeviceMetricsOverride', { width: v[0], height: v[1], deviceScaleFactor: 1, mobile: false });
    else if (k === 'shot') {
      const r = await send('Page.captureScreenshot', { format: 'png' });
      const f = join(OUT, `${v}.png`);
      writeFileSync(f, Buffer.from(r.data, 'base64'));
      console.error(`${f}  ${JSON.stringify(await evaluate('__market.state()'))}`);
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    try {
      ws?.close();
    } catch {}
    chrome.kill();
    setTimeout(() => rmSync(profile, { recursive: true, force: true }), 500);
  });
