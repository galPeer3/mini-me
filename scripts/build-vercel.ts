// Makes vercel/: one bundled function plus the page and the art. That folder is what gets deployed.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'esbuild';

const root = join(import.meta.dirname, '..'), out = join(root, 'vercel');
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'scripts'), { recursive: true });
await build({
  entryPoints: [join(root, 'src/vercel.ts')], outfile: join(out, 'api/index.mjs'), bundle: true, minify: true, platform: 'node', format: 'esm', target: 'node22',
  external: ['pg-native', '@electric-sql/pglite'], banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
cpSync(join(root, 'public'), join(out, 'public'), { recursive: true });
cpSync(join(root, 'character'), join(out, 'character'), { recursive: true, filter: (f) => !f.endsWith('.svg') });
cpSync(join(root, 'scripts/prompts.json'), join(out, 'scripts/prompts.json'));
writeFileSync(join(out, 'package.json'), JSON.stringify({ name: 'mini-me', private: true, type: 'module', engines: { node: '22.x' } }, null, 2));
writeFileSync(join(out, 'vercel.json'), JSON.stringify({
  functions: { 'api/index.mjs': { maxDuration: 60, includeFiles: '{character,public,scripts}/**' } },
  rewrites: [{ source: '/(.*)', destination: '/api/index.mjs' }],
}, null, 2));
