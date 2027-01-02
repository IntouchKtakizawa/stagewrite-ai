// Drums and percussion, written as steps so that the drum sequencer can edit them. Each style has its own
// grooves of two bars. Energy decides which of the optional strokes sound, variation how often a bar leaves the
// groove, and the last bar of a section leads into the next one.
import type { Pad } from '../../state/schema';
import type { Step } from '../../state/daw';
import { choose, clamp, isPeak, rand, S, touch, type Ctx, type Place } from './place';
import type { StyleId } from './types';

/** One stroke, `at` in sixteenths from the start of its bar. */
export interface Stroke extends Step { note: number }

const KICK = 36, KICK2 = 35, RIM = 37, SNARE = 38, CLAP = 39, SNARE2 = 40, HAT = 42, OPEN = 46, CRASH = 49, RIDE = 51, TOMS = [48, 45, 43, 41];
/** A second closed hat. Three strokes in the time of two sixteenths do not fit on one lane. */
export const HAT2 = 44;

type Fill = 'stop' | 'snare' | 'toms' | 'claps' | 'hats' | 'kicks';
interface Groove {
  /** Two bars each. X loud, x normal, o only with energy, - soft, ~ soft and only with energy. */
  kick: readonly string[];
  /** For the strongest passages, when they differ. */
  peak?: readonly string[];
  hat: readonly string[];
  open: readonly string[];
  /** Soft strokes of the snare around the backbeat. */
  ghost: readonly string[];
  back: readonly number[];
  /** Rolls of the hat in a bar, when variation is at its highest. */
  rolls: number;
  fills: readonly Fill[];
  /** Drums go in and out one after the other at both ends of the song. */
  club?: boolean;
}

