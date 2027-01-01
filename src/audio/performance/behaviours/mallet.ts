// Vibraphone, marimba and their kin: two or four mallets that take turns, rolls on long notes, and bars that ring
// until a pedal or another mallet damps them.
import { gapsOf, rubs, untilAgain, type Hand } from '../hands';
import { bells, clamp, countTakes, gather, heed, humanise, playOf } from '../human';
import { pedal } from '../pedal';
import type { Behaviour, Part, PerformedNote } from '../types';
import { EARLIEST } from '../types';

/** Which hand strikes. Notes that follow each other closely alternate, and after a rest the right one begins. A chord is divided in the middle. */
export function sticking(part: Part, groups: readonly PerformedNote[][]): Map<PerformedNote, Hand> {
  const out = new Map<PerformedNote, Hand>(), gaps = gapsOf(part, groups);
  let last: Hand = 'left';
  groups.forEach((g, i) => {
    if (i && gaps[i - 1] > 0.7) last = 'left';
    if (g.length === 1) { last = last === 'left' ? 'right' : 'left'; out.set(g[0], last); return; }
    g.forEach((n, k) => out.set(n, k < g.length / 2 ? 'left' : 'right'));
    last = 'right';
  });
  return out;
}

/** Most strokes of one roll, and of a whole part: a song of hours would otherwise fill the memory. */
const ROLL = 1000, ROLLS = 20_000;
/** Long notes as a row of strokes, both hands in turn. Returns the strokes after the first, which is the written note itself. */
function rolled(part: Part, groups: readonly PerformedNote[][], hands: Map<PerformedNote, Hand>): PerformedNote[] {
  const much = part.params.roll / 100, rate = part.params.rollspeed, { tempo } = part, out: PerformedNote[] = [], again = untilAgain(groups);
  for (const all of groups) {
    const lasts = (n: PerformedNote) => Math.min(n.held ?? n.dur, again.get(n) ?? Infinity), g = all.filter((n) => part.touch(n) > 0 && lasts(n) * tempo.spt(n.tick) >= 0.7);
    if (!g.length) continue;
    if (out.length > ROLLS) break;
    const first = g[0], touch = part.touch(first), ticks = Math.min(...g.map(lasts)), seconds = tempo.between(first.tick, first.tick + ticks);
    const count = Math.min(Math.floor(seconds * rate), ROLL), begins = tempo.seconds(first.tick), halves = g.length > 1 ? [g.filter((n) => hands.get(n) === 'left'), g.filter((n) => hands.get(n) === 'right')] : [g, g];
    const latest = new Map(g.map((n) => [n, n]));
    for (let i = 1; i < count; i++) {
      const x = i / count, body = 0.82 + 0.18 * Math.sin(Math.PI * x);
      for (const n of halves[i % 2]) {
        const tick = Math.round(tempo.tick(begins + i / rate)), was = latest.get(n)!;
        const stroke: PerformedNote = { ...n, tick, held: undefined, dur: Math.max(20, n.tick + ticks - tick), play: { ...playOf(n) } }, lean = bells(part.chance(stroke, 'stroke'));
        stroke.play!.shift = Math.max(-EARLIEST, playOf(n).shift + lean() * 0.006 * touch);
        stroke.vel = clamp(n.vel * (0.45 + 0.4 * much) * body * (1 + lean() * 0.1 * Math.min(1, touch)), 0.02, 1);
        was.dur = Math.max(20, tick - was.tick);
        hands.set(stroke, i % 2 ? 'left' : 'right');
        latest.set(n, stroke);
        out.push(stroke);
      }
    }
  }
  return out;
}

