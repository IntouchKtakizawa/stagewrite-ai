// The plan of a song before a note is written: which sections it has, how long they are, and their chords.
import { MODES, scalePitchClasses, type Chord, type ModeId, type Quality } from '../theory';
import { pcOf } from '../compose/scale';
import { pickWeighted } from '../compose/random';
import { choose, clamp, isPeak, rand } from './place';
import { MOOD, STYLE } from './styles';
import type { GenSettings, SectionKind } from './types';

export interface Plan { kind: SectionKind; bars: number }

const LETTER: Record<string, SectionKind> = { i: 'intro', v: 'verse', h: 'hook', b: 'bridge', u: 'build', d: 'drop', k: 'breakdown', o: 'outro' };
const planOf = (form: string): Plan[] => form.split(' ').map((x) => ({ kind: LETTER[x[0]], bars: Number(x.slice(1)) }));
const barsIn = (plan: readonly Plan[]) => plan.reduce((n, x) => n + x.bars, 0);

/** Sections that were asked for are put where they belong, or made longer when they are there already. */
function withWants(plan: Plan[], set: GenSettings): Plan[] {
  let out = plan;
  for (const { section, manner } of set.wants) {
    const has = out.findIndex((x) => x.kind === section), peak = out.findLastIndex((x) => isPeak(x.kind)), bars = manner === 'long' ? 16 : manner === 'cinematic' ? 8 : section === 'build' ? 4 : 8;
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
  const all = wider.map((p) => withWants(p, set)), miss = (p: Plan[]) => Math.abs(barsIn(p) - target), best = Math.min(...all.map(miss));
  return pickWeighted(all.filter((p) => miss(p) <= best + 2), (p) => Math.exp(best - miss(p)), rand(seed, 'form'));
}

// ---------- harmony ----------

const natural = (mode: ModeId): ModeId => (mode === 'harmonic' ? 'minor' : mode);

/** The chord on a degree of the scale, as rich as is asked for. Diminished triads give way to the chord a third higher, which shares two of their notes. */
function onDegree(degree: number, tonic: number, mode: ModeId, rich: number): Pick<Chord, 'root' | 'quality'> {
  const scale = scalePitchClasses(tonic, natural(mode)), at = (k: number) => scale[(degree - 1 + k) % 7], root = at(0), up = (k: number) => pcOf(at(k) - root), third = up(2), fifth = up(4), seventh = up(6), nine = up(1) === 2;
  if (fifth === 6) return rich > 0 && degree === 2 ? { root, quality: 'm7b5' } : onDegree(((degree + 1) % 7) + 1, tonic, mode, rich);
  const minor = third === 3;
  const quality: Quality = rich <= 0 ? (minor ? 'm' : '') : rich === 1 || !nine ? (minor ? 'm7' : seventh === 11 ? 'maj7' : '7') : minor ? 'm9' : seventh === 11 ? 'maj9' : '9';
  return { root, quality };
}

const majorShare = (p: string, mode: ModeId) => { const list = p.split(' ').map((d) => onDegree(Number(d), 0, mode, 0)); return list.filter((c) => c.quality === '').length / list.length; };

/** Chords for every section of the plan. Sections of a kind share them, so that the song is one song. */
export function writeHarmony(plan: readonly Plan[], set: GenSettings, seed: number): Omit<Chord, 'id'>[][] {
  const { harmony } = STYLE[set.style], list = MODES[set.mode].minorish ? harmony.minor : harmony.major, like = MOOD[set.mood].major;
  const rich = clamp(harmony.rich + (set.complexity > 0.7 ? 1 : set.complexity < 0.22 ? -1 : 0), 0, 2);
  const draw = (name: string, not: string[]) => { const free = list.filter((p) => !not.includes(p)); return pickWeighted(free.length ? free : list, (p) => Math.exp(-Math.abs(majorShare(p, set.mode) - like) * 2.5), rand(seed, 'chords', name)); };
  const main = draw('main', []), verse = harmony.contrast ? draw('verse', [main]) : main, bridge = draw('bridge', [main, verse]);
  const loop = (kind: SectionKind) => (kind === 'verse' ? verse : kind === 'bridge' ? bridge : main).split(' ').map(Number);
  return plan.map(({ kind, bars }) => {
    const degrees = loop(kind), slow = kind === 'build' ? 1 : harmony.bars, each = Math.max(1, Math.min(slow, Math.floor(bars / degrees.length))), out: Omit<Chord, 'id'>[] = [];
    for (let bar = 0, i = 0; bar < bars; bar += each, i++) {
      const degree = degrees[i % degrees.length], length = Math.min(each, bars - bar), turn = (i + 1) % degrees.length === 0, chord = onDegree(degree, set.tonic, set.mode, rich);
      // The fifth leads home more strongly with its major third.
      if (degree === 5 && turn && chord.root === pcOf(set.tonic + 7) && (set.mode === 'harmonic' || (harmony.dominant && MODES[set.mode].minorish && set.complexity > 0.45))) chord.quality = rich > 1 ? '7b9' : rich ? '7' : '';
      // A chord on the way: the last one of a loop is shared with the one that prepares it.
      const split = turn && set.complexity > 0.62 && degree !== 5 && choose([0, 1], seed, 'split', kind === 'verse' ? 'v' : 'h') === 1 && harmony.bars < 4;
      const way = split ? onDegree(MODES[set.mode].minorish ? 7 : 5, set.tonic, set.mode, rich) : null;
      if (way && way.root !== chord.root) out.push({ ...chord, beats: length * 4 - 2 }, { ...way, beats: 2 }); else out.push({ ...chord, beats: length * 4 });
    }
    return out;
  });
}