const NONE = ['................ ................'];
const FOUR = ['X...X...X...X... X...X...X...X...'];
const GROOVES: Record<Exclude<StyleId, 'melodicrap'>, Groove> = {
  neosoul: {
    kick: ['X......x..x..... X.o...x...x..o..', 'X..x......x..... X......x..x...o.', 'X.....x...x..... ..x....x..x.....'],
    hat: ['x.-.x.-~x.-.x.-. x.-.x.-.x.-~x.-.', 'x.-.x.-.x.-.x.~- x.-~x.-.x.-.x.-.'], open: ['..............o. ................', ...NONE], ghost: ['.......~.~...... ......~..~....~.', '.........~....~. .......~.~......', '.......~........ .........~......'], back: [SNARE], rolls: 0, fills: ['snare', 'kicks', 'hats', 'stop'],
  },
  altrnb: {
    kick: ['X.........x..... X......x........', 'X.....x......... X.........x..o..', 'X..x............ X......x..x.....'],
    hat: ['x...x...x...x... x...x...x...x.-.', 'x.-.x.-.x.-.x.-. x.-.x.-.x.--x.-.'], open: ['................ ......o.........', ...NONE], ghost: NONE, back: [SNARE, CLAP], rolls: 0.8, fills: ['stop', 'stop', 'hats'],
  },
  indie: {
    kick: ['X.......X.x..... X.....x.X.......', 'X.....x.X....... X.....x.X.x..o..', 'X.......x.x..... X..x....x.x.....'], peak: ['X.....x.X.x..... X.....x.X.x..o..', 'X.x...x.X....... X.x...x.X.x.....'],
    hat: ['x.-.x.-.x.-.x.-. x.-.x.-.x.-.x.-.', 'x...x...x...x... x...x...x...x.-.'], open: ['................ ..............o.', ...NONE], ghost: ['.........~...... .......~.~......', ...NONE], back: [SNARE], rolls: 0, fills: ['toms', 'snare', 'toms', 'stop'],
  },
  pop: {
    kick: ['X.......X....... X.......X.x.....', 'X.....x.X....... X.....x.X.....o.', 'X..x....X....... X..x....X.x.....'], peak: ['X.....x.X.x..... X.....x.X.x...o.', ...FOUR],
    hat: ['x.-.x.-.x.-.x.-. x.-.x.-.x.-.x.-.', 'x-.-x-.-x-.-x-.- x-.-x-.-x-.-x-.-'], open: ['..............o. ................', ...NONE], ghost: NONE, back: [SNARE, CLAP], rolls: 0.2, fills: ['stop', 'snare', 'claps', 'toms'],
  },
  cinematic: {
    kick: ['X............... X.........x.....', 'X.....x......... X.....x...x.....', 'X...........x... X.......x...x...'], peak: ['X.....x...x..... X.....x...x.x.x.', 'X...x...x...x... X...x...x.x.x.x.'],
    hat: NONE, open: NONE, ghost: NONE, back: [SNARE], rolls: 0, fills: ['toms', 'toms', 'stop'],
  },

  rap: {
    kick: ['X.....x...x..... X.....x.o.x..o..', 'X..x....o.x..... X..x......x...o.', 'X.x.......x..o.. X.x....o..x.....'],
    hat: ['x.-.x.-.x.-.x.-. x.-.x.-.x.-.x.-~', 'x.-.x.--x.-.x.-. x.-.x.--x.-.x.--'], open: ['................ ..............o.', ...NONE], ghost: NONE, back: [SNARE, CLAP], rolls: 1.2, fills: ['stop', 'snare', 'hats', 'kicks'],
  },
  trap: {
    kick: ['X.........x..... X.....o...x..o..', 'X.....x......... X..o......x.....', 'X..x......x..... X......o..x...o.', 'X......x..o..... X.x.......x.....'],
    hat: ['x.-.x.-.x.-.x.-. x.-.x.-.x.-.x.-.', 'x.-.x-x.x.-.x.-. x.-.x.-.x-x.x.-.', 'x-.-x.-.x.-.x-.- x.-.x.-.x.-.x.-.'], open: ['................ ..............o.', '..........o..... ................', ...NONE], ghost: NONE, back: [SNARE, CLAP], rolls: 2.6, fills: ['stop', 'hats', 'snare', 'hats'],
  },
  drill: {
    kick: ['X.....x......... ..x...x...o.....', 'X..x......x..... ......x...x..o..', 'X.....x...x..... ..o...x.........'],
    hat: ['x..-..x.-..x..-. x..-..x...-.x..-', 'x..x..-.x..x..-. -..x..x..-.x..x.', 'x..-..x.x..-..x. .-..x..x..-..x..'], open: ['..............o. ................', ...NONE], ghost: NONE, back: [SNARE, CLAP], rolls: 2, fills: ['stop', 'hats', 'kicks'],
  },
  freestyle: {
    kick: ['X......x..x..... X......x..x.....', 'X.....x...x..... X.....x...x..o..'], hat: ['x.-.x.-.x.-.x.-. x.-.x.-.x.-.x.-.', 'x.--x.-.x.--x.-. x.--x.-.x.--x.-.'], open: NONE, ghost: ['.......~........ .......~.....~..'], back: [SNARE], rolls: 0.3, fills: ['stop', 'snare'],
  },
  boombap: {
    kick: ['X......x..x..... X.o....x..x..o..', 'X.x....x..x..... X......x..x.....', 'X..x......x....o X..x...o..x.....', 'X......o.xx..... X..o......x..x..'],
    hat: ['x.-.x.-.x.-.x.-. x.-.x.--x.-.x.-.', 'x.-~x.-.x.-~x.-. x.-~x.-.x.-.x.-~'], open: ['..............o. ................', '......o......... ..............o.', ...NONE], ghost: ['.......~.~...... .......~.~.....~', '.........~....~. .......~........'], back: [SNARE], rolls: 0.2, fills: ['stop', 'snare', 'kicks', 'snare'],
  },
  hiphop: {
    kick: ['X..x...x..x..... X..x......x..o..', 'X.....xx..x..... X.o...x...x.....', 'X.x...x...o..x.. X.x.......x.....'],
    hat: ['x--~x--~x--~x--~ x--~x--~x--~x---', 'x.-.x.--x.-.x.-. x.--x.-.x.--x.-.'], open: ['......o......... ..............o.', ...NONE], ghost: ['.......-.~....~. .......-.~......', '..~....-........ .......-.~....~.'], back: [SNARE, CLAP], rolls: 0.5, fills: ['snare', 'kicks', 'toms', 'stop'],
  },
  lofi: {
    kick: ['X......x..x..... X.........x..o..', 'X.........x..... X......o..x.....', 'X..o......x..... X..x......x.....'],
    hat: ['x.-.x.-.x.-.x.-. x.-.x.-.x.-.x...', '-.x.-.x.-.x.-.x. -.x.-.x.-.x.-.x~'], open: NONE, ghost: ['.........~...... .......~......~.', ...NONE], back: [SNARE], rolls: 0, fills: ['stop', 'snare', 'stop'],
  },
  edm: {
    kick: ['X.......X....... X.......X.....o.', 'X.....x...x..... X.....x...x.....'], peak: FOUR,
    hat: ['..x...x...x...x. ..x...x...x...x.', 'x-x-x-x-x-x-x-x- x-x-x-x-x-x-x-x-'], open: ['..o...o...o...o. ..o...o...o...o.'], ghost: NONE, back: [CLAP, SNARE], rolls: 0.4, fills: ['toms', 'claps', 'stop'], club: true,
  },
  house: {
    kick: FOUR, hat: ['x-.-x-.-x-.-x-.- x-.-x-.-x-.-x-.-', '-~.~-~.~-~.~-~.~ -~.~-~.~-~.~-~x~', 'x..-x..-x..-x..- x..-x..-x..-x-.-'], open: ['..x...x...x...x. ..x...x...x...x.'], ghost: ['.......~......~. .......~.~......', '...............~ .......~.......~'], back: [CLAP], rolls: 0, fills: ['stop', 'claps', 'kicks', 'snare'], club: true,
  },
  techno: {
    kick: FOUR, hat: ['-~x~-~x~-~x~-~x~ -~x~-~x~-~x~-~x~', '..x-..x-..x-..x- ..x-..x-..x-..x-', '--x---x---x---x- --x---x---x---x-'], open: ['..o...o...o...o. ..o...o...o...o.', '..........o..... ..........o.....'], ghost: ['...-......~..... ...-......~..-..', '......~......~.. ......~.........'], back: [CLAP], rolls: 0, fills: ['stop', 'kicks', 'claps'], club: true,
  },
  electropop: {
    kick: ['X.....x.X....... X.....x.X.....o.', 'X.......X.x..... X.......X.x..o..'], peak: [...FOUR, 'X.....x.X.x..... X.....x.X.x.....'],
    hat: ['x.-.x.-.x.-.x.-. x.-.x.-.x.-.x.-.', 'x-~-x-~-x-~-x-~- x-~-x-~-x-~-x-~-'], open: ['..............o. ..............o.', '..o...o...o...o. ..o...o...o...o.'], ghost: NONE, back: [SNARE, CLAP], rolls: 0.3, fills: ['toms', 'claps', 'snare', 'stop'],
  },
  synthwave: {
    kick: ['X.......X....... X.......X.....o.', 'X.....o.X....... X.......X.x.....'], peak: ['X.......X.x..... X.......X.x...o.', ...FOUR],
    hat: ['x.-.x.-.x.-.x.-. x.-.x.-.x.-.x.-.', 'x-~-x-~-x-~-x-~- x-~-x-~-x-~-x-~-'], open: ['..............o. ..............o.', ...NONE], ghost: NONE, back: [SNARE], rolls: 0, fills: ['toms', 'toms', 'snare', 'stop'],
  },
  rnb: {
    kick: ['X......x..o..... X..x......x.....', 'X..o...x........ X......x..x..o..', 'X.....x........x ..x...o...x.....'],
    hat: ['x.-.x.--x.-.x.-. x.-.x.-.x.--x.-.', 'x-.-x.-.x-.-x.-. x-.-x.-.x.-.x--.'], open: ['................ ......o.........', ...NONE], ghost: ['.......~........ .........~....~.', ...NONE], back: [SNARE, CLAP], rolls: 1.2, fills: ['stop', 'hats', 'snare'],
  },
  experimental: {
    kick: ['X....x....x..o.. ..x....X....o...', 'X..x.....x..X... ...o..X..x......', 'X......x......o. .....x......X...'],
    hat: ['x..x..x..x..x..x ..x..x..x..x..x.', 'x....-x....-x... .-x....-x....-x.', 'x.-..x.-..x.-..x .-..x.-..x.-..x.'], open: ['.......o........ ...........o....', ...NONE], ghost: ['...~....~......~ .......~...~....', '.....-......~... ...-......~.....'], back: [SNARE], rolls: 1.5, fills: ['hats', 'toms', 'stop', 'kicks'],
  },
};