export const mallet: Behaviour = {
  id: 'mallet', without: ['articulation'],
  params: [
    { id: 'mallets', name: 'Mallets', min: 0, max: 1, def: 1, unit: '', step: 1, options: ['Two', 'Four'], group: 'Hands' },
    { id: 'hands', name: 'Difference between the hands', min: 0, max: 200, def: 100, unit: '%', group: 'Hands' },
    { id: 'hardness', name: 'Soft or hard mallets', min: -100, max: 100, def: 0, unit: '%', group: 'Hands' },
    { id: 'roll', name: 'Rolls on long notes', min: 0, max: 100, def: 0, unit: '%', group: 'Hands' },
    { id: 'rollspeed', name: 'Strokes in a second', min: 6, max: 20, def: 12, unit: '', step: 0.5, group: 'Hands' },
    { id: 'pedal', name: 'Ringing', min: 0, max: 100, def: 60, unit: '%', group: 'Damping' },
    { id: 'damp', name: 'Damp neighbouring bars', min: 0, max: 100, def: 40, unit: '%', group: 'Damping' },
  ],
  presets: [
    { id: 'jazz', name: 'Jazz vibraphone', about: 'Four mallets, a pedal that follows the harmony, and lines kept clean by damping.', params: { mallets: 1, pedal: 75, damp: 80, groove: 150, accent: 120, push: 4 } },
    { id: 'concert', name: 'Concert marimba', about: 'Even hands and rolls on the long notes.', params: { mallets: 1, hands: 60, roll: 70, rollspeed: 13, pedal: 0, damp: 0, phrase: 150 } },
    { id: 'soft', name: 'Soft yarn', about: 'Soft mallets that let every bar ring.', params: { hardness: -70, pedal: 100, damp: 0, accent: 60, phrase: 130 } },
    { id: 'bright', name: 'Hard and dry', about: 'Two hard mallets, short and rhythmic.', params: { mallets: 0, hardness: 60, hands: 140, pedal: 0, damp: 100, accent: 140 } },
  ],
  perform(part) {
    const p = part.params, most = p.mallets >= 0.5 ? 4 : 2, hard = p.hardness / 100, uneven = p.hands / 100;
    heed(part.notes);
    humanise(part, { spread: 3, lengths: 0.02 });
    const groups = gather(part.notes), hands = sticking(part, groups), gaps = gapsOf(part, groups);
    if (!groups.length) return part.notes;
    groups.forEach((g, i) => g.forEach((n, k) => {
      const t = Math.min(1.5, part.touch(n)), play = playOf(n);
      if (t > 0) {
        // Few players have two hands that are alike.
        if (hands.get(n) === 'left') { n.vel = clamp(n.vel * (1 - 0.08 * uneven * t), 0.02, 1); play.shift = clamp(play.shift + 0.002 * uneven * t, -EARLIEST, 0.25); }
        // More bars than mallets: the rest are struck at once after the first.
        const turn = Math.floor(k / most), turns = Math.floor((g.length - 1) / most);
        if (turn) play.shift += turn * Math.min(0.07, (gaps[i] * 0.45) / turns);
      }
      if (hard) play.layer = clamp(n.vel * (1 + (hard > 0 ? 0.35 : 0.45) * hard), 0.02, 1);
    }));
    let notes = part.notes, all = groups;
    if (p.roll > 0) { const more = rolled(part, groups, hands); if (more.length) { notes = [...notes, ...more]; all = gather(notes, 0); } }
    const own = new Set(notes.filter((n) => n.held !== undefined));
    pedal({ ...part, notes }, all, p.pedal / 100, { short: true });
    if (p.damp > 0) {
      let ringing: PerformedNote[] = [];
      for (const g of all) {
        const t = g[0].tick;
        ringing = ringing.filter((n) => n.tick + n.dur > t).slice(-12);
        for (const n of ringing) {
          if (n.held === undefined || own.has(n) || n.tick === t || !g.some((x) => rubs(x.pitch, n.pitch)) || part.chance(n, 'damp') >= p.damp / 100) continue;
          // The free mallet is laid on the bar just after the next one is struck. What was written stays.
          const dur = Math.max(n.held, t - n.tick + 0.05 / part.tempo.spt(t));
          if (dur < n.dur) { n.dur = dur; if (n.play) n.play.release = undefined; }
        }
        ringing.push(...g);
      }
    }
    countTakes(notes);
    return notes;
  },
};
