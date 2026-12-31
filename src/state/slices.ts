// Cutting a sound into pieces and laying the pieces on pads. The pads are the only record of the cuts: a cut is wherever
// a pad starts or ends, so what is drawn, what is played and what is saved can never disagree. Positions are shares of the sound, 0..1.
import { barTicks, PPQ, type TimeSignature } from '../music/timing';
import { uid } from '../music/theory';
import { DAW_LIMITS, PAD_DEFAULTS, type Pad, type PadsPatch, type Pattern, type SoundRef } from './daw';

export interface Slice { start: number; end: number }

/** The first pad's MIDI note. Notes end at 127, so there is room for 92 pads. */
export const PAD_BASE = 36;
export const MAX_PADS = 128 - PAD_BASE;
/** Pads shown at once. */
export const BANK = 16;
/** Closer than this, two positions are the same cut. */
const SAME = 1e-6;
const same = (a: number, b: number) => Math.abs(a - b) < SAME;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

// ---------- ways to cut ----------

/** Pieces between cuts, from `start` to `end`. Cuts nearer than `least` to the one before, or to the end, are left out. */
export function slicesFromCuts(cuts: readonly number[], { start = 0, end = 1, least = 0 }: { start?: number; end?: number; least?: number } = {}): Slice[] {
  const at = [start];
  for (const c of [...cuts].sort((a, b) => a - b)) if (c - at.at(-1)! >= Math.max(least, SAME) && end - c >= Math.max(least, SAME)) at.push(c);
  return at.map((s, i) => ({ start: s, end: at[i + 1] ?? end }));
}

export function equalSlices(parts: number): Slice[] {
  const n = Math.max(1, Math.round(parts));
  return Array.from({ length: n }, (_, i) => ({ start: i / n, end: (i + 1) / n }));
}

/** One piece for every so many beats, from the first beat on. What comes before the first beat is left out. */
export function beatSlices(seconds: number, bpm: number, firstBeat: number, beats: number): Slice[] {
  const step = (60 / bpm) * beats;
  if (!(seconds > 0) || !(bpm > 0) || !(step > 0)) return [];
  const first = clamp(firstBeat, 0, seconds), cuts: number[] = [];
  for (let i = 1; first + i * step < seconds; i++) cuts.push((first + i * step) / seconds);
  // A crumb at the end belongs to the piece before it.
  return slicesFromCuts(cuts, { start: first / seconds, least: (step * 0.1) / seconds });
}

/** From each attack to the next. The first piece starts at the first attack, so silence before it is not on a pad. */
export function attackSlices(attacks: readonly { at: number }[], least = 0): Slice[] {
  if (!attacks.length) return [];
  return slicesFromCuts(attacks.slice(1).map((a) => a.at), { start: attacks[0].at, least });
}

// ---------- pads ----------

export const newPad = (note: number, sound: SoundRef, name: string, slice: Slice = { start: 0, end: 1 }): Pad => ({ ...PAD_DEFAULTS, note, name, sound, start: slice.start, end: slice.end });

/** Pads from the first note up. What does not fit is counted, so the user can be told. */
export function padsFromSlices(sound: SoundRef, name: string, slices: readonly Slice[]): { patch: PadsPatch; left: number } {
  const pads = slices.slice(0, MAX_PADS).map((s, i) => newPad(PAD_BASE + i, sound, `Slice ${i + 1}`, s));
  return { patch: { type: 'pads', name: name.slice(0, 60), pads }, left: Math.max(0, slices.length - MAX_PADS) };
}

/** The lowest note without a pad, from the first pad up, or null when all are taken. */
export function freeNote(patch: PadsPatch): number | null {
  const used = new Set(patch.pads.map((p) => p.note));
  for (let n = PAD_BASE; n < 128; n++) if (!used.has(n)) return n;
  return null;
}

export const withPad = (patch: PadsPatch, note: number, change: Partial<Pad>): PadsPatch => ({ ...patch, pads: patch.pads.map((p) => (p.note === note ? { ...p, ...change, note } : p)) });
/** Put a pad on its note, instead of any pad that is there. */
export const putPad = (patch: PadsPatch, pad: Pad): PadsPatch => ({ ...patch, pads: [...patch.pads.filter((p) => p.note !== pad.note), pad].sort((a, b) => a.note - b.note) });
export const dropPad = (patch: PadsPatch, note: number): PadsPatch => ({ ...patch, pads: patch.pads.filter((p) => p.note !== note) });