const LOUD: Record<string, number> = { X: 118, x: 102, o: 94, '-': 64, '~': 50 };
const bars2 = (x: string) => x.replaceAll(' ', '');

/** Strokes of one bar of a two-bar line. Optional ones sound when the passage is strong enough for their place. */
function read(line: string, bar: number, note: number, level: number, seed: number): Stroke[] {
  const row = bars2(line), out: Stroke[] = [];
  for (let at = 0; at < 16; at++) {
    const c = row[(bar % 2) * 16 + at], want = c === 'o' || c === '~';
    if (c === '.' || (want && rand(seed, 'maybe', note, bar % 2, at)() > level * 1.15 - 0.15)) continue;
    out.push({ note, at, vel: LOUD[c], prob: 1 });
  }
  return out;
}

/** A tone for a kit that lacks the one that was meant. */
const INSTEAD: Record<number, readonly number[]> = { [KICK2]: [KICK], [KICK]: [KICK2], [SNARE]: [SNARE2, CLAP, RIM], [CLAP]: [SNARE2, SNARE, RIM], [RIM]: [SNARE2, SNARE], [HAT]: [HAT2, 70, 54, RIDE], [OPEN]: [HAT, RIDE, 54], [CRASH]: [57, 52, 55], [RIDE]: [HAT], 48: [45, 47, 43, SNARE], 45: [47, 43, 48, SNARE], 43: [41, 45, SNARE], 41: [43, KICK] };
const fit = (pads: ReadonlySet<number>, note: number): number | null => (pads.has(note) ? note : INSTEAD[note]?.find((n) => pads.has(n)) ?? null);

