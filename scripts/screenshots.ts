// Drives the real server through the real connector login, with a controlled clock, and photographs the page.
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { boot, connect, PASSWORD } from '../test/helpers.ts';

const out = process.argv[2] ?? 'shots';
mkdirSync(out, { recursive: true });
const s = await boot();
const agent = await connect(s.url, 'a');
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1.5, locale: 'he-IL' })).newPage();
const problems: string[] = [];
page.on('pageerror', (e) => problems.push(String(e)));
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));

await page.goto(s.url);
await page.screenshot({ path: `${out}/0-login.png` });
await page.fill('#u', 'a'); await page.fill('#p', PASSWORD.a); await page.click('button');
await page.waitForURL(`${s.url}/`);

const at = (iso: string) => { s.clock.now = Date.parse(iso); };
async function shot(name: string, pose: string) {
  await page.evaluate('refresh()');
  const ready = `document.body.dataset.pose === '${pose}' && [...document.querySelectorAll('.stage img:not([hidden])')].every(i => i.complete && i.naturalWidth)`;
  for (let i = 0; !(await page.evaluate(ready)); i++) { if (i > 40) throw new Error(`${name}: page never showed ${pose}`); await page.waitForTimeout(50); }
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(name.padEnd(20), await page.textContent('#line'), '|', await page.textContent('#when'));
}
const task = async (category: string) => { await agent.update({ state: 'working', category }); await agent.update({ state: 'done', category }); };

await shot('1-idle', 'idle');
await agent.update({ state: 'working', category: 'calendar' });
s.clock.now += 2 * 60_000; await shot('2-working', 'working');
await agent.update({ state: 'needs_approval', category: 'shopping' });
s.clock.now += 3 * 60_000; await shot('3-needs_approval', 'needs_approval');
s.clock.now += 8 * 60_000; await shot('4-sulking', 'sulking');
await agent.update({ state: 'working', category: 'shopping' });
await agent.update({ state: 'done', category: 'shopping' }); await shot('5-happy', 'happy');
s.clock.now += 60_000; await shot('6-idle-after-done', 'idle');
at('2026-06-11T00:30:00+03:00');
await agent.client.close();
const night = await connect(s.url, 'a'); agent.update = night.update; // the first login expired hours ago
await shot('7-sleeping', 'sleeping');
at('2026-06-11T10:00:00+03:00');
const day = await connect(s.url, 'a'); agent.update = day.update;
await task('travel'); await task('travel'); await shot('8-pilot-hat', 'happy');
await task('email'); await task('email'); await agent.update({ state: 'working', category: 'email' }); await shot('9-hat-and-bag', 'working');
for (const [st, pose] of [['needs_approval', 'needs_approval'], ['idle', 'idle']]) { await agent.update({ state: st, category: 'email' }); await shot(`x-acc-${pose}`, pose); }
await agent.update({ state: 'needs_approval', category: 'email' }); s.clock.now += 11 * 60_000; await shot('x-acc-sulking', 'sulking');
await agent.update({ state: 'idle', category: 'email' }).catch(() => {}); at('2026-06-12T01:00:00+03:00');
const n2 = await connect(s.url, 'a'); await n2.update({ state: 'idle', category: 'email' }); await shot('x-acc-sleeping', 'sleeping');
for (const w of [320, 1280]) { await page.setViewportSize({ width: w, height: w === 320 ? 568 : 800 }); await page.screenshot({ path: `${out}/x-width-${w}.png` });
  if (await page.evaluate('document.documentElement.scrollWidth > innerWidth')) problems.push(`overflow at ${w}`); }
if (process.env.LIVE_SAMPLE) { // a real generated image, handed over by the stand-in image service
  await page.setViewportSize({ width: 390, height: 844 });
  await n2.update({ state: 'working', category: 'travel', activity: 'comparing flights' });
  s.images.waiting[0].ok(readFileSync(process.env.LIVE_SAMPLE));
  await page.waitForTimeout(100); await shot('10-live', 'live');
}
await browser.close(); await night.client.close(); await day.client.close(); await n2.client.close(); s.close();
console.log(problems.length ? problems : 'no page errors');
