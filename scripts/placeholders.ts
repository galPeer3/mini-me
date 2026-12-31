// Draws the placeholder art. One shared head, outfit and light, so only the pose changes.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pose } from '../src/pose.ts';

const dir = join(import.meta.dirname, '../character');
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

const defs = `<defs>
<radialGradient id="skin" cx=".38" cy=".3" r=".8"><stop offset="0" stop-color="#ffdcc4"/><stop offset=".6" stop-color="#efb594"/><stop offset="1" stop-color="#c98364"/></radialGradient>
<linearGradient id="beard" x2=".5" y2="1"><stop offset="0" stop-color="#d2692c"/><stop offset="1" stop-color="#8f3a14"/></linearGradient>
<linearGradient id="hair" x2=".6" y2="1"><stop offset="0" stop-color="#a87a55"/><stop offset="1" stop-color="#7c5233"/></linearGradient>
<linearGradient id="hood" x2="1" y2="1"><stop offset="0" stop-color="#aab1b7"/><stop offset="1" stop-color="#6d757d"/></linearGradient>
<linearGradient id="sleeve" gradientUnits="userSpaceOnUse" x1="180" x2="640" y1="420" y2="760"><stop offset="0" stop-color="#b3bac0"/><stop offset="1" stop-color="#737b83"/></linearGradient>
<linearGradient id="tee" x2="0" y2="1"><stop offset="0" stop-color="#f6ecd0"/><stop offset="1" stop-color="#ddcda4"/></linearGradient>
<linearGradient id="jean" x2="1" y2=".4"><stop offset="0" stop-color="#b4d2ea"/><stop offset="1" stop-color="#7ea5c6"/></linearGradient>
<linearGradient id="shoe" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#c4cbd0"/></linearGradient>
<linearGradient id="silver" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#98a3ab"/><stop offset="1" stop-color="#e8edf0"/></linearGradient>
<radialGradient id="floor"><stop offset="0" stop-color="#22303a" stop-opacity=".32"/><stop offset="1" stop-color="#22303a" stop-opacity="0"/></radialGradient>
</defs>`;

const strands = (() => {
  let s = '';
  for (let i = 0; i < 120; i++) {
    const a = Math.PI * (0.04 + 0.92 * rnd()), r = 0.68 + 0.27 * rnd();
    const x = 400 + Math.cos(a) * 128 * r, y = 282 + Math.sin(a) * 146 * r;
    if (Math.abs(x - 400) < 52 && y < 372) continue;
    s += `<path d="M${x.toFixed(0)} ${y.toFixed(0)}q${(Math.cos(a) * 6).toFixed(0)} 9 ${(Math.cos(a) * 3).toFixed(0)} 19" stroke="${rnd() > 0.5 ? '#ee9350' : '#7a2f10'}"/>`;
  }
  return `<g fill="none" stroke-width="2.4" stroke-linecap="round" opacity=".6">${s}</g>`;
})();

const eyesOpen = (dx = 0, dy = 0) => [348, 452].map((x) => `<ellipse cx="${x}" cy="252" rx="23" ry="25" fill="#fff"/>
<circle cx="${x + dx}" cy="${254 + dy}" r="14" fill="#5d7f8c"/><circle cx="${x + dx}" cy="${254 + dy}" r="7" fill="#1c2429"/><circle cx="${x + dx - 5}" cy="${248 + dy}" r="4" fill="#fff"/>`).join('');
const eyesShut = (up: boolean) => [348, 452].map((x) => `<path d="M${x - 23} ${up ? 260 : 252}q23 ${up ? -26 : 20} 46 0" fill="none" stroke="#5a2a16" stroke-width="7" stroke-linecap="round"/>`).join('');
const brows = (l: string, r: string) => `<g fill="none" stroke="#9c4a20" stroke-width="13" stroke-linecap="round"><path d="${l}"/><path d="${r}"/></g>`;
const flat = brows('M322 212q26-14 50-4', 'M428 208q26-10 50 4');
const raised = brows('M320 200q26-18 52-6', 'M428 194q26-12 52 6');
const angry = brows('M322 206l52 22', 'M426 228l52-22');