const padsOf = (pads: readonly Pad[] | undefined) => new Set((pads ?? []).map((p) => p.note));
/** Shared between the strokes, so that two on one step become the louder one. */
function tidy(strokes: Stroke[], pads: ReadonlySet<number>, steps: number): Stroke[] {
  const seen = new Map<string, Stroke>();
  for (const s of strokes) {
    const note = fit(pads, s.note);
    if (note === null || s.at < 0 || s.at >= steps) continue;
    const id = `${note}|${s.at}`, was = seen.get(id);
    if (!was || was.vel < s.vel) seen.set(id, { ...s, note });
  }
  return [...seen.values()].sort((a, b) => a.at - b.at || a.note - b.note);
}

// ---------- rolls of the hi-hat ----------

/** Two sixteenths as four thirty-seconds or as three strokes, getting louder or softer. */
function roll(at: number, triplet: boolean, up: boolean, peak: number): Stroke[] {
  const v = (k: number, n: number) => Math.round(peak * (up ? 0.55 + (0.45 * k) / (n - 1) : 1 - (0.45 * k) / (n - 1)));
  if (triplet) return [{ note: HAT, at, vel: v(0, 3), prob: 1 }, { note: HAT, at: at + 1, vel: v(1, 3), prob: 1, shift: -40 }, { note: HAT2, at: at + 1, vel: v(2, 3), prob: 1, shift: 40 }];
  return [0, 1].map((k) => ({ note: HAT, at: at + k, vel: v(k, 2), prob: 1, roll: 2, ramp: up ? 1 : -1 } satisfies Stroke));
}

