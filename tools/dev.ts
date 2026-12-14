// Development: the market API (server/server.ts) and Vite (game, proxies /api) side by side.
//   npm run dev   →  http://127.0.0.1:5173
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const procs = [
  spawn(process.execPath, ['--no-warnings', '--watch-path=server', '--watch-path=shared', 'server/server.ts'], { cwd: root, stdio: 'inherit' }),
  spawn(resolve(root, 'node_modules/.bin/vite'), [], { cwd: root, stdio: 'inherit' }),
];
const stop = () => { for (const p of procs) p.kill(); process.exit(); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', (code) => { if (code) stop(); });
