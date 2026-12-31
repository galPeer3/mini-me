import type { AddressInfo } from 'node:net';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { createApp } from '../src/app.ts';
import { PGlite } from '@electric-sql/pglite';
import { Db } from '../src/db.ts';
import { Live } from '../src/live.ts';

export const PASSWORD = { a: 'local-test-pass-a', b: 'local-test-pass-b' }; // throwaway, in-memory database only
export const SETUP_CODE = 'local-test-setup-code';
export type Who = keyof typeof PASSWORD;
export const REDIRECT = 'http://localhost:9999/callback';

/** The real app on a random local port, with an in-memory database and a clock the test controls. */
export async function boot() {
  const clock = { now: Date.parse('2026-06-10T12:00:00+03:00') };
  const db = await new Db(new PGlite()).init();
  for (const who of ['a', 'b'] as Who[]) await db.addUser(who, PASSWORD[who]);
  // Stands in for the image service: records prompts and answers when told to. No network, no cost.
  const images = { prompts: [] as string[], waiting: [] as { ok: (b: Buffer) => void; fail: (e: Error) => void }[] };
  const live = new Live({
    db, now: () => clock.now, maxPerDay: 3, prompts: JSON.parse(readFileSync(join(import.meta.dirname, '../scripts/prompts.json'), 'utf8')),
    generate: (prompt) => { images.prompts.push(prompt); return new Promise((ok, fail) => images.waiting.push({ ok, fail })); },
  });
  const http = createServer();
  await new Promise<void>((r) => http.listen(0, '127.0.0.1', r));
  const url = `http://localhost:${(http.address() as AddressInfo).port}`;
  http.on('request', createApp({ db, publicUrl: url, now: () => clock.now, live, root: join(import.meta.dirname, '..'), setupCode: SETUP_CODE }));
  return { url, db, clock, images, close: () => {  http.closeAllConnections(); http.close(); } };
}

export const formPost = (url: string, body: Record<string, string>) =>
  fetch(url, { method: 'POST', body: new URLSearchParams(body), redirect: 'manual' });

/** Connects the way a connector does: discovery, registration, login page, code, token. */
export async function connect(url: string, who: Who) {
  let info: any, tokens: any, verifier = '', authUrl: URL | undefined;
  const authProvider = {
    redirectUrl: REDIRECT,
    clientMetadata: { client_name: 'test', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none' },
    clientInformation: () => info, saveClientInformation: (i: any) => { info = i; },
    tokens: () => tokens, saveTokens: (t: any) => { tokens = t; },
    redirectToAuthorization: (u: URL) => { authUrl = u; },
    saveCodeVerifier: (v: string) => { verifier = v; }, codeVerifier: () => verifier,
  };
  const mcp = new URL('/mcp', url);
  const first = new StreamableHTTPClientTransport(mcp, { authProvider });
  await new Client({ name: 't', version: '1' }).connect(first).catch((e) => { if (!(e instanceof UnauthorizedError)) throw e; });
  const page = await (await fetch(authUrl!)).text();
  const pending = /name="pending" value="([^"]+)"/.exec(page)![1];
  const back = await formPost(`${url}/oauth/login`, { pending, username: who, password: PASSWORD[who] });
  await first.finishAuth(new URL(back.headers.get('location')!).searchParams.get('code')!);
  const client = new Client({ name: 't', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(mcp, { authProvider }));
  return { client, tokens: () => tokens, info: () => info, update: (args: any) => client.callTool({ name: 'update_status', arguments: args }) };
}

export async function session(url: string, who: Who) {
  const res = await formPost(`${url}/login`, { username: who, password: PASSWORD[who] });
  const cookie = res.headers.get('set-cookie')!.split(';')[0];
  return { cookie, status: async () => (await fetch(`${url}/api/status`, { headers: { cookie } })).json() as any };
}
