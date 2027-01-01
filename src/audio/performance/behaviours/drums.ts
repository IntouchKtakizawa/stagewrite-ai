// A drummer with two hands and two feet, or a machine that is only leaned on a little. The kick and the snare carry
// the feel, the hi-hat keeps the time, and nothing is added that four limbs could not play.
import { PPQ, STEP_TICKS, barTicks } from '../../../music/timing';
import { firstAt, segmentAt } from '../../arrange';
import { DRUM_KEYS } from '../../library/assign';
import { byStick, depthAt, isCymbal, kindOf, rolls, shapeRolls, type Kind } from '../hits';
import { barAt, gather, heed, humanise, playOf, weightAt } from '../human';
import { countAcross, has, nudge, scale, toward } from '../lines';
import { EARLIEST, type Behaviour, type Part, type PerformedNote } from '../types';

/** Seconds that each limb strays at most. The hi-hat is the clock. */
const STRAY: Readonly<Record<Kind, number>> = { kick: 0.004, snare: 0.0045, hat: 0.002, foot: 0.003, open: 0.0025, ride: 0.0025, tom: 0.005, crash: 0.004, other: 0.004 };
/** Strokes closer than this, in seconds, are shared by both hands. */
const SINGLE = 0.17;
const same = (a: number, b: number) => Math.abs(a - b) <= 6;

/** The keys of a recorded kit for what the band only calls by name. Toms go from high to low through each fill. */
function giveKeys(part: Part, notes: readonly PerformedNote[]): void {
  let fill: PerformedNote[] = [], bar = -1;
  const close = () => { const keys = DRUM_KEYS.tom; fill.forEach((n, i) => { n.pitch = fill.length < 2 ? keys[1] : keys[Math.round((i * (keys.length - 1)) / (fill.length - 1))]; }); fill = []; };
  for (const n of notes) {
    if (!n.drum) continue;
    if (n.drum !== 'tom') { n.pitch = DRUM_KEYS[n.drum][0]; continue; }
    const now = barAt(part, n.tick).bar;
    if (fill.length && (now !== bar || n.tick - fill.at(-1)!.tick > PPQ * 1.5)) close();
    bar = now; fill.push(n);
  }
  close();
}

/** Which hand plays what. Fast strokes alternate; slow ones go to the hand that is used to them. */
function giveHands(part: Part, hits: readonly PerformedNote[][]): Set<PerformedNote> {
  const weak = new Set<PerformedNote>();
  let last = -Infinity, right = false;
  for (const g of hits) {
    const close = part.tempo.between(Math.max(0, last), g[0].tick) < SINGLE && last >= 0;
    if (g.length > 1) {
      // Right on the cymbal, left on the drum.
      const lead = g.find((n) => isCymbal(kindOf(n))) ?? g[0];
      for (const n of g) playOf(n).stroke ??= n === lead ? 'down' : 'up';
      right = true;
    } else {
      const n = g[0], k = kindOf(n);
      right = n.touch?.stroke ? n.touch.stroke === 'down' : close ? !right : k !== 'snare';
      playOf(n).stroke = right ? 'down' : 'up';
      if (!right && close) weak.add(n);
    }
    last = g[0].tick;
  }
  return weak;
}

/** Runs over the drums with nothing else in the hands. One that is longer than a bar is a groove and not a fill. */
function fills(part: Part, hits: readonly PerformedNote[][]): PerformedNote[][] {
  const out: PerformedNote[][] = [], borders = new Set(part.segments.map((s) => s.start));
  let run: PerformedNote[][] = [];
  const close = () => { if (run.length > 2 && run.at(-1)![0].tick - run[0][0].tick <= barTicks(barAt(part, run[0][0].tick).ts) && (run.length > 4 || run.some((g) => g.some((n) => kindOf(n) === 'tom')))) out.push(run.map((g) => g[0])); run = []; };
  for (const g of hits) {
    const drums = g.every((n) => { const k = kindOf(n); return k === 'snare' || k === 'tom'; });
    if (!drums || borders.has(g[0].tick) || run.length && g[0].tick - run.at(-1)![0].tick > PPQ * 0.6) close();
    if (drums) run.push(g);
  }
  close();
  return out;
}

