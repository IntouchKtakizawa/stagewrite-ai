// Bowed strings. Notes that touch are played on one bow as far as the bow goes, and every new bow goes the other
// way. What is short leaves the string, and what is long grows, is shaken late and dies away.
import { heed, humanise, playOf, weightAt } from '../human';
import { addedVibrato, countAcross, firstOf, grows, has, lengthOf, moves, partFrom, readLine, scale, shake, swellOf, toward, type Step } from '../lines';
import type { Behaviour, Part, PerformedNote } from '../types';

const BOWED = 0, PLUCKED = 1, TREMOLO = 2;
/** What is settled about a step before the hands loosen it. */
interface Bow { slur: boolean; down: boolean; short: boolean; /** It is held, so it can swell. */ held: boolean }

function bowing(part: Part, line: readonly Step[]): Bow[] {
  const p = part.params, legato = p.legato / 100, arts = p.articulation / 100;
  let down = false, used = 0;
  return line.map((s, i) => {
    const before = line[i - 1], next = line[i + 1], n = s.notes[0], art = n.touch?.art, human = s.touch > 0, w = weightAt(part, s.tick);
    // A bow is changed for an accent, for a wide leap, when it is used up, and rather on the first beat than after it.
    const bends = moves(before, s) && !n.touch?.stroke && (art === 'legato' || !art && human && legato > 0 && !s.accent
      && Math.abs(s.pitch - before.pitch) <= 12 * legato && used + s.seconds <= p.bow && !(w === 1 && used > p.bow * 0.4));
    const slur = p.manner === BOWED && bends;
    if (slur) used += s.seconds;
    else {
      // After a rest a strong note is drawn down, and an upbeat is pushed up.
      down = n.touch?.stroke ? n.touch.stroke === 'down' : s.fresh ? w >= 0.5 || !next || weightAt(part, next.tick) < 0.5 : !down;
      used = s.seconds;
    }
    const alone = !next?.joined || next.fresh || next.pitch === s.pitch && next.notes.length === s.notes.length;
    const short = p.manner === BOWED && !art && human && !slur && alone && s.seconds < (p.short / 1000) * arts;
    return { slur, down, short, held: p.manner !== PLUCKED && !short && art !== 'pizzicato' && art !== 'staccato' && art !== 'spiccato' };
  });
}

