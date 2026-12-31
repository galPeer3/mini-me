// Makes vercel/: a ready-to-serve Vercel build (Build Output API v3) with one bundled function, the page and the art.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

const root = join(import.meta.dirname, '..'), out = join(root, 'vercel'), fn = join(out, 'functions/index.func');
rmSync(out, { recursive: true, force: true });
mkdirSync(join(fn, 'scripts'), { recursive: true });
await build({
  entryPoints: [join(root, 'src/vercel.ts')], outfile: join(fn, 'index.mjs'), bundle: true, minify: true, platform: 'node', format: 'esm', target: 'node22',
  external: ['pg-native', '@electric-sql/pglite'], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
cpSync(join(root, 'public'), join(fn, 'public'), { recursive: true });
cpSync(join(root, 'character'), join(fn, 'character'), { recursive: true, filter: (f) => !f.endsWith('.svg') });
cpSync(join(root, 'scripts/prompts.json'), join(fn, 'scripts/prompts.json'));
const json = (path: string, data: unknown) => writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
json(join(fn, '.vc-config.json'), { runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, maxDuration: 60, regions: ['fra1'] });
json(join(fn, 'package.json'), { type: 'module' });
json(join(out, 'config.json'), { version: 3, routes: [{ src: '/(.*)', dest: '/index' }] }); // every request goes to the server