/** Every bank that holds a pad, and the first. A pad outside the usual notes has a bank too. */
export function banksOf(patch: PadsPatch): number[] {
  const banks = new Set([0]);
  for (const p of patch.pads) banks.add(Math.floor((p.note - PAD_BASE) / BANK));
  return [...banks].sort((a, b) => a - b);
}
export const bankNotes = (bank: number): number[] => Array.from({ length: BANK }, (_, i) => PAD_BASE + bank * BANK + i).filter((n) => n >= 0 && n < 128);

// ---------- markers ----------

/** A place where a pad starts, ends, or both. */
export interface Marker { at: number; starts: number[]; ends: number[] }

export function markersOf(patch: PadsPatch, sound: SoundRef): Marker[] {
  const out: Marker[] = [];
  const mark = (at: number) => { let m = out.find((x) => same(x.at, at)); if (!m) out.push(m = { at, starts: [], ends: [] }); return m; };
  for (const p of patch.pads) if (p.sound === sound) { mark(p.start).starts.push(p.note); mark(p.end).ends.push(p.note); }
  return out.sort((a, b) => a.at - b.at);
}

/**
 * Move a cut. Every pad that starts or ends there follows, so two neighbours stay joined. It stops before the
 * next cut on either side, and no pad becomes shorter than `least`.
 */
export function moveMarker(patch: PadsPatch, sound: SoundRef, at: number, to: number, least: number): PadsPatch {
  const all = markersOf(patch, sound), i = all.findIndex((m) => same(m.at, at));
  if (i < 0) return patch;
  const lo = i ? all[i - 1].at + least : 0, hi = i < all.length - 1 ? all[i + 1].at - least : 1;
  if (lo > hi) return patch;
  const next = clamp(to, lo, hi);
  return { ...patch, pads: patch.pads.map((p) => (p.sound !== sound ? p : same(p.start, at) ? { ...p, start: next } : same(p.end, at) ? { ...p, end: next } : p)) };
}

/**
 * Cut at a place. The pad there is shortened and the rest goes on a new pad with the same settings, on a free note,
 * so the notes that are already written keep playing what they played. In a gap, the new pad fills it up to the next cut.
 */
export function addMarker(patch: PadsPatch, sound: SoundRef, at: number, least: number): { patch: PadsPatch; note: number } | 'full' | 'close' {
  if (at < 0 || at > 1 || markersOf(patch, sound).some((m) => Math.abs(m.at - at) < least - SAME)) return 'close';
  const note = freeNote(patch);
  if (note === null) return 'full';
  const name = `Slice ${patch.pads.length + 1}`;
  const inside = patch.pads.find((p) => p.sound === sound && p.start < at - SAME && p.end > at + SAME);
  if (inside) return { note, patch: putPad(withPad(patch, inside.note, { end: at }), { ...inside, note, name, start: at }) };
  const next = markersOf(patch, sound).find((m) => m.at > at + SAME)?.at ?? 1;
  if (next - at < least) return 'close';
  return { note, patch: putPad(patch, newPad(note, sound, name, { start: at, end: next })) };
}

/** Take a cut away. The pad before it grows over the pad after it, which goes. A cut with a pad on one side only takes that pad with it. */
export function removeMarker(patch: PadsPatch, sound: SoundRef, at: number): PadsPatch {
  const m = markersOf(patch, sound).find((x) => same(x.at, at));
  if (!m) return patch;
  const after = patch.pads.find((p) => m.starts.includes(p.note));
  if (m.ends.length && after) return { ...patch, pads: patch.pads.filter((p) => !m.starts.includes(p.note)).map((p) => (m.ends.includes(p.note) ? { ...p, end: after.end } : p)) };
  if (m.starts.length) return { ...patch, pads: patch.pads.filter((p) => !m.starts.includes(p.note)) };
  return patch;
}

// ---------- a piece as sound ----------

