// Render every store product to public/store-products/<id>.png with the studio page (needs `npm run dev`).
//   node --no-warnings tools/render-products.ts
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DEMO_PRODUCTS } from '../src/store-products.ts';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, 'public/store-products');
mkdirSync(out, { recursive: true });
const steps = resolve(root, 'node_modules/.cache/studio-steps.json');
mkdirSync(resolve(root, 'node_modules/.cache'), { recursive: true });
for (const p of DEMO_PRODUCTS) {
  writeFileSync(steps, JSON.stringify([{ wait: 600 }, { shot: p.id }]));
  execFileSync(process.execPath, ['--no-warnings', resolve(root, 'tools/shots.ts'), '--url', `http://127.0.0.1:5173/studio.html?id=${p.id}`, '--steps', steps, '--out', out, '--w', '960', '--h', '600'], { stdio: 'inherit' });
}
console.log(`${DEMO_PRODUCTS.length} images in ${out}`);
