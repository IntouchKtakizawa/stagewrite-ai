import { describe, expect, it } from 'vitest';
import { DropoutWatch, type Stats } from './watch';

/** Plays for some seconds, one reading a second. `gap` says how much sound was lost before each. */
function play(w: DropoutWatch, seconds: number, gap: (s: number) => number, counts: boolean, from = 0) {
  let lost = 0, events = 5;
  for (let s = 0; s <= seconds; s++) {
    const g = gap(s);
    if (g) { lost += g; events += 3; }
    const stats: Stats | null = counts ? { underrunEvents: events, underrunDuration: 1 + lost } : null;
    w.read({ time: 100 + s - lost, wall: from + s, stats });
  }
  return w.now;
}

describe('noticing dropouts', () => {
  for (const counts of [true, false]) describe(counts ? 'where the browser counts them' : 'by the two clocks', () => {
    it('says nothing while all is well, nor about a stumble at the start', () => {
      expect(play(new DropoutWatch(), 60, (s) => (s === 1 ? 0.4 : 0), counts)).toMatchObject({ lost: 0, trouble: false });
    });
    it('counts one, and takes several for trouble', () => {
      const w = new DropoutWatch(), one = play(w, 10, (s) => (s === 5 ? 0.3 : 0), counts);
      expect(one.lost).toBeCloseTo(0.3, 1); expect(one.trouble).toBe(false); expect(one.count).toBe(counts ? 3 : null);
      const more = play(new DropoutWatch(), 12, (s) => (s > 4 && s < 10 ? 0.2 : 0), counts);
      expect(more.trouble).toBe(true); expect(more.lost).toBeGreaterThan(0.75);
    });
    it('is content again after half a minute without any', () => {
      const w = new DropoutWatch();
      expect(play(w, 12, (s) => (s > 4 && s < 10 ? 0.2 : 0), counts).trouble).toBe(true);
      expect(play(w, 60, () => 0, counts, 13).trouble).toBe(false);
    });
    it('starts from nothing after clear', () => {
      const w = new DropoutWatch();
      play(w, 12, (s) => (s > 4 ? 0.2 : 0), counts); w.clear();
      expect(w.now).toMatchObject({ lost: 0, trouble: false });
    });
  });
  it('does not take a sleeping page, odd clock steps or clocks of different speed for gaps', () => {
    const asleep = new DropoutWatch();
    for (const [time, wall] of [[0, 0], [1, 1], [2, 2], [3, 3], [3.5, 40], [4.5, 41], [5.5, 42]]) asleep.read({ time, wall, stats: null });
    expect(asleep.now.lost).toBe(0);
    const steps = new DropoutWatch();
    for (let s = 0; s < 300; s++) steps.read({ time: s * 0.9995 - (s % 7 === 0 ? 0.1 : 0), wall: s, stats: null });
    expect(steps.now.lost).toBe(0);
  });
});