/** What a pad plays, as samples: its part of the sound with its pitch, gain, direction, tone and fades. Its place left to right is not included. */
export function renderSlice(channels: readonly Float32Array[], rate: number, pad: Pick<Pad, 'start' | 'end' | 'pitch' | 'gain' | 'reverse' | 'attack' | 'release' | 'tone'>): Float32Array<ArrayBuffer>[] {
  const whole = channels[0]?.length ?? 0, from = Math.round(pad.start * whole), to = Math.max(from, Math.round(pad.end * whole));
  const speed = 2 ** (pad.pitch / 12), length = Math.max(0, Math.floor((to - from) / speed));
  const attack = Math.min(length, Math.round(pad.attack * rate)), release = Math.min(length, Math.round(pad.release * rate));
  return channels.map((x) => {
    const out = new Float32Array(length), get = (i: number) => (i < from || i >= to ? 0 : x[i]);
    for (let n = 0; n < length; n++) {
      const step = n * speed, at = pad.reverse ? to - 1 - step : from + step, i = Math.floor(at), f = at - i;
      let v = get(i);
      if (f > 1e-9) {
        // A curve through the four samples around the place.
        const a = get(i - 1), b = v, c = get(i + 1), d = get(i + 2);
        v = b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
      }
      const fade = Math.min(1, attack ? n / attack : 1, release ? (length - n) / release : 1);
      out[n] = v * fade * pad.gain;
    }
    if (pad.tone < Math.min(19999, rate / 2)) {
      // The usual second order low-pass filter, without a bump.
      const w = (2 * Math.PI * pad.tone) / rate, cos = Math.cos(w), q = Math.sin(w) * Math.SQRT1_2, a0 = 1 + q, b1 = (1 - cos) / a0, b0 = b1 / 2, a1 = (-2 * cos) / a0, a2 = (1 - q) / a0;
      let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
      for (let n = 0; n < length; n++) { const v = out[n], y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; out[n] = y; }
    }
    return out;
  });
}

// ---------- the pattern that replays the cuts ----------

/** A beat that was estimated at half or double the tempo is the same beat. The one nearest to the song is meant. */
export function nearTempo(bpm: number, song: number): number {
  while (bpm * Math.SQRT2 < song) bpm *= 2;
  while (bpm > song * Math.SQRT2) bpm /= 2;
  return bpm;
}

/**
 * Patterns that play the pads of a cut sound one after the other as they come in it, so that it sounds as
 * it did. `bpm` is the tempo of the sound, or that of the song where it is not known: it then plays as fast
 * as it was recorded. What lies beside a step is moved there exactly. A long sound takes several patterns,
 * each of whole bars.
 */
export function chopPatterns(name: string, pads: readonly Pick<Pad, 'note' | 'start'>[], seconds: number, bpm: number, ts: TimeSignature): Pattern[] {
  if (pads.length < 2 || !(seconds > 0) || !(bpm > 0)) return [];
  const rate = (bpm / 60) * PPQ, bar = barTicks(ts), long = seconds * rate, grid = [120, 60, 240, 480].find((g) => bar % g === 0 && bar / g <= DAW_LIMITS.steps) ?? 120;
  const hits = pads.map((p) => ({ note: p.note, tick: Math.round(p.start * long) })), last = Math.max(...hits.map((h) => h.tick));
  // Less than a bar goes round after its own number of beats.
  const short = Math.max(1, Math.round(long / PPQ)) * PPQ, whole = long < bar * 0.75 && last < short && short < bar ? short : Math.max(1, Math.round(long / bar), Math.ceil((last + 1) / bar)) * bar;
  const one = Math.max(1, Math.floor((DAW_LIMITS.steps * grid) / bar)) * bar, out: Pattern[] = [];
  for (let from = 0; from < whole; from += one) {
    const length = Math.min(one, whole - from), steps = length / grid;
    const lanes = hits.filter((h) => h.tick >= from && h.tick < from + length).map(({ note, tick }) => {
      const at = Math.min(steps - 1, Math.round((tick - from) / grid)), shift = tick - from - at * grid;
      return { note, steps: [{ at, vel: 127, prob: 1, ...(shift ? { shift } : {}) }] };
    }).sort((a, b) => a.note - b.note);
    out.push({ id: uid() + uid(), name: name.slice(0, 36) || 'Beat', steps, ...(grid === 120 ? {} : { grid }), swing: 0, humanize: 0, lanes });
  }
  return out;
}
