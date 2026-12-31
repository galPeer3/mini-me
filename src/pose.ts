// Every display rule lives here, as one pure function of the log and the clock.
export const STATES = ['working', 'needs_approval', 'done', 'idle'] as const;
export const CATEGORIES = ['travel', 'email', 'calendar', 'shopping', 'other'] as const;
export const POSES = ['idle', 'working', 'needs_approval', 'sulking', 'happy', 'sleeping'] as const;
export type State = (typeof STATES)[number];
export type Category = (typeof CATEGORIES)[number];
export type Pose = (typeof POSES)[number];
export interface Update { state: State; category: Category; at: number }

export const SULK_AFTER_MS = 10 * 60_000;
export const HAPPY_FOR_MS = 60_000;
const TASKS_FOR_ACCESSORY = 2;

const HE: Record<Category, string> = { travel: 'נסיעות', email: 'מיילים', calendar: 'יומן', shopping: 'קניות', other: '' };

export function israelHour(now: number): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' }).format(now));
}

/** A `done` straight after a `done` of the same category is a repeat, not a second task. */
export function finishedTasks(updates: Update[], category: Category): number {
  return updates.filter((u, i) => {
    const prev = updates[i - 1];
    return u.state === 'done' && u.category === category && !(prev?.state === 'done' && prev.category === category);
  }).length;
}

export function describe(updates: Update[], now: number) {
  const last = updates.at(-1);
  const pose = poseFor(updates, now);
  const about = last && HE[last.category] ? `: ${HE[last.category]}` : '';
  const line: Record<Pose, string> = {
    working: `בעבודה${about}`,
    needs_approval: 'מחכה לאישור שלך',
    sulking: 'עדיין מחכה. נעלבתי!',
    happy: `סיימתי${about}!`,
    idle: 'אין משימה כרגע',
    sleeping: 'לילה טוב, נתראה בבוקר',
  };
  return {
    pose,
    line: line[pose],
    lastUpdateAt: last?.at ?? null,
    pilotHat: finishedTasks(updates, 'travel') >= TASKS_FOR_ACCESSORY,
    mailBag: finishedTasks(updates, 'email') >= TASKS_FOR_ACCESSORY,
    now,
  };
}

/** When the current state began. Counts from the first request: a repeated needs_approval must not restart the clock. */
function since(updates: Update[]): number | null {
  let i = updates.length - 1;
  if (i < 0) return null;
  const last = updates[i];
  while (last.state === 'needs_approval' && i > 0 && updates[i - 1].state === 'needs_approval' && updates[i - 1].category === last.category) i--;
  return updates[i].at;
}

/** Raw state for the phone widget, which works out the pose itself between two loads. */
export function current(updates: Update[], now: number) {
  const last = updates.at(-1), { pose, line, lastUpdateAt, pilotHat, mailBag } = describe(updates, now);
  const day = (at: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(at);
  const today = updates.filter((u) => day(u.at) === day(now));
  const doneToday = Object.fromEntries(CATEGORIES.map((c) => [c, finishedTasks(today, c)]));
  const recent = updates.slice(-12).reverse().map((u) => ({ state: u.state, category: u.category, at: u.at }));
  return { doneToday, recent, state: last?.state ?? 'idle', category: last?.category ?? 'other', since: since(updates), lastUpdateAt, pose, line, pilotHat, mailBag };
}

function poseFor(updates: Update[], now: number): Pose {
  const last = updates.at(-1);
  if (last?.state === 'working') return 'working';
  if (last?.state === 'needs_approval') return now - since(updates)! > SULK_AFTER_MS ? 'sulking' : 'needs_approval';
  if (last?.state === 'done' && now - last.at < HAPPY_FOR_MS) return 'happy';
  const h = israelHour(now);
  return h >= 23 || h < 7 ? 'sleeping' : 'idle';
}