const face: Record<Pose, string> = {
  idle: eyesOpen() + flat + '<path d="M370 350q30 18 60 0" fill="none" stroke="#6b2413" stroke-width="7" stroke-linecap="round"/>',
  working: eyesOpen(0, 9) + flat + '<path d="M378 354h44" stroke="#6b2413" stroke-width="7" stroke-linecap="round"/>',
  needs_approval: eyesOpen(0, -2) + raised + '<ellipse cx="400" cy="354" rx="15" ry="12" fill="#6b2413"/>',
  sulking: eyesOpen(-10, 3) + angry + '<path d="M368 366q32-24 64 0" fill="none" stroke="#6b2413" stroke-width="8" stroke-linecap="round"/>',
  happy: eyesShut(true) + raised + '<path d="M354 338h92q-8 48-46 48t-46-48z" fill="#6b2413"/><path d="M362 340h76l-4 13h-68z" fill="#fff"/>',
  sleeping: eyesShut(false) + flat + '<ellipse cx="400" cy="356" rx="11" ry="8" fill="#6b2413"/>',
};
const tilt: Record<Pose, number> = { idle: 0, working: 0, needs_approval: 0, sulking: -5, happy: 0, sleeping: 11 };

const head = (p: Pose) => `<g transform="rotate(${tilt[p]} 400 420)">
<ellipse cx="268" cy="275" rx="24" ry="34" fill="url(#skin)"/><ellipse cx="532" cy="275" rx="24" ry="34" fill="url(#skin)"/>
<path d="M272 262C258 96 542 96 528 262z" fill="url(#hair)"/>
<path d="M280 250C286 206 306 178 340 172Q400 158 460 172C494 178 514 206 520 250v50c0 90-60 124-124 124s-124-34-124-124z" fill="url(#skin)"/>
<path d="M272 262c10 18 14 40 34 50 24 10 48 8 66-2 18-8 38-8 56 0 18 10 42 12 66 2 20-10 24-32 34-50 8 110-44 178-128 178s-136-68-128-178z" fill="url(#beard)"/>
${strands}
<path d="M356 334q44-24 88 0q8 50-44 52q-52-2-44-52z" fill="#a34a1d"/>
<path d="M400 258q-22 40-16 50 16 12 32 0 6-10-16-50z" fill="#e3a07f"/><ellipse cx="394" cy="296" rx="8" ry="6" fill="#ffe3d0" opacity=".7"/>
${face[p]}
<circle cx="541" cy="312" r="11" fill="none" stroke="url(#silver)" stroke-width="5"/>
</g>`;

const body = `<ellipse cx="400" cy="940" rx="230" ry="26" fill="url(#floor)"/>
<path d="M306 690h188l8 222H416l-14-150h-4l-14 150H298z" fill="url(#jean)"/>
<path d="M400 700v64M322 720q14 22 40 20M478 720q-14 22-40 20" fill="none" stroke="#6f97b9" stroke-width="4"/>
<path d="M288 938q-4-40 36-40h56q10 20 8 40zM512 938q4-40-36-40h-56q-10 20-8 40z" fill="url(#shoe)"/>
<path d="M284 470q116-64 232 0l6 246q-122 26-244 0z" fill="url(#hood)"/>
<path d="M352 436h96l-10 276h-76z" fill="url(#tee)"/>
<path d="M352 440q-40 8-52 40 26 22 56 14zM448 440q40 8 52 40-26 22-56 14z" fill="#8c949b"/>
<path d="M356 470l8 242M444 470l-8 242" stroke="#e5e9ec" stroke-width="5" stroke-dasharray="5 5"/>
<path d="M366 480v66M434 480v58" stroke="#f4f4f0" stroke-width="6" stroke-linecap="round"/>
<path d="M362 448q38 74 76 0" fill="none" stroke="url(#silver)" stroke-width="7" stroke-dasharray="9 3"/>`;

