// An organ: a key is down or up, and how hard it is struck changes nothing. What moves is the swell pedal, over a
// whole phrase, and the fingers bind one chord to the next because nothing else can.
import { clamp, countTakes, gather, heed, humanise, phrases, playOf } from '../human';
import { untilAgain } from '../hands';
import type { Behaviour } from '../types';

export const organ: Behaviour = {
  id: 'organ', without: ['accent', 'velocity', 'articulation'],
  params: [
    { id: 'steady', name: 'Even strength', min: 0, max: 100, def: 100, unit: '%', group: 'Hands' },
    { id: 'legato', name: 'Overlap', min: 0, max: 120, def: 30, unit: 'ms', group: 'Hands' },
    { id: 'again', name: 'Gap before a repeated key', min: 0, max: 120, def: 40, unit: 'ms', group: 'Hands' },
    { id: 'contact', name: 'Key contacts', min: 0, max: 12, def: 1, unit: 'ms', step: 0.1, group: 'Hands' },
    { id: 'expression', name: 'Swell pedal', min: 0, max: 200, def: 60, unit: '%', group: 'Pedals' },
  ],
  presets: [
    { id: 'church', name: 'Church', about: 'Bound lines, clear repeated notes and hardly any swell.', params: { legato: 45, again: 70, contact: 0.5, expression: 20, timing: 80, groove: 0 } },
    { id: 'gospel', name: 'Gospel', about: 'The swell pedal is always moving, and chords melt into each other.', params: { legato: 60, again: 30, contact: 3, expression: 150, push: 6, groove: 130 } },
    { id: 'jazz', name: 'Jazz', about: 'Light and detached, a little behind the beat.', params: { legato: 10, again: 45, contact: 2, expression: 80, push: 6, groove: 150 } },
    { id: 'rock', name: 'Rock', about: 'Steady and full, with big swells.', params: { legato: 25, again: 25, contact: 2, expression: 110, timing: 110 } },
  ],
  perform(part) {
    const p = part.params, steady = p.steady / 100, { tempo } = part;
    heed(part.notes);
    const written = new Map(part.notes.map((n) => [n, n.vel]));
    // Chords are down all at once, so nothing is spread and no note is louder than its neighbour.
    humanise(part, { stray: 7, stress: 0, arch: 0, uneven: 0, lengths: 0.03 }, { spread: false });
    const groups = gather(part.notes), again = untilAgain(groups), order = new Map(groups.map((g, i) => [g, i]));
    const swell = (p.expression / 100) * (p.phrase / 100), bend = part.info ? Math.min(3, 20 / part.info.sound.sense) : 1;
    for (const phrase of phrases(part, groups, 530)) {
      const all = phrase.flat(), level = all.reduce((a, n) => a + written.get(n)!, 0) / all.length, from = tempo.seconds(phrase[0][0].tick);
      const long = Math.max(0.5, Math.max(...all.map((n) => tempo.seconds(n.tick + n.dur))) - from);
      // Rises towards two thirds of the phrase and comes back.
      const foot = (t: number) => { const x = clamp((t - from) / long, 0, 1); return 1 + 0.16 * swell * (Math.sin(Math.PI * x ** 1.4) - 0.6); };
      for (const g of phrase) {
        const t = Math.min(1, part.touch(g[0]));
        if (!(t > 0)) continue;
        const at = tempo.seconds(g[0].tick), now = 1 + (foot(at) - 1) * t, next = groups[order.get(g)! + 1]?.[0].tick;
        for (const n of g) {
          const mine = Math.min(1, part.touch(n));
          if (!(mine > 0)) continue;
          const play = playOf(n), same = n.vel + (level - n.vel) * steady * mine, over = p.legato / 1000 / tempo.spt(n.tick), room = again.get(n);
          n.vel = clamp(same * now ** bend, 0.02, 1);
          play.shift += (part.chance(n, 'contact') * p.contact * t) / 1000;
          const gap = next === undefined ? Infinity : next - n.tick;
          if (n.held === undefined && p.legato > 0 && n.dur >= gap * 0.7 && n.dur < gap + over) n.dur += (gap + over - n.dur) * Math.min(1, mine * (p.articulation / 100));
          // The same key has to come up before it can go down again.
          if (room !== undefined) { const free = room - p.again / 1000 / tempo.spt(n.tick); if (n.dur > free) n.dur = Math.max(Math.min(n.dur, room * 0.5), free); }
          const seconds = tempo.between(n.tick, n.tick + n.dur);
          if (swell > 0 && seconds > 0.5) play.swell = [0, 0.25, 0.5, 0.75, 1].map((x) => [x, (1 + (foot(at + seconds * x) - 1) * t) / now] as const);
        }
      }
    }
    countTakes(part.notes);
    return part.notes;
  },
};
