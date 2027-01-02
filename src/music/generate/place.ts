// What a writer knows when it writes: the song as it stands, section by section, with its harmony, its
// energy and the parts that play there. It is read from the song and not from the plan, so that a part that
// is written anew follows chords and sections that were changed by hand.
import { layoutSong } from '../../audio/arrange';
import { sectionKey, sectionSig, type Project } from '../../state/schema';
import { chordSpans, homeChord, type Key, type Span } from '../compose/scale';
import { pick, seeded, type Rand } from '../compose/random';
import { barTicks, STEP_TICKS, type TimeSignature } from '../timing';
import { paletteFor } from './palettes';
import { MOOD, STYLE, type MoodSound, type Style } from './styles';
import type { GenSettings, GenRecipe, Role, SectionKind } from './types';

/** A number made from anything that has a name. Every choice has a seed of its own, so that one more choice does not change the ones after it. */
export function sub(...parts: (string | number)[]): number {
  let h = 2166136261;
  for (const c of parts.join('|')) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13;
  return h & 0x7fffffff;
}
export const rand = (...parts: (string | number)[]): Rand => seeded(sub(...parts));
export const choose = <T,>(list: readonly T[], ...parts: (string | number)[]): T => pick(list, rand(...parts));
export const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));

export const S = STEP_TICKS;

export interface Place {
  id: string;
  kind: SectionKind;
  /** Which one of its kind it is, from 0, and whether it is the last. */
  nth: number;
  last: boolean;
  manner?: 'cinematic' | 'sparse' | 'long';
  next?: SectionKind;
  before?: SectionKind;
  /** Song ticks at which it is played. More than one when it repeats. */
  starts: number[];
  ticks: number;
  ts: TimeSignature;
  bar: number;
  bars: number;
  key: Key;
  /** Harmony without gaps, in ticks from the start of the section. */
  spans: Span[];
  /** How strong the passage is, 0..1. */
  level: number;
}

export interface Ctx { project: Project; set: GenSettings; style: Style; mood: MoodSound; seed: number; places: Place[]; plays: (role: Role, place: Place) => boolean; /** Lines that were already worked out for this part: a tune that comes back over the same chords is not searched for again. */ memo: Map<string, unknown>; /** Figures the chords are played with, and the kind of shapes a guitar holds. */ comp: Style['comp']; shapes: number }

const FORCE: Record<SectionKind, number> = { intro: 0.3, verse: 0.55, pre: 0.64, hook: 0.88, bridge: 0.48, build: 0.7, drop: 1, breakdown: 0.34, outro: 0.36 };
/** Whether the tune is at its fullest here. */
export const isPeak = (k: SectionKind | undefined) => k === 'hook' || k === 'drop';

const WORDS: [RegExp, SectionKind][] = [[/intro/i, 'intro'], [/pre/i, 'pre'], [/hook|chorus|refrain/i, 'hook'], [/build|rise/i, 'build'], [/drop/i, 'drop'], [/break|interlude/i, 'breakdown'], [/bridge|middle/i, 'bridge'], [/outro|end|coda/i, 'outro']];
/** A section that was added by hand is known by its name. */
export const kindOf = (s: { id: string; name: string }, sections: GenRecipe['sections']): SectionKind => (Object.hasOwn(sections, s.id) ? sections[s.id] : WORDS.find(([w]) => w.test(s.name))?.[1] ?? 'verse');

export function readPlaces(p: Project, set: GenSettings, sections: GenRecipe['sections']): Place[] {
  const { segments } = layoutSong(p), count = new Map<SectionKind, number>();
  const places = p.sections.map((s): Place => {
    const kind = kindOf(s, sections), nth = count.get(kind) ?? 0, own = segments.filter((g) => g.sectionId === s.id), ticks = own[0]?.length ?? 0;
    count.set(kind, nth + 1);
    const ts = sectionSig(p, s), key = sectionKey(p, s), spans = chordSpans(s.chords), end = spans.at(-1)?.end ?? 0, bar = barTicks(ts);
    if (end < ticks) spans.push({ start: end, end: ticks, chord: homeChord(key) });
    const manner = nth === 0 ? set.wants.find((w) => w.section === kind)?.manner : undefined;
    return { id: s.id, kind, nth, last: false, ...(manner && { manner }), starts: own.map((g) => g.start), ticks, ts, bar, bars: Math.ceil(ticks / bar), key, spans, level: 0 };
  });
  places.forEach((x, i) => {
    x.last = x.nth === count.get(x.kind)! - 1;
    x.next = places[i + 1]?.kind; x.before = places[i - 1]?.kind;
    x.level = clamp((FORCE[x.kind] + Math.min(2, x.nth) * 0.04 + (x.last && x.nth ? 0.06 : 0)) * (0.5 + 0.62 * set.energy));
  });
  return places;
}