function withRolls(hats: Stroke[], ctx: Ctx, pads: ReadonlySet<number>, groove: Groove, bar: number, level: number, seed: number): Stroke[] {
  const r = rand(seed, 'rolls', bar), wanted = groove.rolls * ctx.set.drumVariation * (0.6 + level * 0.6), count = Math.floor(wanted) + (r() < wanted % 1 ? 1 : 0);
  const places = [14, 6, 10, 2, 12, 4].filter((at) => at !== 14 || bar % 2 === 1 || r() < 0.6), out = [...hats];
  for (let i = 0; i < count && places.length; i++) {
    const at = places.splice(Math.floor(r() * Math.min(3, places.length)), 1)[0];
    const fast = roll(at, r() < (ctx.set.style === 'drill' ? 0.8 : 0.5) && ctx.set.swing < 0.08 && pads.has(HAT2), r() < 0.7, 100);
    out.splice(0, out.length, ...out.filter((s) => s.at !== at && s.at !== at + 1), ...fast);
  }
  return out;
}

// ---------- the end of a section ----------

function fill(kind: Fill, strokes: Stroke[], strength: number, seed: number): Stroke[] {
  const r = rand(seed, 'fill'), long = strength > 0.55 ? 8 : 4, from = 16 - long;
  const isKick = (s: Stroke) => s.note === KICK || s.note === KICK2, before = strokes.filter((s) => s.at < from);
  const run = (notes: readonly number[], low: number, high: number, gap: number) => Array.from({ length: Math.ceil(long / gap) }, (_, i) => ({ note: notes[Math.min(notes.length - 1, Math.floor((i * gap * notes.length) / long))], at: from + i * gap, vel: Math.round(low + ((high - low) * i * gap) / long), prob: 1 }));
  switch (kind) {
    case 'stop': return strokes.filter((s) => s.at < from || (!isKick(s) && s.at < 14));
    case 'kicks': return [...strokes.filter((s) => s.at < from || !isKick(s)), ...[13, 14].filter(() => r() < 0.5 + strength / 2).map((at) => ({ note: KICK, at, vel: 100, prob: 1 }))];
    case 'snare': return [...before, ...run([SNARE], 62, 112, strength > 0.75 ? 1 : 2), { note: SNARE, at: 15, vel: 108, prob: 1 }];
    case 'claps': return [...before, ...run([CLAP], 70, 112, 2), { note: CLAP, at: 15, vel: 104, prob: 1 }];
    case 'toms': return [...before.filter((s) => s.note !== OPEN), ...run(TOMS, 96, 116, strength > 0.4 ? 1 : 2)];
    case 'hats': return [...strokes.filter((s) => s.at < from || (!isKick(s) && s.note !== HAT && s.note !== HAT2 && s.note !== OPEN)), ...Array.from({ length: long }, (_, i): Stroke => ({ note: HAT, at: from + i, vel: Math.round(56 + (54 * i) / long), prob: 1, ...(i >= long - 4 && strength > 0.3 ? { roll: 2 } : {}) }))];
  }
}

// ---------- whole sections ----------

/** The snare comes twice as often with every quarter of the build, and then everything stops for a beat. */
function buildBar(place: Place, b: number, kick: Stroke[], snare: number): Stroke[] {
  const q = Math.min(3, Math.floor((b / place.bars) * 4)), gap = [4, 2, 1, 1][q], final = b === place.bars - 1, out: Stroke[] = [];
  for (let at = 0; at < (final ? 12 : 16); at += gap) {
    const way = (b * 16 + at) / (place.bars * 16);
    out.push({ note: SNARE, at, vel: Math.round((36 + 46 * way * (0.75 + place.level * 0.25)) * (q === 3 ? 0.85 : 1) * snare), prob: 1, ...(q === 3 && (final || at >= 8) ? { roll: 2 } : {}) });
  }
  // The kick leaves before the end, so that it is missed by the time it comes back.
  if (q < 3) out.push(...kick);
  if (!final) out.push(...[2, 6, 10, 14].map((at) => ({ note: HAT, at, vel: 62 + q * 5, prob: 1 })));
  return out;
}

