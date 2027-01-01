// Bells, chimes, glockenspiel and celesta: two hands that need a moment from one bell to the next, strikes that are
// never twice the same, and a sound that is left to ring.
import { ringOn } from '../hands';
import { bells, clamp, countTakes, gather, heed, humanise, playOf } from '../human';
import type { Behaviour } from '../types';
import { EARLIEST } from '../types';

export const bell: Behaviour = {
  id: 'bell', without: ['articulation'],
  params: [
    { id: 'reach', name: 'Time from bell to bell', min: 0, max: 200, def: 70, unit: 'ms', group: 'Hands' },
    { id: 'strike', name: 'Different strikes', min: 0, max: 200, def: 100, unit: '%', group: 'Hands' },
    { id: 'ring', name: 'Let ring', min: 0, max: 100, def: 80, unit: '%', group: 'Damping' },
    { id: 'damp', name: 'Damp when the harmony changes', min: 0, max: 100, def: 0, unit: '%', group: 'Damping' },
  ],
  presets: [
    { id: 'tower', name: 'Tower bells', about: 'Heavy and slow to strike. Everything rings into everything.', params: { reach: 150, strike: 130, ring: 100, damp: 0, timing: 130 } },
    { id: 'orchestral', name: 'Orchestral', about: 'Clear strikes, damped when the harmony changes.', params: { reach: 70, strike: 80, ring: 70, damp: 100, phrase: 130 } },
    { id: 'celesta', name: 'Celesta', about: 'Played from a keyboard: chords together, lightly joined.', params: { reach: 0, strike: 60, ring: 25, damp: 60 } },
    { id: 'music-box', name: 'Music box', about: 'A little machine: every strike alike, and nothing damped.', params: { reach: 0, strike: 30, ring: 100, accent: 0, phrase: 0, velocity: 30, timing: 40, groove: 0 } },
  ],
  perform(part) {
    const p = part.params, reach = p.reach / 1000, { tempo } = part;
    heed(part.notes);
    humanise(part, { spread: 4 });
    const groups = gather(part.notes), damped = p.damp / 100;
    // When each hand is free again, in seconds of the song.
    const free = [-Infinity, -Infinity];
    for (const g of groups) for (const n of g) {
      const t = part.touch(n), play = playOf(n), some = Math.min(1, t);
      const at = tempo.seconds(n.tick);
      if (t > 0) {
        const hand = free[0] <= free[1] ? 0 : 1, wait = Math.max(0, free[hand] - (at + play.shift));
        // A hand that has no time gets there late, and strikes with a smaller swing.
        if (reach > 0 && wait > 0) { play.shift = clamp(play.shift + Math.min(wait, 0.12) * some, -EARLIEST, 0.25); n.vel = clamp(n.vel * (1 - 0.2 * Math.min(1, wait / reach) * some), 0.02, 1); }
        free[hand] = at + play.shift + reach;
        const change = bells(part.chance(n, 'strike'))() * (p.strike / 100) * t;
        n.vel = clamp(n.vel * (1 + 0.1 * change), 0.02, 1);
        if (change) play.layer = clamp(n.vel * (1 + 0.16 * change), 0.02, 1);
      }
    }
    ringOn(part, groups, p.ring / 100, 4, (n) => damped > 0 && part.chance({ ...n, pitch: 0 }, 'damp') < damped);
    countTakes(part.notes);
    return part.notes;
  },
};
