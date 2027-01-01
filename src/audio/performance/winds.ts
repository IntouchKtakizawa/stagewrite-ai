// What is blown. A player has only so much air, takes it where the music allows, and begins every note with the
// tongue unless it is slurred to the one before.
import type { ParamDef } from '../fx/types';
import { heed, humanise, playOf, weightAt } from './human';
import { addedVibrato, countAcross, firstOf, grows, has, lengthOf, moves, partFrom, readLine, shake, swellOf, toward, type Step } from './lines';
import type { StylePreset } from './presets';
import type { Part, PerformedNote } from './types';

/** `breath` is how many seconds a player of this family lasts. */
export const windParams = (breath: number): ParamDef[] => [
  { id: 'breath', name: 'Length of a breath', min: 1.5, max: 15, def: breath, unit: 's', group: 'Breath' },
  { id: 'gap', name: 'Time to breathe', min: 0, max: 500, def: 180, unit: 'ms', group: 'Breath' },
  { id: 'slur', name: 'Slurs', min: 0, max: 200, def: 100, unit: '%', group: 'Tongue' },
  { id: 'tongue', name: 'Tonguing', min: 0, max: 200, def: 100, unit: '%', group: 'Tongue' },
  { id: 'swell', name: 'Swells', min: 0, max: 200, def: 100, unit: '%', group: 'Expression' },
  { id: 'vibrato', name: 'Vibrato', min: 0, max: 200, def: 100, unit: '%', group: 'Expression' },
  { id: 'scoop', name: 'Scoops', min: 0, max: 100, def: 0, unit: '%', group: 'Expression' },
];
export const windPresets = (id: string): StylePreset[] => [
  { id: `${id}-lyrical`, name: 'Lyrical', about: 'A singing line: slurred, with long breaths and notes that grow.', params: { slur: 170, tongue: 60, swell: 160, vibrato: 140, breath: 8, tight: 35 } },
  { id: `${id}-section`, name: 'Tight section', about: 'Players who breathe and tongue together, with clear accents.', params: { slur: 40, tongue: 140, accent: 150, swell: 70, vibrato: 30, gap: 130, tight: 85 } },
];

/** Steps before which a breath is taken although nothing is written there. */
export function breaths(part: Part, line: readonly Step[], lasts: number): Set<number> {
  // Loud notes take more of it.
  const out = new Set<number>(), used = line.map((s) => s.seconds * (0.65 + 0.5 * s.vel));
  let air = 0, from = 0;
  line.forEach((s, i) => {
    if (s.fresh && (!s.joined || !i)) { air = 0; from = i; }
    while (i > from && air + used[i] > lasts) {
      // Not wherever the air ends, but at the best place shortly before: a new bar, or after a long note.
      let best = i, top = -1, spent = 0;
      for (let j = from + 1; j <= i; j++) {
        spent += used[j - 1];
        const w = weightAt(part, line[j].tick), score = w * 0.6 + (w === 1 ? 0.25 : 0) + Math.min(1, line[j - 1].seconds) * 0.5 + Math.min(1, spent / lasts) * 0.9 + (line[j].joined ? 0 : 0.5);
        if (score > top) { top = score; best = j; }
      }
      out.add(best); from = best; air = 0;
      for (let j = best; j < i; j++) air += used[j];
    }
    air += used[i];
  });
  return out;
}

