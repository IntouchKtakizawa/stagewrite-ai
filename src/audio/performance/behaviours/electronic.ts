// Synthesisers and machines. They play on the grid, because that is how they are meant, and only as loosely as they are asked to.
import { STEP_TICKS } from '../../../music/timing';
import { rolls, shapeRolls } from '../hits';
import { heed, humanise, weightAt } from '../human';
import { countAcross, nudge, toward } from '../lines';
import type { Behaviour } from '../types';

export const electronic: Behaviour = {
  id: 'electronic', without: ['timing', 'duration', 'groove', 'tight', 'articulation'],
  params: [
    { id: 'loosen', name: 'Off the grid', min: 0, max: 200, def: 0, unit: '%', group: 'Machine' },
    { id: 'level', name: 'Loudness by place', min: 0, max: 200, def: 35, unit: '%', group: 'Machine' },
    { id: 'late', name: 'Off-beats behind', min: 0, max: 40, def: 0, unit: 'ms', group: 'Machine' },
    { id: 'gate', name: 'Length of notes', min: 20, max: 120, def: 100, unit: '%', group: 'Machine' },
    { id: 'roll', name: 'Rolls fall or rise', min: -100, max: 100, def: 0, unit: '%', group: 'Machine' },
  ],
  presets: [
    { id: 'electronic-machine', name: 'Machine', about: 'On the grid, each step as loud as it is written.', params: { loosen: 0, level: 0, late: 0 } },
    { id: 'electronic-mpc', name: 'MPC swing', about: 'A sampler with its swing turned up: late off-beats, exact in themselves.', params: { swing: 32, level: 60 } },
    { id: 'electronic-lofi', name: 'Lo-fi, loose', about: 'Played on pads by hand and left as it was, a little behind.', params: { loosen: 110, level: 90, late: 6, push: 6, swing: 15, gate: 94 } },
  ],
  perform(part) {
    heed(part.notes);
    const p = part.params, free = p.loosen / 100, level = p.level / 100, runs = p.roll ? rolls(part, part.notes.filter((n) => n.vel > 0)) : [], crisp = p.articulation / 100 - 1;
    const own = { ...part, params: { ...p, timing: 100 * free, groove: 100 * free, duration: 100 * free, velocity: p.velocity * level, accent: p.accent * level, phrase: p.phrase * level } };
    humanise(own, { spread: 7 * free }, { spread: free > 0 });
    const next = new Map<number, number>(), notes = [...part.notes].sort((a, b) => b.tick - a.tick);
    for (const n of notes) {
      const t = Math.min(1, part.touch(n)), follows = next.get(n.pitch);
      if (n.vel > 0) next.set(n.pitch, n.tick);
      if (!t) continue;
      if (p.late > 0 && weightAt(part, n.tick) < 0.5) nudge(n, (p.late / 1000) * t);
      // Articulation makes what is short shorter still, or rounder, and leaves long notes alone.
      const by = (p.gate / 100) * (crisp && n.dur <= STEP_TICKS * 1.5 ? 1 - 0.35 * crisp : 1);
      if (by !== 1 && n.held === undefined) { const to = Math.max(20, n.dur * by); n.dur = toward(n.dur, by > 1 && follows !== undefined ? Math.max(n.dur, Math.min(to, follows - n.tick)) : to, t); }
    }
    shapeRolls(part, runs, p.roll / 100);
    countAcross(part, part.notes);
    return part.notes;
  },
};