/** Quiet strokes of the left hand around the backbeat, always at the same places of a bar, now and then left out. */
function ghosts(part: Part, hits: readonly PerformedNote[][], amount: number): PerformedNote[] {
  const out: PerformedNote[] = [], taken = new Set<number>(), firsts = hits.map((g) => g[0]), clock = firsts.filter((n) => isCymbal(kindOf(n))), late = Math.round(part.swing * STEP_TICKS * 0.66), sections = { segments: [...part.segments] };
  const near = (list: readonly PerformedNote[], tick: number, by: number, fits: (n: PerformedNote) => boolean) => { for (let i = firstAt(list, tick - by); i < list.length && list[i].tick <= tick + by; i++) if (fits(list[i])) return true; return false; };
  for (const g of hits) for (const n of g) {
    const touch = Math.min(1, part.touch(n));
    if (kindOf(n) !== 'snare' || n.vel < 0.5 || touch <= 0.05 || weightAt(part, n.tick) < 0.5) continue;
    const { ts, at } = barAt(part, n.tick), steps = barTicks(ts) / STEP_TICKS, seg = segmentAt(sections, n.tick), from = Math.round(at / STEP_TICKS);
    // Nearest to the eye of a drummer: after the backbeat, then before it, then right up against it.
    for (const [away, needs] of [[3, 0], [-3, 0.3], [-1, 0.65]] as const) {
      const step = from + away, odd = Math.abs(step % 2) === 1, tick = n.tick - at + step * STEP_TICKS + (odd ? late : 0);
      if (amount <= needs || step < 0 || step >= steps || taken.has(tick) || seg && (tick < seg.start || tick >= seg.start + seg.length)) continue;
      const apart = part.tempo.after(tick, 0.075) - tick, i = firstAt(clock, tick - 6), here = clock[i], before = clock[i - 1];
      // Both hands are on the cymbal when it goes fast, or one of them is on a drum just now.
      if (here && before && part.tempo.between(before.tick, here.tick) < 0.13) continue;
      if (near(firsts, tick, apart, (x) => !isCymbal(kindOf(x))) || hits[firstAt(firsts, tick - 6)]?.some((x) => same(x.tick, tick) && !isCymbal(kindOf(x)))) continue;
      const ghost: PerformedNote = { ...n, tick, vel: n.vel, touch: undefined, play: { shift: 0, rr: 0, stroke: 'up', ...(has(part, 'ghost') ? { art: 'ghost' as const } : {}) } };
      if (part.chance(ghost, 'ghost') > 0.6 + 0.4 * amount) continue;
      ghost.vel = (0.13 + 0.09 * amount + 0.05 * part.chance(ghost, 'ghostly')) * touch;
      taken.add(tick); out.push(ghost);
    }
  }
  return out;
}

/** A short stroke of the other hand just before a strong snare, where that hand has nothing else to do. */
function flams(part: Part, hits: readonly PerformedNote[][], amount: number): PerformedNote[] {
  const out: PerformedNote[] = [];
  hits.forEach((g, i) => {
    const n = g[0], play = playOf(n), touch = Math.min(1, part.touch(n)), before = hits[i - 1]?.[0];
    if (g.length > 1 || kindOf(n) !== 'snare' || n.vel < 0.6 || touch <= 0.05 || before && part.tempo.between(before.tick, n.tick) < 0.12 || part.chance(n, 'flam') >= amount) return;
    const shift = Math.max(-EARLIEST, play.shift - 0.022 - 0.01 * part.chance(n, 'flammed'));
    if (play.shift - shift < 0.014) return;
    out.push({ ...n, vel: n.vel * 0.38 * touch, touch: undefined, play: { ...play, shift, stroke: play.stroke === 'up' ? 'down' : 'up' } });
  });
  return out;
}

