import express, { type NextFunction, type Request, type Response } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import * as z from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import type { Db } from './db.ts';
import { current, CATEGORIES, POSES, STATES, describe } from './pose.ts';
import { Provider, type CheckLogin } from './oauth.ts';
import { loginPage, setupPage } from './html.ts';
import { MAX_ACTIVITY, type Live } from './live.ts';

const SESSION_MS = 30 * 24 * 3600_000;

export const TOOL_DESCRIPTION = `Report what you are doing right now to the user's Mini-Me status character. Call this for EVERY task, however small, at each of these moments:
1. A task starts: call with state "working" BEFORE any other step of the task.
2. You need the user's approval or an answer: call with "needs_approval" BEFORE you ask. When they reply and you continue, call with "working" again.
3. The task finishes, fails or is cancelled: call BEFORE your final reply, with "done" if it finished and "idle" if it was dropped.
With several tasks in a row, report the start and finish of each one separately. Report at the moment it happens; never batch or backfill.
category is the kind of task: travel, email, calendar, shopping, or other.
activity (optional, send it with "working"): what you are doing, in 2 to 8 general English words, such as "comparing flights" or "sorting the inbox". A picture is drawn from it by an outside image service, so NEVER include names of people or companies, addresses, dates, amounts, message contents or any other personal detail.
Send no other fields. This only updates a picture: it never approves or performs anything.`;

const LOGIN_WINDOW_MS = 15 * 60_000, LOGIN_TRIES = 20;

