// What fingers on a keyboard do, for pianos and electric pianos: the melody is brought out, chords are not struck
// like a stamp, wide ones are rolled, and lines are joined or detached.
import type { ParamDef } from '../fx/types';
import { gapsOf, handsOf, REACH, roll, untilAgain, type Hand } from './hands';
import { bells, clamp, countTakes, gather, heed, humanise, playOf, weightAt, type Habits } from './human';
import { pedal } from './pedal';
import type { Part, PerformedNote } from './types';
import { EARLIEST } from './types';

const hand = (id: string, name: string, def: number, max = 100, unit: ParamDef['unit'] = '%', min = 0): ParamDef => ({ id, name, min, max, def, unit, group: 'Hands' });
/** Ids are saved in songs: never rename one. */
export const KEY_PARAMS = {
  voicing: hand('voicing', 'Bring out the melody', 100, 200),
  inner: hand('inner', 'Soft inner notes', 0),
  lead: hand('lead', 'Melody ahead', 8, 40, 'ms'),
  roll: hand('roll', 'Rolled chords', 0),
  rollspeed: { ...hand('rollspeed', 'Time between rolled notes', 30, 90, 'ms', 10) },
  legato: hand('legato', 'Short or joined', 0, 100, '%', -100),
  pedal: { id: 'pedal', name: 'Sustain pedal', min: 0, max: 100, def: 65, unit: '%', group: 'Pedals' },
} satisfies Record<string, ParamDef>;

/** How much louder the top of a chord is and how much softer its middle, where the song has not already made them so. */
export function voice(groups: readonly PerformedNote[][], hands: ReadonlyMap<PerformedNote, Hand>, part: Part): void {
  const much = (part.params.voicing ?? 0) / 100, inner = (part.params.inner ?? 0) / 100, both = groups.some((g) => hands.get(g[0]) !== hands.get(g[g.length - 1]));
  for (const g of groups) {
    const top = g[g.length - 1], rest = g.slice(0, -1);
    if (!rest.length) { if (both && hands.get(top) === 'left') top.vel *= 1 - 0.06 * much * Math.min(1, part.touch(top)); continue; }
    const written = clamp((top.vel - rest.reduce((a, n) => a + n.vel, 0) / rest.length) / 0.2, 0, 1), need = much * (1 - written);
    g.forEach((n, i) => {
      const t = Math.min(1.5, part.touch(n));
      if (!(t > 0)) return;
      const change = n === top ? 0.08 * need : i === 0 ? -0.03 * need : -0.13 * need - (inner && 0.38 * inner * (0.85 + 0.3 * part.chance(n, 'inner')));
      n.vel = clamp(n.vel * (1 + change * t), 0.02, 1);
    });
  }
}

/** When each finger of a chord arrives. Chords that are rolled, or that no hand can reach, go from the bottom to the top. */
export function fingers(groups: readonly PerformedNote[][], hands: ReadonlyMap<PerformedNote, Hand>, part: Part): void {
  const p = part.params, often = (p.roll ?? 0) / 100, step = (p.rollspeed ?? 30) / 1000, lead = p.lead ?? 3, gaps = gapsOf(part, groups);
  groups.forEach((g, i) => {
    const first = g[0], t = part.touch(first);
    if (!(t > 0) || g.length < 2) return;
    const top = g[g.length - 1], sides = (['left', 'right'] as const).map((h) => g.filter((n) => hands.get(n) === h));
    const long = Math.max(...g.map((n) => n.dur)) >= 400, whole = g.length > 2 && long && often > 0 && part.chance(first, 'roll') < often * (weightAt(part, first.tick) >= 0.5 ? 1 : 0.6);
    const far = sides.filter((s) => s.length > 1 && s[s.length - 1].pitch - s[0].pitch > REACH);
    const rolled = new Set(whole ? g : far.flat()), pace = rolled.size ? step * (0.85 + 0.3 * part.chance(first, 'pace')) : 0;
    if (whole) roll(g, pace, gaps[i] * 0.45); else for (const s of far) roll(s, pace, gaps[i] * 0.45);
    if (whole) g.forEach((n, k) => { n.vel = clamp(n.vel * (1 + (k / (g.length - 1) - 0.6) * 0.12 * Math.min(1, t)), 0.02, 1); });
    const lean = bells(part.chance(first, 'fingers')), lag = sides[0].length && sides[1].length ? lean() * 3 * t : 0;
    for (const n of g) {
      const play = playOf(n);
      if (rolled.has(n) || !(part.touch(n) > 0)) continue;
      const ahead = n === top ? lead * t * (0.6 + 0.8 * part.chance(n, 'lead')) : -lean() * 3 * t;
      play.shift = clamp(play.shift + ((hands.get(n) === 'left' ? lag : 0) - ahead) / 1000, -EARLIEST, 0.25);
    }
  });
}

/** Joins the notes of each hand, or lifts it early. What was written short stays short. */
export function connect(groups: readonly PerformedNote[][], hands: ReadonlyMap<PerformedNote, Hand>, part: Part): void {
  const much = ((part.params.legato ?? 0) / 100) * ((part.params.articulation ?? 100) / 100), again = untilAgain(groups), next: Partial<Record<Hand, number>> = {};
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i], after = { ...next };
    for (const n of g) {
      const side = hands.get(n)!, t = Math.min(1, part.touch(n)), art = n.play?.art, to = after[side];
      next[side] = n.tick;
      if (!(t > 0) || n.held !== undefined) continue;
      const amount = clamp(art === 'staccato' ? -0.8 : art === 'legato' ? 1 : much, -1, 1) * t;
      if (amount < 0) n.dur = Math.min(n.dur, Math.max(30, n.dur * (1 + 0.65 * amount)));
      else if (amount > 0 && to !== undefined) {
        const gap = to - n.tick, over = 0.025 / part.tempo.spt(n.tick), till = Math.min(gap + over, (again.get(n) ?? Infinity) * 0.97);
        if (gap <= 1920 && (n.dur >= gap * 0.55 || art === 'legato') && till > n.dur) n.dur += (till - n.dur) * amount;
      }
    }
  }
}

/** A key that is struck again soon is struck a little lighter, unless it falls on a beat. */
export function restrike(groups: readonly PerformedNote[][], part: Part): void {
  const last = new Map<number, number>();
  for (const g of groups) for (const n of g) {
    const was = last.get(n.pitch);
    last.set(n.pitch, n.tick);
    if (was === undefined || n.tick === was || part.tempo.between(was, n.tick) > 0.6 || weightAt(part, n.tick) >= 0.5) continue;
    n.vel = clamp(n.vel * (1 - 0.06 * Math.min(1.5, part.touch(n))), 0.02, 1);
  }
}

/** A pianist. `colour` is what the instrument does with a touch. */
export function keyboard(part: Part, habits: Partial<Habits>, colour: (n: PerformedNote, touch: number) => void): PerformedNote[] {
  heed(part.notes);
  humanise(part, habits, { spread: false });
  const groups = gather(part.notes), hands = handsOf(part, groups);
  if (!groups.length) return part.notes;
  voice(groups, hands, part);
  restrike(groups, part);
  fingers(groups, hands, part);
  connect(groups, hands, part);
  for (const n of part.notes) colour(n, Math.min(1, part.touch(n)));
  const notes = [...part.notes, ...pedal(part, groups, part.params.pedal / 100, { noise: (part.params.pedalnoise ?? 0) / 100 })];
  countTakes(notes);
  return notes;
}
