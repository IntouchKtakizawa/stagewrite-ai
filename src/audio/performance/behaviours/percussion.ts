// Small instruments in two hands, or in one that goes back and forth: the way back is softer and comes a little late.
import { depthAt, rolls, shapeRolls } from '../hits';
import { gather, heed, humanise, playOf, weightAt } from '../human';
import { countAcross, firstOf, nudge, scale } from '../lines';
import type { Behaviour } from '../types';

export const percussion: Behaviour = {
  id: 'percussion', without: ['articulation'],
  params: [
    { id: 'hand', name: 'Softer way back', min: 0, max: 200, def: 100, unit: '%', group: 'Hands' },
    { id: 'late', name: 'Way back behind', min: 0, max: 25, def: 4, unit: 'ms', group: 'Hands' },
    { id: 'sway', name: 'Accents of the arm', min: 0, max: 200, def: 100, unit: '%', group: 'Hands' },
    { id: 'roll', name: 'Rolls fall or rise', min: -100, max: 100, def: 30, unit: '%', group: 'Hands' },
  ],
  presets: [
    { id: 'percussion-steady', name: 'Steady hand', about: 'Even strokes that stay out of the way.', params: { human: 70, hand: 60, sway: 50, tight: 80 } },
    { id: 'percussion-groove', name: 'In the groove', about: 'A strong arm with clear accents and a lazy way back.', params: { hand: 150, sway: 160, late: 9, groove: 140 } },
  ],
  perform(part) {
    heed(part.notes);
    const p = part.params, groups = gather(part.notes.filter((n) => n.vel > 0)), runs = p.roll ? rolls(part, groups.flat()) : [], back = new Set<(typeof groups)[number][number]>();
    let down = false, last = -Infinity;
    for (const g of groups) {
      // The arm comes down on the beat, unless it is in the middle of a roll.
      const since = last < 0 ? Infinity : part.tempo.between(last, g[0].tick), stroke = g[0].touch?.stroke;
      down = stroke ? stroke === 'down' : since > 0.6 || since > 0.11 && weightAt(part, g[0].tick) >= 0.5 || !down;
      for (const n of g) {
        const play = playOf(n);
        play.stroke ??= down ? 'down' : 'up';
        if (!down) back.add(n);
        // Hardly touched is a stroke of its own where one was recorded.
        if (!n.touch?.art && part.touch(n) > 0 && n.vel < 0.25) { const art = firstOf(part, 'ghost', 'soft'); if (art) play.art = art; }
      }
      last = g[0].tick;
    }
    humanise(part, { stray: 6, spread: 3, arch: 0.05, lengths: 0.03, uneven: 0.08 });
    for (const g of groups) for (const n of g) {
      const t = Math.min(1.5, part.touch(n));
      if (!t) continue;
      scale(n, 1 - [0, 0.1, 0.18][depthAt(part, n.tick)] * (p.sway / 100) * t);
      if (back.has(n)) { scale(n, 1 - 0.1 * (p.hand / 100) * t); nudge(n, (p.late / 1000) * t); }
    }
    shapeRolls(part, runs, p.roll / 100);
    countAcross(part, part.notes);
    return part.notes;
  },
};
