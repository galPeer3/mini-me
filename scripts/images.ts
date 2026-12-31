// Makes the real art through OpenRouter. The photo is read from where it is and never copied into the project.
//   npm run images -- --print                       only show the prompts
//   npm run images -- /path/to/photo.jpg            everything
//   npm run images -- /path/to/photo.jpg happy      only the named ones
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, relative, resolve } from 'node:path';

const root = join(import.meta.dirname, '..');
const prompts = JSON.parse(readFileSync(join(import.meta.dirname, 'prompts.json'), 'utf8'));
const poses = Object.keys(prompts.poses), extras = Object.keys(prompts.accessories);
const posePrompt = (p: string) =>
  [p === 'idle' ? prompts.reference_idle : prompts.reference_pose, prompts.style, prompts.character, `Pose: ${prompts.poses[p]}`, prompts.framing].join('\n\n');

const [photo, ...only] = process.argv.slice(2);
if (photo === '--print') {
  const part = (name: string, attach: string, text: string) => `## ${name}\n\nSave as \`character/${name}.webp\`. ${attach}\n\n\`\`\`text\n${text}\n\`\`\`\n`;
  console.log(['# Image prompts\n\nMake `idle` first. Every other pose copies its face, clothes and light from it.\n',
    ...poses.map((p) => part(p, p === 'idle' ? 'Attach: the photo.' : 'Attach only the finished `idle.webp`, not the photo.', posePrompt(p))),
    ...extras.map((a) => part(a, 'Attach nothing. Transparent background.', prompts.accessories[a]))].join('\n'));
  process.exit(0);
}
if (!photo) throw new Error('Give the path of the photo.');
if (!relative(root, resolve(photo)).startsWith('..')) throw new Error('Keep the photo outside the project folder.');
const wanted = only.length ? only : [...poses, ...extras];
for (const w of wanted) if (![...poses, ...extras].includes(w)) throw new Error(`Unknown image: ${w}`);

const model = process.env.IMAGE_MODEL ?? 'openai/gpt-image-2.6-sunburst';
const extraModel = process.env.ACCESSORY_MODEL ?? model; // must support a transparent background
const out = (name: string) => join(root, 'character', `${name}.webp`);
const ref = (path: string) => {
  const ext = extname(path).toLowerCase().slice(1);
  const type = ext === 'png' || ext === 'webp' ? ext : 'jpeg';
  return { type: 'image_url', image_url: { url: `data:image/${type};base64,${readFileSync(path).toString('base64')}` } };
};

async function make(name: string, body: object) {
  const res = await fetch('https://openrouter.ai/api/v1/images', {
    method: 'POST',
    // Where a proxy adds the key by itself, the variable is not set and the placeholder is replaced on the way.
    headers: { Authorization: `Bearer ${process.env.OPENROUTER_API_KEY ?? 'added-by-proxy'}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ quality: 'high', output_format: 'webp', response_format: 'b64_json', ...body }),
  });
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status} ${(await res.text()).slice(0, 400)}`);
  const json: any = await res.json();
  writeFileSync(out(name), Buffer.from(json.data[0].b64_json, 'base64'));
  console.log(`${name}: saved, cost $${json.usage?.cost ?? '?'}`);
}

// idle comes first: every other pose copies its face, clothes and light from it.
for (const p of poses.filter((p) => wanted.includes(p))) {
  if (p !== 'idle' && !existsSync(out('idle'))) throw new Error('Make idle first.');
  await make(p, { model, prompt: posePrompt(p), aspect_ratio: '4:5', input_references: p === 'idle' ? [ref(photo)] : [ref(out('idle'))] });
}
for (const a of extras.filter((a) => wanted.includes(a))) {
  await make(a, { model: extraModel, prompt: prompts.accessories[a], background: 'transparent' });
}