export const drums: Behaviour = {
  id: 'drums',
  params: [
    { id: 'sticks', name: 'Played with', min: 0, max: 1, def: 0, unit: '', step: 1, options: ['Sticks', 'Brushes'], group: 'Hands' },
    { id: 'hats', name: 'Hi-hat accents', min: 0, max: 200, def: 100, unit: '%', group: 'Hands' },
    { id: 'breathe', name: 'Hi-hat and ride breathe', min: 0, max: 200, def: 100, unit: '%', group: 'Hands' },
    { id: 'ghost', name: 'Ghost notes', min: 0, max: 100, def: 0, unit: '%', group: 'Hands' },
    { id: 'flam', name: 'Flams', min: 0, max: 100, def: 0, unit: '%', group: 'Hands' },
    { id: 'fill', name: 'Fills build', min: 0, max: 200, def: 100, unit: '%', group: 'Hands' },
    { id: 'roll', name: 'Rolls fall or rise', min: -100, max: 100, def: 0, unit: '%', group: 'Hands' },
    { id: 'snare', name: 'Snare ahead or behind', min: -15, max: 30, def: 5, unit: 'ms', group: 'Pocket' },
    { id: 'kick', name: 'Kick ahead or behind', min: -15, max: 30, def: 0, unit: 'ms', group: 'Pocket' },
  ],
  presets: [
    { id: 'drums-tight', name: 'Tight studio kit', about: 'In time with the click, even and clear.', params: { human: 60, tight: 85, snare: 2, hats: 80, breathe: 60 } },
    { id: 'drums-room', name: 'Live room', about: 'A drummer playing with the band: wide dynamics, some ghost notes and a flam now and then.', params: { human: 125, accent: 130, hats: 120, breathe: 140, ghost: 35, flam: 25, fill: 140, tight: 40 } },
    { id: 'drums-neosoul', name: 'Neo-soul, late', about: 'The snare drags behind a steady hi-hat, with many ghost notes.', params: { human: 120, snare: 20, kick: 7, ghost: 75, hats: 130, tight: 25, swing: 15 } },
    { id: 'drums-indie', name: 'Indie', about: 'Straight and eager, hit firmly, with loose edges.', params: { human: 120, snare: -2, kick: -3, hats: 70, accent: 120, flam: 35, fill: 130, tight: 35 } },
    { id: 'drums-pocket', name: 'Hip-hop pocket', about: 'The kick leans back, the hi-hat swings a little, and ghost notes fill the gaps.', params: { snare: 9, kick: 8, swing: 22, ghost: 45, hats: 110, breathe: 60, tight: 60 } },
    { id: 'drums-brushes', name: 'Soft brushes', about: 'Quiet and round, for ballads. Kits without recorded brushes play their soft strokes.', params: { sticks: 1, accent: 70, hats: 80, ghost: 40, fill: 70, snare: 7, tight: 40 } },
  ],
  perform(part) {
    heed(part.notes);
    const p = part.params, byHand = !!part.info || part.notes.some((n) => n.drum), notes = part.notes.filter((n) => n.vel > 0).sort((a, b) => a.tick - b.tick);
    if (part.info) giveKeys(part, notes);
    // Pads are a machine: what moves a drummer a lot moves them a little.
    const feel = byHand ? 1 : 0.35, much = (n: PerformedNote) => Math.min(1.5, part.touch(n)) * feel;
    const written = gather(notes.filter((n) => byStick(kindOf(n)))), extra = p.ghost > 0 ? ghosts(part, written, p.ghost / 100) : [];
    const all = extra.length ? [...notes, ...extra].sort((a, b) => a.tick - b.tick) : notes, hits = extra.length ? gather(all.filter((n) => byStick(kindOf(n)))) : written, ghostly = new Set(extra);
    const weak = giveHands(part, hits), runs = fills(part, hits), long = p.roll ? rolls(part, all) : [];

    for (const n of all) {
      const t = much(n), play = playOf(n), k = kindOf(n);
      // Written at full strength there would be no room for an accent, so the top comes down a little.
      if (n.vel > 0.84) n.vel = 0.84 + (n.vel - 0.84) * (1 - 0.5 * Math.min(1, t) * Math.min(1, p.velocity / 100));
      if (!n.touch?.art && !play.art && t > 0 && p.articulation > 0 && k === 'snare' && n.vel < 0.26 * (p.articulation / 100) && has(part, 'ghost')) play.art = 'ghost';
      if (p.sticks === 1 && k !== 'kick' && k !== 'foot' && !n.touch?.art) { if (has(part, 'brush')) play.art = 'brush'; else if (part.info) play.layer = n.vel * 0.55; if (!has(part, 'brush')) n.vel = toward(n.vel, n.vel * 0.7, t); }
    }
    humanise({ ...part, notes: all, params: { ...p, groove: p.groove * feel, velocity: p.velocity * feel, accent: p.accent * (byHand ? 1 : 0.6) } }, { stray: 0, arch: 0, lengths: 0, uneven: 0.07, stress: 0.12 }, { spread: false });

    // ---------- where each limb falls, and the hi-hat ----------
    const loose = 1.5 - (p.tight / 50) * 0.8, drifts = new Map<number, number>(), even = evenHats(part, all);
    for (const n of all) {
      const t = much(n), k = kindOf(n), { at, bar, ts } = barAt(part, n.tick);
      if (!t) continue;
      let drift = drifts.get(bar);
      if (drift === undefined) drifts.set(bar, drift = part.lean({ ...n, tick: n.tick - at, pitch: 0, drum: undefined }, 'drift'));
      const place = k === 'snare' && !ghostly.has(n) ? p.snare : k === 'kick' ? p.kick : 0;
      nudge(n, ((drift * 0.0035 + part.lean(n, 'limb') * STRAY[k]) * (p.timing / 100) * loose + place / 1000) * t);
      if (k === 'hat' || k === 'ride') {
        // What the writer has shaped already is shaped less.
        const own = k === 'ride' ? 0.6 : even.has(bar) ? 1 : 0.5, depth = [0, 0.16, 0.3][depthAt(part, n.tick)] * (p.hats / 100) * own;
        const turn = (bar % 2 + at / barTicks(ts)) / 2, breath = 0.07 * (p.breathe / 100) * (p.phrase / 100) * (1 + Math.cos(2 * Math.PI * turn + 0.6));
        scale(n, Math.max(0.3, 1 - depth * t) * Math.max(0.5, 1 - breath * t));
      }
      if (weak.has(n) && byHand) scale(n, 1 - 0.07 * t);
    }
    for (const run of runs) run.forEach((n, i) => { const x = i / (run.length - 1); scale(n, 1 - 0.3 * (p.fill / 100) * (1 - x) * much(n)); });
    shapeRolls(part, long, p.roll / 100);
    if (p.flam > 0) all.push(...flams(part, hits, p.flam / 100));
    countAcross(part, all);
    return all;
  },
};

/** Bars whose hi-hat is written with no more than two loudnesses, as from a machine. */
function evenHats(part: Part, notes: readonly PerformedNote[]): Set<number> {
  const seen = new Map<number, Set<number>>();
  for (const n of notes) if (kindOf(n) === 'hat') { const { bar } = barAt(part, n.tick), s = seen.get(bar); if (s) s.add(n.vel); else seen.set(bar, new Set([n.vel])); }
  return new Set([...seen].filter(([, v]) => v.size < 3).map(([bar]) => bar));
}
