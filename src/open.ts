import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Db } from './db.ts';

/** Hosted Postgres if DATABASE_URL is set, otherwise a database folder on this computer. */
export async function openDb(folder: string): Promise<Db> {
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (url) {
    const { default: pg } = await import('pg');
    return new Db(new pg.Pool({ connectionString: url, max: 3 })).init();
  }
  mkdirSync(dirname(folder), { recursive: true });
  const { PGlite } = await import('@electric-sql/pglite');
  return new Db(new PGlite(folder)).init();
}