export const strings: Behaviour = {
  id: 'strings',
  params: [
    { id: 'manner', name: 'Played with', min: 0, max: 2, def: 0, unit: '', step: 1, options: ['The bow', 'Fingers (pizzicato)', 'Tremolo'], group: 'Bow' },
    { id: 'legato', name: 'Slurs', min: 0, max: 200, def: 100, unit: '%', group: 'Bow' },
    { id: 'bow', name: 'Length of a bow', min: 0.5, max: 8, def: 2.4, unit: 's', group: 'Bow' },
    { id: 'short', name: 'Short notes below', min: 0, max: 600, def: 200, unit: 'ms', group: 'Bow' },
    { id: 'swell', name: 'Swells and soft entries', min: 0, max: 200, def: 100, unit: '%', group: 'Expression' },
    { id: 'vibrato', name: 'Vibrato', min: 0, max: 200, def: 100, unit: '%', group: 'Expression' },
    { id: 'slide', name: 'Slides', min: 0, max: 100, def: 0, unit: '%', group: 'Expression' },
    { id: 'ensemble', name: 'Players apart', min: 0, max: 200, def: 100, unit: '%', group: 'Section' },
    { id: 'divisi', name: 'Softer when divided', min: 0, max: 200, def: 100, unit: '%', group: 'Section' },
  ],
  presets: [
    { id: 'strings-legato', name: 'Legato', about: 'Long bows and joined notes, with a little slide between the wide ones.', params: { legato: 160, bow: 4, short: 90, slide: 25, swell: 110 } },
    { id: 'strings-cinematic', name: 'Cinematic swell', about: 'A large section that enters softly and grows through every long note.', params: { legato: 130, bow: 5, swell: 190, ensemble: 150, phrase: 150, push: 6 } },
    { id: 'strings-intimate', name: 'Intimate', about: 'A few players close by: soft, free in time, with a warm vibrato.', params: { swell: 130, vibrato: 140, ensemble: 40, accent: 70, slide: 15, tight: 35 } },
    { id: 'strings-short', name: 'Short and driving', about: 'Every short note leaves the string, together and with clear accents.', params: { legato: 30, short: 420, ensemble: 50, accent: 150, tight: 80, vibrato: 50 } },
  ],
  perform(part) {
    heed(part.notes);
    const p = part.params, vibrato = addedVibrato(part, p.vibrato), line = readLine(part), bows = bowing(part, line), solo = !!part.info?.tags.includes('solo'), apart = (p.ensemble / 100) * (solo ? 0.2 : 1), few = solo || apart < 0.5;
    const plucked = firstOf(part, 'pizzicato', 'staccato', 'spiccato');
    line.forEach((s, i) => {
      const { slur, down, short } = bows[i], arts = s.touch > 0 && p.articulation > 0;
      for (const n of s.notes) {
        const play = playOf(n);
        if (p.manner !== PLUCKED && play.art !== 'pizzicato') play.stroke ??= down ? 'down' : 'up';
        if (slur) play.from = { pitch: line[i - 1].pitch, glide: 0 };
        if (n.touch?.art) continue;
        const art = p.manner === PLUCKED ? plucked : p.manner === TREMOLO ? firstOf(part, 'tremolo')
          : slur ? firstOf(part, 'legato') : short ? (s.seconds < (p.short / 1000) * 0.6 ? firstOf(part, 'spiccato', 'staccato') : firstOf(part, 'staccato', 'spiccato'))
            : arts && s.accent && s.seconds > 0.15 && s.seconds < 1.2 ? firstOf(part, 'marcato') : arts && s.vel < 0.4 && s.seconds > 0.8 ? firstOf(part, 'soft') : undefined;
        if (art) play.art = art;
      }
    });
    // A section never begins as one: each desk hears the others and follows.
    humanise(part, { stray: 6 + 6 * apart, spread: 4 + 12 * apart });

    const more: PerformedNote[] = [], swell = p.swell / 100, divided = p.divisi / 100;
    line.forEach((s, i) => {
      const { slur, short, held } = bows[i], next = line[i + 1], t = s.touch;
      if (!t) return;
      if (next && bows[i + 1].slur) partFrom(part, s, next, -0.045);
      const long = grows(s.seconds, 0.6, 2.2) * swell * t, last = !next || next.fresh, soft = !slur && s.vel < 0.62 ? 0.5 * Math.min(1.2, long * 1.4) : 0;
      for (const n of s.notes) {
        const play = playOf(n);
        // Without recordings of short or plucked notes, the bow is taken off early instead.
        if (short && !has(part, 'staccato') && !has(part, 'spiccato') || p.manner === PLUCKED && !plucked) {
          const ticks = Math.max(20, part.tempo.after(n.tick, Math.min(lengthOf(part, n) * 0.72, 0.3)) - n.tick);
          if (n.held === undefined) n.dur = toward(n.dur, Math.min(n.dur, ticks), t);
          play.release = 0.09;
        }
        // Fewer players on each note are softer, but they do not play more gently.
        if (s.notes.length > 1 && divided > 0) { play.layer = n.vel; scale(n, 1 + (s.notes.length ** (-0.22 * divided) - 1) * Math.min(1, t)); }
        if (!held) continue;
        if (play.from && p.slide > 0 && Math.abs(s.pitch - play.from.pitch) >= 3) play.from.glide = Math.min(0.18 * (p.slide / 100) * t, s.seconds * 0.4);
        if (long > 0.02) play.swell = swellOf([[0, 1 - soft - 0.05 * long], [Math.min(0.3, 0.45 / s.seconds), 1 - soft * 0.25], [0.62, 1 + 0.15 * long], [1, last ? 1 - 0.3 * long : 1 + 0.03 * long]]);
        // Players who were recorded shaking are left alone up to 100%, and above it something is added to them.
        if (p.manner === BOWED && s.seconds > 0.35 && vibrato > 0) shake(n, (few ? 11 : 5) * (vibrato / 100) * t * (0.5 + 0.5 * grows(s.seconds, 0.35, 1.4)), 5.4 + part.lean(n, 'vibrato') * 0.5, slur ? 0.12 : Math.min(0.55, 0.12 + s.seconds * 0.22));
      }
      // One player has to turn the bow in a note that is longer than it. A section turns at different times, unheard.
      const bowsNeeded = Math.ceil(s.seconds / p.bow - 0.35);
      if (part.info && few && p.manner === BOWED && held && bowsNeeded > 1) for (const n of s.notes) if (n.held === undefined) more.push(...turned(part, n, bowsNeeded));
    });
    part.notes.push(...more);
    countAcross(part, part.notes);
    return part.notes;
  },
};

/** Shortens a note to its first bow and gives the others, each joined to the one before. */
function turned(part: Part, n: PerformedNote, count: number): PerformedNote[] {
  const whole = lengthOf(part, n), each = whole / count, end = n.tick + n.dur, { shift, stroke, vibrato, swell, ...rest } = playOf(n), out: PerformedNote[] = [];
  const at = (k: number) => Math.round(part.tempo.after(n.tick, each * k));
  // The swell goes over the whole note, so each bow has its share of it.
  const level = (x: number) => { const s = swell!, i = s.findIndex((q) => q[0] >= x); if (i <= 0) return s[0][1]; const [a, u] = s[i - 1], [b, v] = s[i]; return u + ((v - u) * (x - a)) / Math.max(1e-6, b - a); };
  const share = (k: number) => swell && ([0, 0.33, 0.67, 1] as const).map((x) => [x, level(Math.min(1, (k + x) / count))] as const);
  for (let k = 1; k < count; k++) {
    const up = (stroke === 'up') !== (k % 2 === 1);
    out.push({ ...n, tick: at(k), dur: end - at(k), play: { ...rest, shift, stroke: up ? 'up' : 'down', from: { pitch: n.pitch, glide: 0 }, swell: share(k), ...(vibrato ? { vibrato: { ...vibrato, delay: 0.1 } } : {}) } });
    if (k < count - 1) out[k - 1].dur = at(k + 1) - at(k) + 12;
  }
  n.dur = at(1) - n.tick + 12;
  if (swell) playOf(n).swell = share(0);
  return out;
}
