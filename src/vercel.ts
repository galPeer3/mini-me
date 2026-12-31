// Entry point on Vercel. `npm run build:vercel` bundles it into one file.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { waitUntil } from '@vercel/functions';
import pg from 'pg';
import { createApp } from './app.ts';
import { Db } from './db.ts';
import { Live, openRouter } from './live.ts';

const root = process.cwd();
let app: Promise<ReturnType<typeof createApp>> | undefined;

async function start() {
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  const host = process.env.PUBLIC_URL ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL && `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  if (!url || !host) throw new Error('DATABASE_URL or the public address is missing');
  const db = await new Db(new pg.Pool({ connectionString: url, max: 3 })).init();
  const key = process.env.OPENROUTER_API_KEY;
  const live = key ? new Live({
    db, now: Date.now, maxPerDay: Number(process.env.MAX_IMAGES_PER_DAY ?? 20), background: waitUntil,
    generate: openRouter(key, join(root, 'character/idle.webp'), process.env.LIVE_MODEL),
    prompts: JSON.parse(readFileSync(join(root, 'scripts/prompts.json'), 'utf8')),
  }) : undefined;
  return createApp({ db, publicUrl: host, live, root, proxies: 1, setupCode: process.env.SETUP_CODE });
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    app ??= start();
    (await app)(req, res);
  } catch (e) {
    app = undefined; // try again on the next request
    console.error(e);
    res.statusCode = 503;
    res.end('Mini-Me is not set up yet.');
  }
}
