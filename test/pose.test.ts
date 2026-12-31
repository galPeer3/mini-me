import test from 'node:test';
import assert from 'node:assert/strict';
import { describe, finishedTasks, type Category, type State, type Update } from '../src/pose.ts';

const noon = Date.parse('2026-06-10T12:00:00+03:00');
const M = 60_000;
const u = (state: State, at = noon, category: Category = 'other'): Update => ({ state, category, at });
const pose = (list: Update[], now: number) => describe(list, now).pose;

test('direct states', () => {
  assert.equal(pose([], noon), 'idle');
  assert.equal(pose([u('working')], noon), 'working');
  assert.equal(pose([u('idle')], noon), 'idle');
});
test('needs_approval turns to sulking only after more than 10 minutes', () => {
  assert.equal(pose([u('needs_approval')], noon + 10 * M), 'needs_approval');
  assert.equal(pose([u('needs_approval')], noon + 10 * M + 1), 'sulking');
});
test('repeating needs_approval does not restart the clock, but going back to work does', () => {
  assert.equal(pose([u('needs_approval'), u('needs_approval', noon + 9 * M)], noon + 11 * M), 'sulking');
  assert.equal(pose([u('needs_approval'), u('working', noon + 8 * M), u('needs_approval', noon + 9 * M)], noon + 11 * M), 'needs_approval');
});
test('done is happy for one minute, then idle', () => {
  assert.equal(pose([u('done')], noon + M - 1), 'happy');
  assert.equal(pose([u('done')], noon + M), 'idle');
});
test('idle sleeps 23:00-07:00 in Israel, in summer and winter time; other states do not', () => {
  for (const off of ['2026-06-10T%+03:00', '2026-12-10T%+02:00']) {
    const at = (t: string) => Date.parse(off.replace('%', t));
    assert.equal(pose([], at('22:59:59')), 'idle');
    assert.equal(pose([], at('23:00:00')), 'sleeping');
    assert.equal(pose([], at('06:59:59')), 'sleeping');
    assert.equal(pose([], at('07:00:00')), 'idle');
    assert.equal(pose([u('working', at('02:00:00'))], at('02:00:00')), 'working');
    assert.equal(pose([u('done', at('02:00:00'))], at('02:00:30')), 'happy');
    assert.equal(pose([u('done', at('02:00:00'))], at('02:01:00')), 'sleeping');
  }
});
test('accessories appear at 2 finished tasks of their own category', () => {
  const t = [u('working', noon, 'travel'), u('done', noon, 'travel')];
  assert.equal(describe(t, noon).pilotHat, false);
  assert.equal(describe([...t, ...t], noon).pilotHat, true);
  assert.equal(describe([...t, ...t], noon).mailBag, false);
  const e = [u('working', noon, 'email'), u('done', noon, 'email')];
  assert.equal(describe([...e, ...e], noon).mailBag, true);
  assert.equal(finishedTasks([...t, u('done', noon, 'travel')], 'travel'), 1, 'a repeated done is one task');
});