export function createApp(opts: {
  db: Db; publicUrl: string; root: string; now?: () => number; live?: Live;
  proxies?: number; // how many trusted proxies stand in front; by default only one on this computer
  setupCode?: string; // lets the owner create the first user from a phone
}) {
  const { db, now = Date.now, root } = opts;
  const characterDir = join(root, 'character');
  const base = new URL(opts.publicUrl);
  const mcpUrl = new URL('/mcp', base);
  const provider = new Provider(db, now, mcpUrl.href);
  const secure = base.protocol === 'https:' ? '; Secure' : '';

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', opts.proxies ?? 'loopback'); // a tunnel runs on this machine and sets X-Forwarded-For
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; media-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex',
    });
    next();
  });
  const form = express.urlencoded({ extended: false, limit: '10kb' });
  const checkLogin: CheckLogin = async (req, res, username, password) => {
    const keys = [`ip:${req.ip}`, `user:${username}`], since = now() - LOGIN_WINDOW_MS;
    if (await db.tooManyFailures(keys, since, LOGIN_TRIES)) {
      res.status(429).type('html').send(loginPage({ fatal: 'יותר מדי ניסיונות. אפשר לנסות שוב בעוד 15 דקות.' }));
      return undefined;
    }
    const userId = await db.checkPassword(username, password);
    if (userId === null) await db.addFailure(keys, now(), since);
    return userId;
  };

  // --- Agent side: OAuth + one MCP tool
  app.use(mcpAuthRouter({ provider, issuerUrl: base, resourceServerUrl: mcpUrl, resourceName: 'Mini-Me' }));
  app.post('/oauth/login', form, (req, res) => provider.login(req, res, checkLogin));

  const bearer = requireBearerAuth({ verifier: provider, resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpUrl) });
  app.post('/mcp', bearer, express.json({ limit: '50kb' }), async (req, res) => {
    const userId = (req as any).auth.extra.userId as number;
    const server = new McpServer({ name: 'mini-me', version: '0.1.0' }, {
      instructions: 'Call update_status when any task starts (working), when you need the user\'s approval (needs_approval), and when the task finishes (done).',
    });
    server.registerTool('update_status', {
      title: 'Update Mini-Me status',
      description: TOOL_DESCRIPTION,
      inputSchema: z.strictObject({ state: z.enum(STATES), category: z.enum(CATEGORIES), activity: z.string().max(MAX_ACTIVITY).optional() }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    }, async ({ state, category, activity }) => {
      const at = now();
      const id = await db.addUpdate(userId, state, category, at); // logged first: a picture problem never costs an update
      console.log(`mini-me update id=${id} user=${userId} ${state}/${category} at=${new Date(at).toISOString()}`); // same row as the database, so reports can be checked
      let note = '';
      if (opts.live && state === 'working' && activity?.trim()) {
        const s = describe(await db.updates(userId), at);
        const problem = await opts.live.request(userId, id, activity, { hat: s.pilotHat, bag: s.mailBag });
        if (problem) note = ` No picture: ${problem}. The status itself is logged; do not send it again.`;
      }
      return { content: [{ type: 'text', text: `Logged ${state}/${category} at ${new Date(at).toISOString()}.${note}` }] };
    });
    server.registerTool('get_status', {
      title: 'Read Mini-Me status',
      description: 'Read the status that Mini-Me shows now. For the phone widget. Not needed before or after update_status.',
      inputSchema: z.strictObject({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, async () => ({ content: [{ type: 'text', text: JSON.stringify(current(await db.updates(userId), now())) }] }));
    // Stateless, plain JSON replies: works through tunnels that do not support event streams.
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  app.all('/mcp', bearer, (_req, res) => { res.status(405).set('Allow', 'POST').end(); });

  // --- Person side: the page
  const cookie = (req: Request) => /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '';
  const signedIn = async (req: Request, res: Response, next: NextFunction) => {
    const row = await db.peek('session', cookie(req), now());
    if (row) { res.locals.userId = row.userId; next(); }
    else if (req.path === '/') res.redirect('/login');
    else res.status(401).end();
  };
  // First user only: needs the one-time code, and closes for good once a user exists.
  const setupOpen = async (code: unknown) => {
    const want = Buffer.from(opts.setupCode ?? ''), got = Buffer.from(String(code ?? ''));
    return want.length >= 16 && want.length === got.length && timingSafeEqual(want, got) && !(await db.hasUsers());
  };
  app.get('/setup', async (_req, res) => {
    if (!opts.setupCode || await db.hasUsers()) { res.status(404).end(); return; }
    res.type('html').send(setupPage());
  });
  app.post('/setup', form, async (req, res) => {
    const { code, username = '', password = '' } = req.body ?? {};
    const name = String(username).trim();
    if (!(await setupOpen(code))) { res.status(403).type('html').send(setupPage('הקוד שגוי, או שכבר נוצר משתמש')); return; }
    if (!name || String(password).length < 12) { res.status(400).type('html').send(setupPage('צריך שם משתמש וסיסמה של 12 תווים לפחות')); return; }
    await db.addUser(name, String(password));
    res.redirect(303, '/login');
  });
  app.get('/login', (_req, res) => { res.type('html').send(loginPage({})); });
  app.post('/login', form, async (req, res) => {
    const userId = await checkLogin(req, res, String(req.body?.username ?? ''), String(req.body?.password ?? ''));
    if (userId === undefined) return;
    if (userId === null) { res.status(401).type('html').send(loginPage({ error: 'שם המשתמש או הסיסמה שגויים' })); return; }
    const sid = await db.issue('session', SESSION_MS, now(), { userId });
    res.set('Set-Cookie', `sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}${secure}`).redirect(303, '/');
  });
  app.post('/logout', async (req, res) => {
    await db.revoke(cookie(req));
    res.set('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0').redirect(303, '/login');
  });
  const hasClip = (pose: string) => existsSync(join(characterDir, `${pose}.mp4`));
  app.get('/api/status', signedIn, async (_req, res) => {
    const s = describe(await db.updates(res.locals.userId), now());
    const image = s.pose === 'working' ? await db.latestImage(res.locals.userId) : null;
    res.set('Cache-Control', 'no-store').json({ ...s, image, clip: !image && hasClip(s.pose) });
  });
  // Swappable art: <name>.png, .webp or .jpg wins over the .svg placeholder. Behind login, since it looks like a real person.
  app.get('/character/layout.json', signedIn, (_req, res) => { res.sendFile('layout.json', { root: characterDir }); });
  // Optional looping clip per pose: <pose>.mp4. Without one, the page moves the still image.
  app.get('/clip/:pose', signedIn, (req, res) => {
    const pose = String(req.params.pose);
    if (!(POSES as readonly string[]).includes(pose) || !hasClip(pose)) { res.status(404).end(); return; }
    res.set('Cache-Control', 'private, max-age=3600').sendFile(`${pose}.mp4`, { root: characterDir });
  });
  app.get('/character/:name', signedIn, (req, res) => {
    const name = String(req.params.name);
    const known = [...POSES, 'pilot_hat', 'mail_bag'] as string[];
    const ext = known.includes(name) && ['png', 'webp', 'jpg', 'svg'].find((e) => existsSync(join(characterDir, `${name}.${e}`)));
    if (!ext) { res.status(404).end(); return; }
    res.set('Cache-Control', 'private, no-cache').sendFile(`${name}.${ext}`, { root: characterDir });
  });
  app.get('/live/:id', signedIn, async (req, res) => {
    const image = await db.image(res.locals.userId, String(req.params.id));
    if (!image) { res.status(404).end(); return; }
    res.set('Cache-Control', 'private, max-age=86400').type('webp').send(image);
  });
  app.get('/', signedIn, (_req, res) => { res.sendFile('app.html', { root: join(root, 'public') }); });
  app.use(express.static(join(root, 'public'), { index: false }));
  return app;
}