/** Every bar of the drums in a section. */
export function drumBars(ctx: Ctx, place: Place, seed: number, kit: readonly Pad[] | undefined): Stroke[][] {
  const { set, style } = ctx, g: Groove = GROOVES[set.style === 'melodicrap' ? 'trap' : set.style], pads = padsOf(kit), steps = place.bar / S, v = set.drumVariation, peak = isPeak(place.kind);
  const pickLine = (list: readonly string[], what: string) => choose(list, seed, what);
  const kicks = peak && g.peak ? g.peak : g.kick, kick = pickLine(kicks, peak && g.peak ? 'peak' : 'kick'), other = pickLine(kicks, `other${Math.min(2, place.nth)}`);
  const hat = pickLine(g.hat, 'hat'), open = pickLine(g.open, 'open'), ghost = pickLine(g.ghost, 'ghost');
  const quiet = place.kind === 'intro' || place.kind === 'outro' || place.kind === 'bridge' || place.kind === 'breakdown';
  const low = ctx.plays('bass', place) && (style.bass === 'boom' || style.bass === 'slide') ? KICK2 : KICK;
  const again = Math.min(2, place.nth), out: Stroke[][] = [];
  for (let b = 0; b < place.bars; b++) {
    const r = rand(seed, 'bar', place.kind, again, b % 8), late = b >= 8 ? 0.08 : 0, level = clamp(place.level + late);
    const final = b === place.bars - 1 && place.next !== undefined, mid = b % 8 === 7 && !final;
    // Out of every four bars, the last leaves the groove first, and the second one only in lively songs.
    const away = b % 4 === 3 ? r() < v * 0.95 : b % 4 === 1 && r() < (v - 0.45) * 0.9;
    let feet = read(away ? other : kick, b, low, level, seed);
    if (away && r() < v && !style.plays.drop) feet = [...feet, { note: low, at: choose([6, 7, 11, 14, 15], seed, 'extra', b % 8, again), vel: 88, prob: 1 }];
    if (set.style === 'house' || set.style === 'techno' || set.style === 'edm') if (away && v > 0.5) feet = [...feet, { note: low, at: choose([11, 14, 15], seed, 'push', b % 8), vel: 84, prob: 1 }];
    if (place.kind === 'build') { out.push(tidy(buildBar(place, b, g.club ? read(FOUR[0], b, low, level, seed) : feet, ({ techno: 0.55, house: 0.65 } as Partial<Record<StyleId, number>>)[set.style] ?? 0.9), pads, steps)); continue; }
    const back = style.backbeat.filter((x) => Math.floor(x / 16) === b % 2).flatMap((x) => g.back.filter((_, i) => i === 0 || level > 0.62).map((note, i): Stroke => ({ note, at: x % 16, vel: (i ? 84 : 110) + (peak ? 6 : 0), prob: 1 })));
    let hats = read(hat, b, HAT, level, seed);
    // Strong passages also fill the gaps between the strokes of the hat.
    if (peak && level > 0.75 && set.style !== 'drill' && set.style !== 'experimental' && set.style !== 'cinematic') hats = [...hats, ...Array.from({ length: 16 }, (_, at): Stroke => ({ note: HAT, at, vel: 48, prob: 1 })).filter((s) => rand(seed, 'busy', s.at)() < (level - 0.6) * 1.3 && !hats.some((h) => h.at === s.at))];
    if (g.rolls) hats = withRolls(hats, ctx, pads, g, v > 0.55 ? b % 8 : b % 4, level, seed + again);
    const wide = read(open, b, OPEN, peak ? level : level - 0.2, seed), soft = read(ghost, b, set.style === 'house' || set.style === 'techno' ? RIM : SNARE, level * (0.5 + set.complexity), seed);
    let bar = [...feet, ...back, ...hats.filter((h) => !wide.some((o) => o.at === h.at)), ...wide, ...soft];
    if (quiet) {
      // The drums arrive and leave a few at a time. Elsewhere they play half of the kit.
      const way = place.kind === 'outro' ? 1 - b / place.bars : (b + 1) / place.bars;
      if (g.club && (place.kind === 'intro' || place.kind === 'outro')) bar = [...feet, ...(way > 0.3 ? hats : []), ...(way > 0.55 ? [...wide, ...soft] : []), ...(way > 0.8 ? back : [])];
      else if (place.kind === 'intro' || place.kind === 'breakdown') bar = [...hats, ...(way > 0.6 ? back.slice(0, 1).map((s) => ({ ...s, note: RIM, vel: 78 })) : [])];
      else if (place.kind === 'outro') bar = [...(way > 0.5 ? feet : []), ...hats, ...(way > 0.25 ? back.slice(0, 1) : [])];
      else bar = [...feet.filter((s) => s.at === 0), ...back.slice(0, 1).map((s) => ({ ...s, note: RIM })), ...read(hat, b, RIDE, level, seed).filter((s) => s.at % 4 === 0)];
    }
    if (final) bar = fill(choose(g.fills, seed, 'end', place.kind, again), bar, isPeak(place.next) ? Math.max(v, 0.2) : v * 0.7, seed + b);
    else if (mid && v > 0.4) bar = fill(choose(g.fills, seed, 'mid', place.kind, again), bar, (v - 0.3) * 0.7, seed + b);
    if (b === 0 && (peak || (place.kind === 'verse' && place.nth > 0)) && !padsTransitions(ctx)) bar = [...bar, { note: CRASH, at: 0, vel: peak ? 104 : 84, prob: 1 }];
    const shift = (s: Stroke) => (g.back.includes(s.note) ? style.late.snare : s.note === HAT || s.note === HAT2 || s.note === OPEN ? style.late.hat : 0) + (s.shift ?? 0);
    out.push(tidy(bar.map((s) => { const by = shift(s), { shift: _old, ...rest } = s; return { ...rest, vel: touch(ctx, place, s.vel), ...(by ? { shift: by } : {}) }; }), pads, steps));
  }
  return out;
}

