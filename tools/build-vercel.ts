// Build for Vercel with the Build Output API: the game as static files and the API as one Node function.
//   npm run build:vercel   →   .vercel/output/{config.json, static/, functions/api.func/}
// Vercel runs this as the project's build command (vercel.json) and deploys .vercel/output as is.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'vite';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, '.vercel/output');
const fn = resolve(out, 'functions/api.func');

rmSync(out, { recursive: true, force: true });

// 1. The game (index.html + assets + public/) into dist/.
await build({ root, logLevel: 'warn' });

// 2. The API: server/vercel.ts and everything it imports, bundled into one ES module.
await build({
  root,
  configFile: false,
  logLevel: 'warn',
  publicDir: false,
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: resolve(root, 'server/vercel.ts'),
    outDir: fn,
    emptyOutDir: true,
    target: 'node22',
    minify: false,
    rollupOptions: { output: { format: 'es', entryFileNames: 'index.mjs' } },
  },
});
writeFileSync(resolve(fn, '.vc-config.json'), JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 30 }, null, 2));
writeFileSync(resolve(fn, 'package.json'), JSON.stringify({ type: 'module' }));

// 3. Static files and routes: /api/* to the function (the original path rides along as __path), the rest
//    from the files, falling back to index.html.
mkdirSync(out, { recursive: true });
cpSync(resolve(root, 'dist'), resolve(out, 'static'), { recursive: true });
writeFileSync(
  resolve(out, 'config.json'),
  JSON.stringify(
    {
      version: 3,
      routes: [
        { src: '^/api/(.*)$', dest: '/api?__path=$1' },
        { handle: 'filesystem' },
        { src: '^/(.*)$', dest: '/index.html' },
      ],
    },
    null,
    2
  )
);
console.log(`Vercel output ready in ${out}`);
