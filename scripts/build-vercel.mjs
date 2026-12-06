/**
 * Vercel build (Build Output API): after `npm run build` (dist/), assembles .vercel/output with the static site and
 * a single Node function holding the whole API (server/src/vercel.ts bundled by esbuild, plus the Workbench Sync .jar).
 */
import { build } from 'esbuild';
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const out = '.vercel/output';
const fn = `${out}/functions/api.func`;
await rm(out, { recursive: true, force: true });
await mkdir(fn, { recursive: true });
await cp('dist', `${out}/static`, { recursive: true });

await build({
  entryPoints: ['server/src/vercel.ts'],
  outfile: `${fn}/index.mjs`,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  minify: false,
  sourcemap: false,
  logLevel: 'warning',
  // some dependencies still call require() inside the ESM bundle
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});

const jar = existsSync('server/data/workbench-sync.jar') && !process.env.VERCEL ? 'server/data/workbench-sync.jar' : 'server/assets/workbench-sync.jar';
await cp(jar, `${fn}/workbench-sync.jar`);
await writeFile(`${fn}/.vc-config.json`, JSON.stringify({ runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', maxDuration: 60 }, null, 2));

await writeFile(
  `${out}/config.json`,
  JSON.stringify(
    {
      version: 3,
      routes: [
        // hashed files from Vite never change
        { src: '^/assets/(.*)$', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
        // the whole API is one function; the original path goes along in __path
        { src: '^/api/(.*)$', dest: '/api?__path=$1' },
        { handle: 'filesystem' },
        // the rest is the single-page site
        { src: '^/(.*)$', dest: '/index.html' },
      ],
      crons: [{ path: '/api/cron/daily', schedule: '0 9 * * *' }],
    },
    null,
    2,
  ),
);
console.log(`[vercel] ${out} ready (static site + api function, jar from ${jar})`);