/** Whether another part of the song already has the cymbals. */
const padsTransitions = (ctx: Ctx) => ctx.set.roles.includes('transitions') && ctx.style.sounds.transitions.startsWith('kit-');

// ---------- percussion ----------

const SHAKEN = [70, 69, 54, 82, HAT], STRUCK = [63, 64, 62, 60, 61, 66, 65, 47, 45, 43, 41], BRIGHT = [75, 76, 56, 67, 68, 77, 37, 81, 80, 53];
/** Styles whose beat leaves room for hand drums. Elsewhere a shaker and a few bright strokes are enough. */
const HANDS = new Set<StyleId>(['house', 'edm', 'techno', 'freestyle', 'hiphop', 'electropop', 'experimental']);
const SHAKE = ['x-x-x-x-x-x-x-x- x-x-x-x-x-x-x-x-', '-.x.-.x.-.x.-.x. -.x.-.x.-.x.-.x.', '--x---x---x---x- --x---x---x---x-'];
const STRIKE = ['...x..x....x..x. ...x..x...x..x..', 'x..x..x...x.x... x..x..x...x.x.o.', '......x-......x- ...o..x-....x.x-', '..x....x..x..... ..x....x..x.o.o.'];
const SPARK = ['..........x..... ..x.............', '...x............ ...........x..x.', '......x......... ......x..x......'];
const HALF_SPARK = ['x..x..x...x.x... x..x..x...x.x...', '..............x. .......x........'];

