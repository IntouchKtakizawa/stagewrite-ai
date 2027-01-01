// A harp: chords are rolled unless there is a reason not to, strings ring until they are damped or plucked again,
// and fast steps can become a glissando.
import { gapsOf, harmony, REACH, ringOn, roll } from '../hands';
import { clamp, countTakes, gather, heed, humanise, playOf, weightAt } from '../human';
import type { Behaviour, Part, PerformedNote } from '../types';
import { EARLIEST } from '../types';

/** Runs of at least five single notes that go one way by steps, faster than about seven in a second. */
export function runs(part: Part, groups: readonly PerformedNote[][]): PerformedNote[][] {
  const out: PerformedNote[][] = [], gaps = gapsOf(part, groups);
  let run: PerformedNote[] = [], way = 0;
  const close = () => { if (run.length >= 5) out.push(run); run = []; way = 0; };
  groups.forEach((g, i) => {
    if (g.length > 1) { close(); return; }
    const n = g[0], last = run.at(-1), step = last ? n.pitch - last.pitch : 0;
    if (last && !(gaps[i - 1] <= 0.14 && step !== 0 && Math.abs(step) <= 3 && (!way || Math.sign(step) === way))) { const turn = gaps[i - 1] <= 0.14 && step !== 0 && Math.abs(step) <= 3; close(); if (turn) { run = [last]; way = Math.sign(step); } }
    else if (last) way = Math.sign(step);
    run.push(n);
  });
  close();
  return out;
}

export const harp: Behaviour = {
  id: 'harp', without: ['articulation'],
  params: [
    { id: 'roll', name: 'Rolled chords', min: 0, max: 100, def: 75, unit: '%', group: 'Hands' },
    { id: 'rollspeed', name: 'Time between rolled notes', min: 10, max: 90, def: 32, unit: 'ms', group: 'Hands' },
    { id: 'voicing', name: 'Bring out the melody', min: 0, max: 200, def: 100, unit: '%', group: 'Hands' },
    { id: 'gliss', name: 'Fast steps as a glissando', min: 0, max: 100, def: 0, unit: '%', group: 'Hands' },
    { id: 'ring', name: 'Let ring', min: 0, max: 100, def: 100, unit: '%', group: 'Damping' },
    { id: 'damp', name: 'Damp when the harmony changes', min: 0, max: 100, def: 80, unit: '%', group: 'Damping' },
  ],
  presets: [
    { id: 'orchestral', name: 'Orchestral', about: 'Rolled chords, clean changes of harmony and fast runs as a glissando.', params: { roll: 80, gliss: 70, damp: 100, phrase: 140 } },
    { id: 'dreamy', name: 'Dreamy', about: 'Slow rolls, and every string left to ring.', params: { roll: 100, rollspeed: 55, gliss: 90, damp: 0, phrase: 130, accent: 60 } },
    { id: 'folk', name: 'Folk', about: 'Quick rolls, a clear tune and some damping.', params: { roll: 45, rollspeed: 20, voicing: 130, ring: 70, accent: 120 } },
    { id: 'plain', name: 'Together', about: 'Chords plucked at once, short and clear.', params: { roll: 0, ring: 25, damp: 100 } },
  ],
  perform(part) {
    const p = part.params, { tempo } = part, much = p.voicing / 100, slide = p.gliss / 100;
    heed(part.notes);
    humanise(part, { spread: 4 });
    const groups = gather(part.notes), gaps = gapsOf(part, groups), changes = new Set(harmony(part));
    groups.forEach((g, i) => {
      const first = g[0], top = g[g.length - 1], t = part.touch(first);
      if (!(t > 0) || g.length < 2) return;
      const need = 1 - clamp((top.vel - first.vel) / 0.2, 0, 1);
      g.forEach((n) => { n.vel = clamp(n.vel * (1 + (n === top ? 0.08 : n === first ? -0.02 : -0.1) * much * need * Math.min(1.5, t)), 0.02, 1); });
      // Four fingers of each hand pluck, and more strings than that need a second reach.
      const needs = g.length > 8 || (g.length === 2 && top.pitch - first.pitch > REACH * 2), often = (p.roll / 100) * (weightAt(part, first.tick) >= 0.5 || changes.has(first.tick) ? 1 : 0.7);
      if (needs || (g.length > 2 && part.chance(first, 'roll') < often)) roll(g, (p.rollspeed / 1000) * (0.85 + 0.3 * part.chance(first, 'pace')), gaps[i] * 0.45);
    });
    if (slide > 0) for (const run of runs(part, groups)) {
      const begins = tempo.seconds(run[0].tick), long = tempo.seconds(run[run.length - 1].tick) - begins, loud = run.reduce((a, n) => a + n.vel, 0) / run.length, from = playOf(run[0]).shift, shifts = run.map((n) => playOf(n).shift);
      run.forEach((n, i) => {
        const t = Math.min(1, part.touch(n)) * slide, x = i / (run.length - 1);
        if (!(t > 0)) return;
        // One finger draws over the strings: it gathers speed, swells, and lands on the last note.
        const at = begins + long * (0.78 * x + 0.22 * x * x) + from * (1 - x) + shifts[run.length - 1] * x, want = at - tempo.seconds(n.tick);
        n.play!.shift = clamp(shifts[i] + (want - shifts[i]) * t, -EARLIEST, 0.25);
        n.vel = clamp(n.vel + (loud * (i === run.length - 1 ? 1.1 : 0.68 + 0.3 * x) - n.vel) * t, 0.02, 1);
      });
    }
    ringOn(part, groups, p.ring / 100, 5, (n) => part.chance({ ...n, pitch: 0 }, 'damp') < p.damp / 100);
    countTakes(part.notes);
    return part.notes;
  },
};
