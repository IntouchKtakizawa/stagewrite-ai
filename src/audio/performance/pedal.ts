// A foot on the sustain pedal. It goes up when new harmony is struck and down again once the fingers have hold of
// it, so chords are joined and never mixed. Keys that were let go before the pedal went down are not caught by it.
import { gapsOf, harmony, onBeat, pedalWritten, rubs, untilAgain } from './hands';
import { barAt, bells, playOf, weightAt } from './human';
import type { Part, PerformedNote } from './types';

/** Seconds from the strike to the foot going up, and from there to it being down again. */
const UP = 0.03, DOWN = 0.11;
/** One time that the pedal is down. Seconds of the song. */
export interface Press { down: number; up: number; /** Tick of the strike it follows. */ from: number; /** It was worth pressing: short and running notes are left dry. */ wet: boolean }

/** When the pedal is pressed for these groups of notes, which have been timed already. `short`: for what is always struck short, such as bars, where a short note says nothing. */
export function presses(part: Part, groups: readonly PerformedNote[][], short = false): Press[] {
  const own = pedalWritten(part, part.notes), changes = harmony(part), gaps = gapsOf(part, groups), known = part.chords.length > 0;
  interface Lift { tick: number; group: number }
  const lifts: Lift[] = [];
  let c = 0, ringing: number[] = [], bass = -1, raised = true;
  const lift = (tick: number, group: number) => { if (lifts.at(-1)?.tick === tick) lifts.pop(); lifts.push({ tick, group }); ringing = []; raised = group < 0; };
  groups.forEach((g, i) => {
    const t = g[0].tick, next = groups[i + 1]?.[0].tick ?? Infinity, w = weightAt(part, t);
    // The harmony changed while nothing was struck: what rang on ends there.
    while (c < changes.length && changes[c] < t - 30) { lift(changes[c], -1); c++; }
    let fresh = raised || w === 1;
    if (c < changes.length && changes[c] <= t + 30) { fresh = true; c++; }
    // Struck early and held into the new harmony, a chord belongs to it already.
    else if (c < changes.length && changes[c] - t <= 240 && next > changes[c] + 30 && g.length > 1 && g.every((n) => n.tick + n.dur > changes[c])) { fresh = true; c++; }
    const low = g[0].pitch;
    if (!known && g.length > 1 && low < 55 && onBeat(part, t)) { if (bass >= 0 && low % 12 !== bass) fresh = true; bass = low % 12; }
    if (!fresh && onBeat(part, t) && g.some((n) => ringing.some((p) => rubs(p, n.pitch)))) fresh = true;
    if (fresh) lift(t, i);
    for (const n of g) ringing.push(n.pitch);
  });
  const last = part.segments.at(-1), end = last ? last.start + last.length : (groups.at(-1)?.[0].tick ?? 0) + 1920;
  const tail = groups.at(-1)?.[0].tick ?? 0;
  for (; c < changes.length; c++) if (changes[c] > tail) lift(changes[c], -1);
  const out: Press[] = [], time = (tick: number) => part.tempo.seconds(tick);
  const feel = lifts.map((l) => (l.group < 0 ? null : bells(part.chance(groups[l.group][0], 'foot')))).map((b) => (b ? [b(), b()] : [0, 0]));
  lifts.forEach((l, k) => {
    const g = groups[l.group], to = lifts[k + 1], first = g?.[0];
    if (!first || own(first.tick)) return;
    // Without a new strike it goes up where the harmony ends, and without one of those at the end of the bar.
    const { ts, at } = barAt(part, first.tick), bar = first.tick - at + (ts.num * 1920) / ts.den, begins = time(first.tick);
    const shifts = g.map((n) => playOf(n).shift), struck = to ? groups[to.group] : undefined;
    const upAt = to ? time(to.tick) : known ? time(end) : Math.min(time(end), Math.max(time(bar), begins + 1));
    const up = upAt + (struck ? Math.min(...struck.map((n) => playOf(n).shift)) : 0) + (to ? UP + feel[k + 1][0] * 0.01 : 0);
    const down = begins + Math.max(Math.min(...shifts) + DOWN + feel[k][1] * 0.025, Math.max(...shifts) + 0.03);
    if (up - down < 0.08) return;
    let keys = 0, room = 0, steps = 0, count = 0;
    for (let i = l.group; i < groups.length && !(to && groups[i][0].tick >= to.tick); i++) {
      const long = Math.max(...groups[i].map((n) => n.dur)) * part.tempo.spt(groups[i][0].tick);
      keys += Math.min(long, gaps[i], 1.5); room += Math.min(gaps[i], up - begins, 1.5); count++;
      if (i > l.group && groups[i].length === 1 && groups[i - 1].length === 1 && gaps[i - 1] < 0.26 && rubs(groups[i][0].pitch, groups[i - 1][0].pitch)) steps++;
    }
    // Chopped chords are meant to be short, and fast steps would run into each other.
    out.push({ down, up, from: first.tick, wet: short || !(keys < room * 0.42 && keys / count < 0.35) && steps < 2 });
  });
  return out;
}

/** Let the pedal hold what the keys let go. `depth` is how far it is pressed, 0..1. Returns the sounds of the foot, when `noise` is above 0. */
export function pedal(part: Part, groups: readonly PerformedNote[][], depth: number, { noise = 0, short = false } = {}): PerformedNote[] {
  for (const n of part.notes) if (n.held !== undefined) playOf(n).pedal = 1;
  if (depth <= 0 || !groups.some((g) => part.touch(g[0]) > 0)) return [];
  const all = presses(part, groups, short), feet = all.filter((x) => x.wet), again = untilAgain(groups), { tempo } = part;
  for (const g of groups) for (const n of g) {
    if (n.held !== undefined || !(part.touch(n) > 0)) continue;
    const play = playOf(n), begins = tempo.seconds(n.tick), ends = tempo.seconds(n.tick + n.dur) + play.shift;
    let lo = 0, hi = feet.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (feet[mid].down <= ends) lo = mid + 1; else hi = mid; }
    const foot = feet[lo - 1];
    if (!foot) continue;
    if (foot.up > begins + play.shift && ends >= foot.down) play.pedal = depth;
    if (ends >= foot.up) continue;
    const stop = Math.min(foot.up, begins + play.shift + (again.has(n) ? tempo.between(n.tick, n.tick + again.get(n)!) : Infinity));
    if (stop - ends < 0.01) continue;
    // Pressed half way, the dampers brush the strings: it holds for a while and then fades before the foot goes up.
    const till = depth > 0.95 ? stop : ends + (stop - ends) * depth;
    n.held = n.dur;
    n.dur = tempo.after(n.tick, till - play.shift - begins) - n.tick;
    if (stop - till > 0.25) play.release = stop - till;
  }
  if (noise <= 0 || !part.info) return [];
  const like = groups[0][0], out: PerformedNote[] = [], last = part.segments.at(-1), end = last ? last.start + last.length : Infinity;
  const step = (at: number, kind: 'pedal-down' | 'pedal-up', from: number) => {
    const tick = Math.round(tempo.tick(at)), base = { ...like, tick: from, touch: undefined, held: undefined };
    if (tick < end) out.push({ tick, dur: 240, pitch: 60, vel: Math.min(1, 0.55 * noise * (1 + part.lean(base, kind) * 0.3)), channel: part.channel, instrument: like.instrument, play: { shift: 0, rr: 0, noise: kind } });
  };
  for (const f of feet) { step(f.down, 'pedal-down', f.from); step(f.up, 'pedal-up', f.from); }
  return out;
}