const arm = (d: string, hx: number, hy: number) => `<path d="${d}" fill="none" stroke="#5f676e" stroke-width="66" stroke-linecap="round" stroke-linejoin="round"/>
<path d="${d}" fill="none" stroke="url(#sleeve)" stroke-width="60" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${hx}" cy="${hy}" r="31" fill="url(#skin)"/>`;
const restL = arm('M298 500Q246 580 262 676', 264, 714), restR = arm('M502 500Q554 580 538 676', 536, 714);

const arms: Record<Pose, string> = {
  idle: restL + restR,
  working: arm('M298 500Q226 620 308 640', 338, 646) + arm('M502 500Q574 620 492 640', 462, 646)
    + '<path d="M296 566h208l12 116H284z" fill="#c9d1d7"/><path d="M284 682h232v14H284z" fill="#8d98a1"/><circle cx="400" cy="624" r="13" fill="#fff" opacity=".8"/>',
  needs_approval: restL + arm('M502 500Q610 500 612 386', 612, 340)
    + '<path d="M596 316v-34M612 312v-42M628 316v-34" stroke="#efb594" stroke-width="14" stroke-linecap="round"/>',
  sulking: arm('M298 500Q234 600 330 612L440 600', 470, 592) + arm('M502 500Q566 600 470 624L356 634', 326, 640),
  happy: arm('M298 500Q196 470 178 360', 176, 318) + arm('M502 500Q604 470 622 360', 624, 318),
  sleeping: restL + restR
    + '<g fill="#3f6f98" font-family="Arial" font-weight="700"><text x="586" y="220" font-size="52">z</text><text x="626" y="164" font-size="70">z</text><text x="678" y="96" font-size="92">Z</text></g>',
};

const svg = (vb: string, inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${defs}${inner}</svg>\n`;
for (const p of Object.keys(arms) as Pose[]) {
  writeFileSync(join(dir, `${p}.svg`), svg('0 0 800 1000', `<rect width="800" height="1000" fill="#dfe6e8"/>${body}${head(p)}${arms[p]}`));
}
writeFileSync(join(dir, 'pilot_hat.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 170"><defs><linearGradient id="n" x2=".4" y2="1"><stop offset="0" stop-color="#3f587c"/><stop offset="1" stop-color="#14233b"/></linearGradient></defs>
<path d="M20 62Q30 4 160 4t140 58q-14 34-40 44H60Q34 96 20 62z" fill="url(#n)"/><path d="M56 96h208v30H56z" fill="#0f1a2c"/><path d="M56 112h208" stroke="#e8bd4e" stroke-width="7"/><path d="M52 124q108-22 216 0-24 42-108 42T52 124z" fill="#0b1320"/>
<path d="M160 40l9 18 20 3-14 14 3 20-18-9-18 9 3-20-14-14 20-3z" fill="#e8bd4e"/><path d="M130 66q-34-6-48-20 6 32 48 34zM190 66q34-6 48-20-6 32-48 34z" fill="#e8bd4e"/></svg>\n`);
writeFileSync(join(dir, 'mail_bag.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 330"><defs><linearGradient id="l" x2=".5" y2="1"><stop offset="0" stop-color="#b9793f"/><stop offset="1" stop-color="#744319"/></linearGradient></defs>
<path d="M10 6Q70 90 96 184" fill="none" stroke="#744319" stroke-width="14"/><path d="M112 140l62-18 14 60-64 16z" fill="#fff"/><path d="M112 140l40 18 22-36" fill="none" stroke="#9aa7b0" stroke-width="4"/>
<rect x="76" y="172" width="172" height="136" rx="16" fill="url(#l)"/><path d="M76 188q0-16 16-16h140q16 0 16 16v36q-86 44-172 0z" fill="#8f5626"/><rect x="152" y="230" width="22" height="30" rx="4" fill="#e8bd4e"/></svg>\n`);
