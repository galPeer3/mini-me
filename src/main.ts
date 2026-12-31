import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createApp } from './app.ts';
import { openDb } from './open.ts';
import { Live, openRouter } from './live.ts';

const root = join(import.meta.dirname, '..');
const port = Number(process.env.PORT ?? 8787);
const publicUrl = process.env.PUBLIC_URL ?? `http://localhost:${port}`;
const db = await openDb(process.env.DB ?? join(root, 'data/db'));

const key = process.env.OPENROUTER_API_KEY, base = join(root, 'character/idle.webp');
const maxPerDay = Number(process.env.MAX_IMAGES_PER_DAY ?? 20);
const live = key && existsSync(base) ? new Live({
  db, now: Date.now, maxPerDay, generate: openRouter(key, base, process.env.LIVE_MODEL),
  prompts: JSON.parse(readFileSync(join(root, 'scripts/prompts.json'), 'utf8')),
}) : undefined;

createApp({ db, publicUrl, live, root }).listen(port, '127.0.0.1', () => {
  console.log(`\nMini-Me is running\n  Page:          ${publicUrl}\n  Connector URL: ${new URL('/mcp', publicUrl)}\n  Live images:   ${live ? `on, up to ${maxPerDay} in 24 hours` : 'off (no OPENROUTER_API_KEY), fixed poses only'}\n`);
});
