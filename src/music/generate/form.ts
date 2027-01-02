// The plan of a song before a note is written: which sections it has, how long they are, and their chords.
import type { Chord } from '../theory';
import { pcOf } from '../compose/scale';
import { pickWeighted } from '../compose/random';
import { choose, clamp, isPeak, rand } from './place';
import { brightness, isMinor, onDegree, readChord, readLoop } from './harmony';
import { MOOD, STYLE } from './styles';
import type { GenSettings, SectionKind } from './types';

/** Ways into a hook for styles that name none: they leave home and end on a chord that wants to go on. */
const PRE = { minor: ['4 5 6 7', '6 6 7 7', '4 6 7 7', '6 7 4 5'], major: ['2 3 4 5', '4 4 5 5', '6 4 2 5', '4 5 6 5'] };

export interface Plan { kind: SectionKind; bars: number }

const LETTER: Record<string, SectionKind> = { i: 'intro', v: 'verse', p: 'pre', h: 'hook', b: 'bridge', u: 'build', d: 'drop', k: 'breakdown', o: 'outro' };
const planOf = (form: string): Plan[] => form.split(' ').map((x) => ({ kind: LETTER[x[0]], bars: Number(x.slice(1)) }));
const barsIn = (plan: readonly Plan[]) => plan.reduce((n, x) => n + x.bars, 0);

/** Sections that were asked for are put where they belong, or made longer when they are there already. */
function withWants(plan: Plan[], set: GenSettings): Plan[] {
  let out = plan;
  for (const { section, manner } of set.wants) {
    const has = out.findIndex((x) => x.kind === section), peak = out.findLastIndex((x) => isPeak(x.kind)), bars = manner === 'long' ? 16 : manner === 'cinematic' ? 8 : section === 'build' || section === 'pre' ? 4 : 8;
    if (has >= 0) { if (manner === 'long' || manner === 'cinematic') out = out.map((x, i) => (i === has ? { ...x, bars: Math.max(x.bars, bars) } : x)); continue; }
    const at = section === 'intro' ? 0 : section === 'outro' ? out.length : peak < 0 ? out.length : section === 'hook' || section === 'drop' || section === 'verse' ? peak + (section === 'verse' ? 0 : 1) : peak;
    out = [...out.slice(0, at), { kind: section, bars }, ...out.slice(at)];
  }
  return out;
}

/** The form of the style that comes closest to the length that was asked for. */
export function writeForm(set: GenSettings, seed: number): Plan[] {
  const { forms, cycle } = STYLE[set.style], target = (set.seconds * set.bpm) / 240, plans = forms.map(planOf), again = planOf(cycle);
  // A long song goes round once more, before whatever closes it.
  for (let longest = plans[plans.length - 1]; barsIn(longest) < target + 32 && longest.length + again.length <= 60;) {
    const end = longest.at(-1)!.kind === 'outro' ? longest.length - 1 : longest.length;
    plans.push(longest = [...longest.slice(0, end), ...again, ...longest.slice(end)]);
  }
  // Between two forms: one that is shorter or longer by half of one section.
  const wider = plans.flatMap((p) => [p, ...p.flatMap((x, i) => [x.bars / 2, x.bars * 2].filter((n) => n >= 4 && n <= 16).map((n) => p.map((y, k) => (k === i ? { ...y, bars: n } : y))))]);
  const grows = (p: readonly Plan[]) => { const k = p.filter((x) => isPeak(x.kind)).map((x) => x.bars); return k.length < 2 || k.at(-1)! >= Math.max(...k); };
  const all = wider.filter(grows).map((p) => withWants(p, set)), miss = (p: Plan[]) => Math.abs(barsIn(p) - target), best = Math.min(...all.map(miss));
  return pickWeighted(all.filter((p) => miss(p) <= best + 2), (p) => Math.exp(best - miss(p)), rand(seed, 'form'));
}

// ---------- harmony ----------

/** Chords for every section of the plan. Sections of a kind share them, so that the song is one song. */
export function writeHarmony(plan: readonly Plan[], set: GenSettings, seed: number): Omit<Chord, 'id'>[][] {
  const { harmony } = STYLE[set.style], minor = isMinor(set.mode), list = minor ? harmony.minor : harmony.major, like = MOOD[set.mood].major;
  const rich = clamp(harmony.rich + (set.complexity > 0.7 ? 1 : set.complexity < 0.22 ? -1 : 0), 0, 2);
  const draw = (name: string, from: readonly string[], not: string[]) => { const free = from.filter((p) => !not.includes(p)); return pickWeighted(free.length ? free : from, (p) => Math.exp(-Math.abs(brightness(p, set.mode) - like) * 2.5), rand(seed, 'chords', name)); };
  const main = draw('main', list, []), verse = harmony.contrast ? draw('verse', list, [main]) : main, bridge = draw('bridge', harmony.bridge?.[minor ? 'minor' : 'major'] ?? list, [main, verse]);
  const pre = draw('pre', harmony.pre?.[minor ? 'minor' : 'major'] ?? PRE[minor ? 'minor' : 'major'], [main, verse]);
  const loop = (kind: SectionKind) => readLoop(kind === 'verse' ? verse : kind === 'bridge' ? bridge : kind === 'pre' ? pre : main);
  const peaks = plan.filter((x) => isPeak(x.kind)).length;
  let peak = 0;
  return plan.map(({ kind, bars }, at) => {
    const cells = loop(kind), slow = kind === 'build' || kind === 'pre' ? 1 : harmony.bars, each = Math.max(1, Math.min(slow, Math.floor(bars / cells.length))), out: Omit<Chord, 'id'>[] = [];
    const lastPeak = isPeak(kind) && ++peak === peaks && peaks > 1;
    for (let bar = 0, i = 0; bar < bars; bar += each, i++) {
      const cell = cells[i % cells.length], length = Math.min(each, bars - bar), turn = (i + 1) % cells.length === 0, chords = cell.map((t) => readChord(t, set.tonic, set.mode, rich));
      const chord = chords[0];
      // The fifth leads home more strongly with its major third.
      if (cell[0] === '5' && turn && chord.root === pcOf(set.tonic + 7) && (set.mode === 'harmonic' || (harmony.dominant && minor && set.complexity > 0.45))) chord.quality = rich > 1 ? '7b9' : rich ? '7' : '';
      // A chord on the way: the last one of a loop is shared with the one that prepares it. The last hook always has one, so that it is not one time more of the same.
      const split = turn && chords.length === 1 && cell[0] !== '5' && harmony.bars < 4 && (lastPeak ? set.complexity > 0.35 : set.complexity > 0.62 && choose([0, 1], seed, 'split', kind === 'verse' ? 'v' : 'h') === 1);
      const way = split ? onDegree(minor ? 7 : 5, set.tonic, set.mode, rich) : null;
      if (way && way.root !== chord.root) chords.push(way);
      if (chords.length === 1) { out.push({ ...chord, beats: length * 4 }); continue; }
      // Two chords in one place: the first has the time that is left over.
      const beats = way ? 2 : Math.max(1, Math.floor((length * 4) / chords.length));
      chords.forEach((c, k) => out.push({ ...c, beats: k ? beats : length * 4 - beats * (chords.length - 1) }));
    }
    if (at === plan.length - 1 && out.length > 1) { const end = out[out.length - 1], home = readChord('1', set.tonic, set.mode, rich); out[out.length - 1] = { ...home, beats: end.beats }; }
    return out;
  });
}