export function blow(part: Part, o: { cents: number }): PerformedNote[] {
  heed(part.notes);
  const p = part.params, vibrato = addedVibrato(part, p.vibrato ?? 0), line = readLine(part), slurs = p.slur / 100, arts = p.articulation / 100, inhale = p.gap > 0 && line.some((s) => s.touch > 0) ? breaths(part, line, p.breath) : new Set<number>();
  const slurred = line.map((s, i) => {
    const before = line[i - 1], n = s.notes[0], art = n.touch?.art;
    if (!moves(before, s)) return false;
    if (art) return art === 'legato';
    // Notes that are written into each other are meant to be slurred. Others are where the steps are small and no beat asks for the tongue.
    const over = before.tick + before.dur - s.tick > 12, w = weightAt(part, s.tick);
    return s.touch > 0 && slurs > 0 && !inhale.has(i) && !s.accent && Math.abs(s.pitch - before.pitch) <= (over ? 12 : 5) * slurs && (over || w < 1 || slurs >= 1.5);
  });
  const short = line.map((s, i) => { const next = line[i + 1]; return s.touch > 0 && !slurred[i] && !slurred[i + 1] && s.seconds < 0.18 * arts && (!next?.joined || next.pitch === s.pitch); });
  line.forEach((s, i) => {
    for (const n of s.notes) {
      const play = playOf(n);
      if (slurred[i]) play.from = { pitch: line[i - 1].pitch, glide: 0 };
      if (n.touch?.art) continue;
      const art = slurred[i] ? firstOf(part, 'legato') : short[i] ? firstOf(part, 'staccato', 'spiccato') : s.touch > 0 && arts > 0 && s.accent && s.seconds > 0.15 && s.seconds < 1.2 ? firstOf(part, 'marcato') : undefined;
      if (art) play.art = art;
    }
  });
  humanise(part, { stray: 8, spread: 5, arch: 0.13 });

  const pitchless = /clarinet/i.test(`${part.info?.id} ${part.info?.tags.join(' ')}`);
  line.forEach((s, i) => {
    const next = line[i + 1], t = s.touch, last = !next || next.fresh || inhale.has(i + 1);
    if (!t) return;
    if (next && slurred[i + 1]) partFrom(part, s, next, -0.04);
    else if (next && inhale.has(i + 1)) { partFrom(part, s, next, Math.min(p.gap / 1000, s.seconds * 0.45)); for (const n of s.notes) playOf(n).release = 0.1; }
    else if (next?.joined && p.tongue > 0) partFrom(part, s, next, Math.min(0.035 * (p.tongue / 100), s.seconds * 0.3));
    const long = grows(s.seconds, 0.7, 2.2) * (p.swell / 100) * t, begins = s.fresh || inhale.has(i);
    for (const n of s.notes) {
      const play = playOf(n);
      if (short[i] && p.tongue > 0 && !has(part, 'staccato') && !has(part, 'spiccato') && n.held === undefined) n.dur = toward(n.dur, Math.max(20, n.dur * (1 - 0.2 * (p.tongue / 100))), t);
      if (long > 0.02) play.swell = swellOf([[0, 1 - 0.16 * long], [0.7, 1 + 0.16 * long], [1, last ? 1 - 0.28 * long : 1 + 0.08 * long]]);
      if (!pitchless && s.seconds > 0.45 && vibrato > 0) shake(n, o.cents * (vibrato / 100) * t * (0.4 + 0.6 * grows(s.seconds, 0.45, 1.6)), 5.1 + part.lean(n, 'vibrato') * 0.5, Math.min(0.7, 0.2 + s.seconds * 0.25));
      const bend: [number, number][] = [], seconds = lengthOf(part, n);
      if (p.scoop > 0 && !slurred[i] && s.seconds > 0.2 && (begins || s.accent)) bend.push([0, -0.9 * (p.scoop / 100) * Math.min(1, t)], [0.07 + 0.05 * (p.scoop / 100), 0]);
      // A fall is thrown off the end, so there has to be room after it.
      if (p.fall > 0 && last && s.seconds > 0.25 && s.vel > 0.55) { const at = Math.max(bend.at(-1)?.[0] ?? 0, seconds - 0.16) + 0.01; bend.push([at, 0], [at + 0.24, -4 * (p.fall / 100) * Math.min(1, t)]); play.release = 0.2; }
      if (bend.length) play.bend = bend;
    }
  });
  countAcross(part, part.notes);
  return part.notes;
}
