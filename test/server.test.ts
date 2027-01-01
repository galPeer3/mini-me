import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { boot, connect, formPost, session, PASSWORD, SETUP_CODE } from './helpers.ts';

let s: Awaited<ReturnType<typeof boot>>;
let a: Awaited<ReturnType<typeof connect>>, b: typeof a;
before(async () => { s = await boot(); a = await connect(s.url, 'a'); b = await connect(s.url, 'b'); });
after(async () => { await a.client.close(); await b.client.close(); s.close(); });

const logOf = async (who: string) => s.db.updates((await s.db.userId(who))!);

test('two tools, with closed fields', async () => {
  const { tools } = await a.client.listTools();
  assert.deepEqual(tools.map((t) => t.name), ['update_status', 'get_status']);
  assert.equal(tools[1].annotations?.readOnlyHint, true);
  const schema = tools[0].inputSchema as any;
  assert.deepEqual(Object.keys(schema.properties), ['state', 'category', 'activity']);
  assert.equal(schema.properties.activity.maxLength, 80);
  assert.deepEqual(schema.required, ['state', 'category']);
  assert.equal(schema.additionalProperties, false);
});
test('an update is logged with the server time and shows on the page', async () => {
  s.clock.now += 5000;
  assert.ok(!(await a.update({ state: 'working', category: 'travel' })).isError);
  assert.deepEqual({ ...(await logOf('a')).at(-1) }, { state: 'working', category: 'travel', at: s.clock.now });
  const status = await (await session(s.url, 'a')).status();
  assert.equal(status.pose, 'working');
  assert.equal(status.lastUpdateAt, s.clock.now);
});
test('get_status shows only the caller\'s own status and logs nothing', async () => {
  const read = async (who: typeof a) => JSON.parse(((await who.client.callTool({ name: 'get_status', arguments: {} })) as any).content[0].text);
  const n = (await logOf('a')).length, mine = await read(a);
  assert.deepEqual([mine.state, mine.category, mine.pose, mine.since], ['working', 'travel', 'working', s.clock.now]);
  assert.equal(mine.recent[0].at, s.clock.now);
  assert.ok(mine.recent.length <= 12);
  assert.deepEqual(Object.keys(mine.doneToday), ['travel', 'email', 'calendar', 'shopping', 'other']);
  assert.deepEqual([(await read(b)).state, (await read(b)).since], ['idle', null]);
  assert.equal((await logOf('a')).length, n);
});
test('anything else is rejected and not logged', async () => {
  const n = (await logOf('a')).length;
  for (const bad of [
    { state: 'working', category: 'travel', note: 'flight to Rome' }, { state: 'working', category: 'travel', at: 1 },
    { state: 'busy', category: 'travel' }, { state: 'working', category: 'Rome' }, { state: 'working' }, {}, { state: 'working', category: 'other', activity: 'x'.repeat(81) },
  ]) {
    const r = await a.update(bad).catch(() => ({ isError: true }));
    assert.equal(r.isError, true, JSON.stringify(bad));
  }
  assert.equal((await logOf('a')).length, n);
});
test('a live image: fixed pose first, then the image, private to its owner, reused, and gone after the task', async () => {
  const web = await session(s.url, 'a'), other = await session(s.url, 'b');
  const r: any = await a.update({ state: 'working', category: 'travel', activity: 'comparing "flights"' });
  assert.ok(!r.isError);
  assert.deepEqual([(await web.status()).pose, (await web.status()).image], ['working', null]);
  assert.match(s.images.prompts[0], /Activity: "comparing flights "|Activity: "comparing flights"/);
  s.images.waiting[0].ok(Buffer.from('img'));
  await new Promise((r) => setTimeout(r, 20));
  const { image } = await web.status();
  const get = (cookie: string) => fetch(`${s.url}/live/${image}`, { headers: { cookie } });
  assert.equal(await (await get(web.cookie)).text(), 'img');
  assert.equal((await get(other.cookie)).status, 404);
  await a.update({ state: 'working', category: 'travel', activity: 'Comparing flights' });
  assert.equal((await web.status()).image, image);
  assert.equal(s.images.prompts.length, 1, 'the same activity is not paid for twice');
  await a.update({ state: 'done', category: 'travel' });
  assert.equal((await web.status()).image, null);
});
test('personal details, a failure and the daily limit cost a picture, never an update', async () => {
  const n = (await logOf('a')).length;
  for (const activity of ['writing to dana@example.com', 'calling 050-123-4567']) {
    const r: any = await a.update({ state: 'working', category: 'email', activity });
    assert.ok(!r.isError); assert.match(r.content[0].text, /No picture/);
  }
  assert.equal(s.images.prompts.length, 1);
  await a.update({ state: 'working', category: 'email', activity: 'sorting the inbox' });
  s.images.waiting[1].fail(new Error('test failure'));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await (await session(s.url, 'a')).status()).image, null);
  await a.update({ state: 'working', category: 'email', activity: 'sorting the inbox' }); // a failed one may be tried again
  assert.equal(s.images.prompts.length, 3);
  const r: any = await a.update({ state: 'working', category: 'email', activity: 'one too many' });
  assert.match(r.content[0].text, /daily image limit/);
  assert.equal(s.images.prompts.length, 3);
  assert.equal((await logOf('a')).length, n + 5);
});
test('users see only their own status', async () => {
  await a.update({ state: 'working', category: 'other' });
  await b.update({ state: 'needs_approval', category: 'email' });
  assert.equal((await (await session(s.url, 'a')).status()).pose, 'working');
  assert.equal((await (await session(s.url, 'b')).status()).pose, 'needs_approval');
});
test('nothing is readable or writable without a login', async () => {
  for (const p of ['/api/status', '/character/idle', '/character/layout.json', '/clip/idle']) assert.equal((await fetch(s.url + p)).status, 401, p);
  const mcp = await fetch(`${s.url}/mcp`, { method: 'POST', body: '{}' });
  assert.equal(mcp.status, 401);
  assert.match(mcp.headers.get('www-authenticate')!, /resource_metadata="[^"]+\/\.well-known\/oauth-protected-resource\/mcp"/);
  assert.equal((await formPost(`${s.url}/login`, { username: 'a', password: 'wrong' })).status, 401);
  // A web session is not an agent token, and the reverse.
  const { cookie } = await session(s.url, 'a');
  assert.equal((await fetch(`${s.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${cookie.slice(4)}` } })).status, 401);
  assert.equal((await fetch(`${s.url}/api/status`, { headers: { cookie: `sid=${a.tokens().access_token}` } })).status, 401);
});
test('metadata names the exact connector URL', async () => {
  const m: any = await (await fetch(`${s.url}/.well-known/oauth-protected-resource/mcp`)).json();
  assert.equal(m.resource, `${s.url}/mcp`);
});
test('the OAuth login only goes back to Claude or this machine', async () => {
  const reg = (uri: string) => fetch(`${s.url}/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ redirect_uris: [uri], token_endpoint_auth_method: 'none' }),
  });
  assert.equal((await reg('https://claude.ai/api/mcp/auth_callback')).status, 201);
  assert.equal((await reg('https://evil.example/callback')).status, 400);
  assert.equal((await reg('https://claude.ai.evil.example/api/mcp/auth_callback')).status, 400);
});
test('refresh tokens work once and rotate; expired access tokens stop', async () => {
  const refresh = (t: string) => formPost(`${s.url}/token`, { grant_type: 'refresh_token', refresh_token: t, client_id: b.info().client_id });
  const old = b.tokens().refresh_token;
  const next: any = await (await refresh(old)).json();
  assert.ok(next.access_token && next.refresh_token !== old);
  const again = await refresh(old);
  assert.equal(again.status, 400);
  assert.equal(((await again.json()) as any).error, 'invalid_grant');
  s.clock.now += 3_600_001;
  const late = await fetch(`${s.url}/mcp`, { method: 'POST', headers: { authorization: `Bearer ${next.access_token}` } });
  assert.equal(late.status, 401);
});
test('the page has no route that approves anything', async () => {
  const { cookie } = await session(s.url, 'a');
  for (const p of ['/api/status', '/api/approve', '/']) {
    assert.equal((await fetch(s.url + p, { method: 'POST', headers: { cookie } })).status, 404, p);
  }
});
test('setup is closed once a user exists', async () => {
  assert.equal((await fetch(`${s.url}/setup`)).status, 404);
  assert.equal((await formPost(`${s.url}/setup`, { code: SETUP_CODE, username: 'x', password: 'local-test-pass-x' })).status, 403);
  assert.equal(await s.db.userId('x'), null);
});
test('a login code works once, even when two requests race for it', async () => {
  const code = await s.db.issue('code', 60_000, s.clock.now, { userId: 1, clientId: 'c' });
  assert.deepEqual((await Promise.all([s.db.revoke(code), s.db.revoke(code)])).sort(), [false, true]);
});
test('20 wrong passwords block that user for 15 minutes', async () => {
  for (let i = 0; i < 20; i++) await s.db.addFailure(['user:b'], s.clock.now, 0);
  const login = () => formPost(`${s.url}/login`, { username: 'b', password: PASSWORD.b });
  assert.equal((await login()).status, 429);
  s.clock.now += 15 * 60_000 + 1;
  assert.equal((await login()).status, 303);
});
