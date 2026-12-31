import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Category, State, Update } from './pose.ts';

type TokenKind = 'pending' | 'code' | 'access' | 'refresh' | 'session';
export interface TokenRow { userId: number | null; clientId: string | null; expiresAt: number; data: any }
/** Both `pg` (hosted) and PGlite (on this computer, no account) fit this. */
export interface Sql { query(sql: string, params?: any[]): Promise<{ rows: any[] }> }

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

// Times are milliseconds in DOUBLE PRECISION, so every driver returns plain numbers.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id SERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS clients (id TEXT PRIMARY KEY, json TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS tokens (hash TEXT PRIMARY KEY, kind TEXT NOT NULL, user_id INTEGER, client_id TEXT, expires_at DOUBLE PRECISION NOT NULL, data TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS updates (
    id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    state TEXT NOT NULL CHECK (state IN ('working','needs_approval','done','idle')),
    category TEXT NOT NULL CHECK (category IN ('travel','email','calendar','shopping','other')),
    at DOUBLE PRECISION NOT NULL, image TEXT)`,
  `CREATE INDEX IF NOT EXISTS updates_user ON updates (user_id, id)`,
  `CREATE TABLE IF NOT EXISTS images (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, key TEXT NOT NULL, status TEXT NOT NULL, at DOUBLE PRECISION NOT NULL, data BYTEA, UNIQUE (user_id, key))`,
  `CREATE TABLE IF NOT EXISTS image_calls (at DOUBLE PRECISION NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS failed_logins (key TEXT NOT NULL, at DOUBLE PRECISION NOT NULL)`,
];
const PENDING_IMAGE_MS = 3 * 60_000;

export class Db {
  constructor(private sql: Sql) {}
  async init(): Promise<this> { for (const s of SCHEMA) await this.sql.query(s); return this; }
  private async rows(sql: string, ...params: any[]): Promise<any[]> { return (await this.sql.query(sql, params)).rows; }
  private async row(sql: string, ...params: any[]): Promise<any> { return (await this.rows(sql, ...params))[0]; }

  // Users
  async addUser(username: string, password: string) {
    const salt = randomBytes(16).toString('hex');
    await this.rows('INSERT INTO users (username, salt, hash) VALUES ($1,$2,$3)', username, salt, scryptSync(password, salt, 64).toString('hex'));
  }
  async checkPassword(username: string, password: string): Promise<number | null> {
    const u = await this.row('SELECT * FROM users WHERE username = $1', username);
    // Hash even for an unknown user, so the response time does not reveal who exists.
    const got = scryptSync(password, u?.salt ?? 'none', 64);
    return u && timingSafeEqual(got, Buffer.from(u.hash, 'hex')) ? u.id : null;
  }
  async userId(username: string): Promise<number | null> { return (await this.row('SELECT id FROM users WHERE username = $1', username))?.id ?? null; }
  async hasUsers(): Promise<boolean> { return !!(await this.row('SELECT 1 AS x FROM users LIMIT 1')); }

  // Failed logins, in the database because a hosted server runs as several copies. Addresses and names are hashed.
  async tooManyFailures(keys: string[], since: number, max: number): Promise<boolean> {
    return !!(await this.row('SELECT key FROM failed_logins WHERE key = ANY($1) AND at >= $2 GROUP BY key HAVING count(*) >= $3 LIMIT 1', keys.map(sha), since, max));
  }
  async addFailure(keys: string[], at: number, forgetBefore: number) {
    await this.rows('DELETE FROM failed_logins WHERE at < $1', forgetBefore);
    for (const k of keys) await this.rows('INSERT INTO failed_logins VALUES ($1,$2)', sha(k), at);
  }

  // Status log
  async addUpdate(userId: number, state: State, category: Category, at: number): Promise<number> {
    return (await this.row('INSERT INTO updates (user_id, state, category, at) VALUES ($1,$2,$3,$4) RETURNING id', userId, state, category, at)).id;
  }
  async updates(userId: number): Promise<Update[]> { return this.rows('SELECT state, category, at FROM updates WHERE user_id = $1 ORDER BY id', userId); }

  // Live images. The key is a hash: the description itself is never stored.
  async setImage(updateId: number, image: string) { await this.rows('UPDATE updates SET image = $1 WHERE id = $2', image, updateId); }
  /** The finished live image of the user's latest update, if it has one. */
  async latestImage(userId: number): Promise<string | null> {
    return (await this.row(`SELECT i.id FROM (SELECT * FROM updates WHERE user_id = $1 ORDER BY id DESC LIMIT 1) u
      JOIN images i ON i.id = u.image AND i.status = 'ready'`, userId))?.id ?? null;
  }
  /** An image that is ready or still being made. One stuck for minutes counts as failed. */
  async findImage(userId: number, key: string, now: number): Promise<string | null> {
    return (await this.row("SELECT id FROM images WHERE user_id = $1 AND key = $2 AND (status = 'ready' OR (status = 'pending' AND at > $3))", userId, key, now - PENDING_IMAGE_MS))?.id ?? null;
  }
  async startImage(id: string, userId: number, key: string, at: number) {
    await this.rows(`INSERT INTO images (id, user_id, key, status, at) VALUES ($1,$2,$3,'pending',$4)
      ON CONFLICT (user_id, key) DO UPDATE SET id = excluded.id, status = 'pending', at = excluded.at, data = NULL`, id, userId, key, at);
    await this.rows('INSERT INTO image_calls VALUES ($1)', at);
  }
  async finishImage(id: string, data: Buffer | null) {
    await this.rows('UPDATE images SET status = $2, data = $3 WHERE id = $1', id, data ? 'ready' : 'failed', data);
  }
  async imageCallsSince(at: number): Promise<number> { return (await this.row('SELECT count(*)::int AS n FROM image_calls WHERE at >= $1', at)).n; }
  async image(userId: number, id: string): Promise<Buffer | null> {
    const r = await this.row("SELECT data FROM images WHERE id = $1 AND user_id = $2 AND status = 'ready'", id, userId);
    return r ? Buffer.from(r.data) : null;
  }

  // OAuth clients
  async getClient(id: string) { const r = await this.row('SELECT json FROM clients WHERE id = $1', id); return r && JSON.parse(r.json); }
  async saveClient(id: string, json: unknown) { await this.rows('INSERT INTO clients VALUES ($1,$2)', id, JSON.stringify(json)); }

  // Tokens: only their SHA-256 is stored
  async issue(kind: TokenKind, ttlMs: number, now: number, t: { userId?: number; clientId?: string; data?: unknown } = {}): Promise<string> {
    await this.rows('DELETE FROM tokens WHERE expires_at < $1', now);
    const token = randomBytes(32).toString('base64url');
    await this.rows('INSERT INTO tokens VALUES ($1,$2,$3,$4,$5,$6)', sha(token), kind, t.userId ?? null, t.clientId ?? null, now + ttlMs, JSON.stringify(t.data ?? {}));
    return token;
  }
  async peek(kind: TokenKind, token: string, now: number): Promise<TokenRow | null> {
    const r = await this.row('SELECT * FROM tokens WHERE hash = $1 AND kind = $2 AND expires_at >= $3', sha(token), kind, now);
    return r ? { userId: r.user_id, clientId: r.client_id, expiresAt: r.expires_at, data: JSON.parse(r.data) } : null;
  }
  /** Deletes the token. True only for the one caller that really removed it. */
  async revoke(token: string): Promise<boolean> { return !!(await this.row('DELETE FROM tokens WHERE hash = $1 RETURNING hash', sha(token))); }
}