const QUIET: Record<'cinematic' | 'sparse', readonly Role[]> = { cinematic: ['chords', 'pad', 'lead', 'counter', 'texture', 'transitions'], sparse: ['chords', 'texture'] };

/** Who plays where. Later verses and hooks let more parts in, and a part that was asked for is heard somewhere. */
function casting(set: GenSettings, style: Style, places: Place[]): Ctx['plays'] {
  const sure = new Map<string, Set<Role>>();
  for (const x of places) {
    const table = style.plays[x.kind] ?? {}, heat = set.energy + Math.min(2, x.nth) * 0.1 + (x.last && x.nth ? 0.08 : 0);
    // The tune of a verse depends on how much room a voice needs there. Later verses answer it.
    const sings = x.kind === 'verse' && (set.space < 0.28 || (set.space <= 0.72 && (x.nth > 0 || x.bars >= 16)));
    const quiet = x.manner === 'cinematic' || x.manner === 'sparse' ? QUIET[x.manner] : null;
    sure.set(x.id, new Set(set.roles.filter((r) => (quiet ? quiet.includes(r) : r === 'lead' && x.kind === 'verse' ? sings || (table[r] !== undefined && heat >= table[r]!) : table[r] !== undefined && heat >= table[r]!))));
  }
  for (const r of set.roles) if (places.length && !places.some((x) => sure.get(x.id)!.has(r))) {
    const best = places.reduce((a, b) => (b.level >= a.level ? b : a));
    sure.get(best.id)!.add(r);
  }
  // A passage in which nobody plays would be a hole.
  for (const x of places) if (!sure.get(x.id)!.size) for (const r of set.roles.slice(0, 2)) sure.get(x.id)!.add(r);
  return (role, place) => sure.get(place.id)?.has(role) ?? false;
}

export function contextOf(project: Project, set: GenSettings, seed: number, sections: GenRecipe['sections']): Ctx {
  const style = STYLE[set.style], palette = paletteFor(set, seed), places = readPlaces(project, set, sections);
  return { project, set, style, mood: MOOD[set.mood], seed, places, plays: casting(set, style, places), memo: new Map(), comp: palette.comp ?? style.comp, shapes: palette.shapes ?? style.shapes ?? 0 };
}

/** Loudness of a struck note here, 1..127. */
export const touch = (ctx: Ctx, place: Place, base: number, more = 0) => Math.round(clamp(base * (0.8 + 0.28 * place.level) + ctx.mood.touch + more, 12, 124));

/**
 * The stretch of a section in which a part plays, in ticks, or null for all of it. Long sections grow: something
 * joins in the middle of them, and the first hook keeps something back for the ones that follow.
 */
export function entryOf(ctx: Ctx, role: Role, place: Place): [number, number] | null {
  const half = Math.floor(place.bars / 2) * place.bar, end = place.ticks;
  if (role === 'drums' || role === 'bass' || role === 'percussion' || role === 'transitions' || place.bars < 8) return null;
  if (place.kind === 'verse' && place.bars >= 16 && (role === 'pad' || role === 'arp' || role === 'counter')) return [half, end];
  if (place.kind === 'verse' && !place.nth && role === 'pad') return [half, end];
  if (isPeak(place.kind) && !place.nth && !place.last && (role === 'counter' || role === 'arp') && ctx.set.energy < 0.85) return [half, end];
  if (place.kind === 'intro' && role === 'pad') return [half, end];
  if (place.kind === 'outro' && (role === 'lead' || role === 'counter')) return [0, half];
  return null;
}
