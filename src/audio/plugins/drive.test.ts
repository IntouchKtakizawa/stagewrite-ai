import { expect, it } from 'vitest';
import { PluginDrive, type PluginEvent } from './drive';

function plugin() {
  let queue: PluginEvent[] = [], now = 0;
  const drive = new PluginDrive({ scheduleEvents: (...e) => { queue.push(...e); }, clearEvents: () => { queue = []; } }, () => now);
  return { drive, queue: () => queue, at: (t: number) => { now = t; queue = queue.filter((e) => e.time >= t); } };
}

it('turns a ramp into steps that end exactly where it does', () => {
  const { drive, queue } = plugin(), p = drive.param('a', 0, 10, 0);
  p.setValueAtTime(2, 1); p.linearRampToValueAtTime(4, 1.1); drive.flush();
  const e = queue();
  expect(e[0]).toMatchObject({ time: 1, data: { id: 'a', value: 2 } }); expect(e.at(-1)!.time).toBeCloseTo(1.1); expect(e.at(-1)!.data.value).toBe(4);
  expect(e.length).toBeGreaterThan(9); expect(e.find((x) => Math.abs(x.time - 1.05) < 0.006)!.data.value).toBeCloseTo(3, 0);
});
it('needs one event for a level line', () => { const { drive, queue } = plugin(), p = drive.param('a', 0, 1, 0.5); p.setValueAtTime(0.5, 0); p.linearRampToValueAtTime(0.5, 60); drive.flush(); expect(queue()).toHaveLength(2); });
it('forgets one parameter and keeps what the others had to come', () => {
  const { drive, queue, at } = plugin(), a = drive.param('a', 0, 1, 0), b = drive.param('b', 0, 1, 0);
  for (const t of [1, 2, 3]) { a.setValueAtTime(t / 10, t); b.setValueAtTime(t / 10, t); }
  drive.flush(); at(1.5);
  a.cancelScheduledValues(0); a.setValueAtTime(0.9, 1.6); drive.flush();
  expect(queue().map((e) => [e.data.id, e.time])).toEqual([['a', 1.6], ['b', 2], ['b', 3]]);
});