export function percussionBars(ctx: Ctx, place: Place, seed: number, kit: readonly Pad[] | undefined): Stroke[][] {
  const pads = padsOf(kit), steps = place.bar / S, { style, set } = ctx, first = (list: readonly number[], skip = 0) => list.filter((n) => pads.has(n))[skip];
  // A kit without shakers lends what it has.
  const any = [...pads].filter((n) => ![KICK, KICK2, SNARE, CRASH, 57, OPEN].includes(n)), shaker = first(SHAKEN) ?? any[0] ?? [...pads][0], drum = first(STRUCK) ?? any[1] ?? any[0], bright = choose(BRIGHT.filter((n) => pads.has(n)).concat(any.slice(-1)), seed, 'bright');
  const hands = HANDS.has(set.style), shake = choose(hands ? SHAKE : SHAKE.slice(1), seed, 'shake'), strike = choose(STRIKE, seed, 'strike'), reply = choose(STRIKE.filter((x) => x !== strike), seed, 'reply'), second = first(STRUCK, 1), spark = choose(style.plays.drop || set.style === 'experimental' ? [...SPARK, ...HALF_SPARK] : SPARK, seed, 'spark'), again = Math.min(2, place.nth);
  return Array.from({ length: place.bars }, (_, b) => {
    const level = place.level, two = [b % 2], out: Stroke[] = [];
    const way = place.kind === 'outro' ? 1 - b / place.bars : place.kind === 'intro' ? (b + 1) / place.bars : 1;
    if (shaker !== undefined) out.push(...read(shake, two[0], shaker, level, seed).map((s) => ({ ...s, vel: s.vel - 14 })));
    if (hands && drum !== undefined && (level > 0.55 || again) && way > 0.5) {
      const strokes = read(strike, two[0], drum, level, seed);
      out.push(...strokes, ...(second === undefined ? [] : read(reply, two[0], second, level - 0.1, seed).filter((s) => !strokes.some((x) => Math.abs(x.at - s.at) < 1)).map((s) => ({ ...s, vel: s.vel - 18 }))));
    }
    if (bright !== undefined && set.complexity + again * 0.1 > 0.3 && way > 0.7) out.push(...read(spark, two[0], bright, level, seed).map((s) => ({ ...s, vel: s.vel - 22 })));
    const end = b === place.bars - 1 && place.next !== undefined && set.drumVariation > 0.25 ? out.filter((s) => s.at < 12) : out;
    return tidy(end.map((s) => ({ ...s, vel: touch(ctx, place, s.vel) })), pads, steps);
  });
}

// ---------- where the kick falls ----------

const KICKS = [KICK, KICK2];
/** Sixteenths of a section on which the kick sounds, from the drums as they are in the song now. */
export function kicksIn(ctx: Ctx, place: Place, track: string | undefined): number[] {
  if (track === undefined) return drumBars(ctx, { ...place, kind: place.kind === 'build' ? 'verse' : place.kind }, ctx.seed, ['36', '35', '38', '42', '39'].map((n) => ({ note: Number(n) }) as Pad)).flatMap((bar, b) => bar.filter((s) => KICKS.includes(s.note)).map((s) => s.at + (b * place.bar) / S));
  const { blocks, patterns } = ctx.project, from = place.starts[0] ?? 0, out = new Set<number>();
  for (const k of blocks) if (k.trackId === track && k.start < from + place.ticks && k.start + k.length > from) {
    const p = patterns.find((x) => x.id === k.patternId);
    if (!p) continue;
    const grid = p.grid ?? S, round = p.steps * grid;
    for (const lane of p.lanes) if (KICKS.includes(lane.note)) for (const s of lane.steps) for (let at = s.at * grid - (k.lead ?? 0); at < k.length; at += round) {
      const t = k.start + at - from;
      if (at >= 0 && t >= 0 && t < place.ticks) out.add(Math.round(t / S));
    }
  }
  for (const n of ctx.project.sections.find((s) => s.id === place.id)?.notes[track] ?? []) if (KICKS.includes(n.pitch)) out.add(Math.round(n.start / S));
  return [...out].sort((a, b) => a - b);
}
