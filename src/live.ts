// Draws a one-off "working" pose from the agent's short description. Status reporting never waits for it.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Db } from './db.ts';

export type Generate = (prompt: string) => Promise<Buffer>;
export const MAX_ACTIVITY = 80;
const DAY_MS = 24 * 3600_000;

/** A safety net, not a guarantee: the tool description asks the agent to leave personal details out. */
export function looksPersonal(text: string): boolean {
  return /@|https?:|www\.|\d{4,}|\d[\d\s-]{6,}\d/i.test(text);
}

export class Live {
  constructor(private o: { db: Db; now: () => number; generate: Generate; maxPerDay: number; prompts: Record<string, any>; background?: (work: Promise<unknown>) => void }) {}

  /** Returns why no image is being made, or null when one is on its way or already there. */
  async request(userId: number, updateId: number, activity: string, worn: { hat: boolean; bag: boolean }): Promise<string | null> {
    const { db, now, prompts } = this.o;
    const text = activity.replace(/["\s]+/g, ' ').trim();
    if (looksPersonal(text)) return 'the description seems to hold personal details; describe the activity in general words';
    const key = createHash('sha256').update(JSON.stringify([text.toLowerCase(), worn.hat, worn.bag])).digest('hex');
    const known = await db.findImage(userId, key, now());
    if (known) { await db.setImage(updateId, known); return null; }
    if (await db.imageCallsSince(now() - DAY_MS) >= this.o.maxPerDay) return 'the daily image limit is reached';
    const id = randomUUID();
    await db.startImage(id, userId, key, now());
    await db.setImage(updateId, id);
    const prompt = [prompts.reference_pose, `Activity: "${text}"`, prompts.live, worn.hat && prompts.live_hat, worn.bag && prompts.live_bag, prompts.style, prompts.framing].filter(Boolean).join('\n\n');
    const work = this.o.generate(prompt).then((img) => db.finishImage(id, img))
      .catch(async (e) => { console.error(`Live image failed: ${e.message}`); await db.finishImage(id, null).catch(() => {}); });
    this.o.background?.(work); // a hosted server would otherwise stop as soon as it has answered
    return null;
  }
}

export function openRouter(apiKey: string, basePose: string, model = 'openai/gpt-image-2.6-flare'): Generate {
  const url = `data:image/webp;base64,${readFileSync(basePose).toString('base64')}`;
  return async (prompt) => {
    const res = await fetch('https://openrouter.ai/api/v1/images', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt, quality: 'medium', aspect_ratio: '4:5', output_format: 'webp', response_format: 'b64_json', input_references: [{ type: 'image_url', image_url: { url } }] }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok) throw new Error(`OpenRouter answered ${res.status}${res.status === 402 ? ' (out of credits)' : ''}`);
    return Buffer.from(((await res.json()) as any).data[0].b64_json, 'base64');
  };
}
