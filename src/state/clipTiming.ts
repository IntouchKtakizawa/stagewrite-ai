// Moving moments inside a recording: timing markers, fitting hits to the beat, the tempo of the song, and
// cutting out silence. Times called "heard" are seconds of the processed sound, after stretching.
import { tempoOf } from '../music/tempo';
import { warpLegs, type Timing } from '../audio/clips/buffers';
import { fitFades } from './clips';
import { DAW_LIMITS, MIN_CLIP_SECONDS, type AudioClip, type Character, type WarpPoint } from './daw';
import type { Project } from './project';
import { uid } from '../music/theory';

/** Two markers may not come closer than this, in seconds of the file: less cannot be stretched cleanly. */
export const MARKER_GAP = 0.03;

/** The second of the file that is heard at a second of the processed sound. */
export function fileTime(seconds: number, c: Timing, heard: number): number {
  const legs = warpLegs(seconds, c), l = legs.find((x) => heard <= x.end) ?? legs[legs.length - 1];
  return Math.min(seconds, l.from + ((heard - l.at) / Math.max(1e-9, l.end - l.at)) * (l.to - l.from));
}
/** Where a second of the file is heard. */
export function heardTime(seconds: number, c: Timing, file: number): number {
  // Drums have gaps between their slices, so a marker belongs to the slice that begins there, or ends there when they play backwards.
  const legs = warpLegs(seconds, c), l = (c.reverse || c.character !== 'drums' ? legs.find((x) => file <= x.to + 1e-9) : legs.findLast((x) => x.from <= file + 1e-9)) ?? legs[legs.length - 1];
  return l.at + (Math.max(0, Math.min(l.to, file) - l.from) / Math.max(1e-9, l.to - l.from)) * (l.end - l.at);
}

/** Markers in order, none too close to the one before it. */
function tidy(warp: readonly WarpPoint[], seconds: number): WarpPoint[] {
  const out: WarpPoint[] = [];
  let src = 0, dst = 0;
  for (const w of [...warp].sort((a, b) => a.src - b.src)) {
    if (w.src - src < MARKER_GAP || w.dst - dst < MARKER_GAP || (seconds - w.src < MARKER_GAP && seconds - w.src > 1e-6)) continue;
    out.push(w); src = w.src; dst = w.dst;
  }
  return out.slice(0, DAW_LIMITS.warp);
}
const change = (p: Project, id: string, f: (c: AudioClip) => AudioClip): Project => {
  const at = p.clips.findIndex((c) => c.id === id);
  if (at < 0) return p;
  const next = f(p.clips[at]);
  return next === p.clips[at] ? p : { ...p, clips: p.clips.map((c, i) => (i === at ? next : c)) };
};

/** Hold the moment at `heard` where it is, so the sound around it can be moved. */
export const addMarker = (p: Project, id: string, seconds: number, heard: number): Project => change(p, id, (c) => {
  const warp = tidy([...c.warp, { src: fileTime(seconds, c, heard), dst: heard / c.stretch }], seconds);
  return warp.length === c.warp.length ? c : { ...c, warp };
});
/** Move a marker, and what it holds, to another time. It cannot pass its neighbours. */
export const moveMarker = (p: Project, id: string, index: number, heard: number): Project => change(p, id, (c) => {
  if (!c.warp[index]) return c;
  const least = (c.warp[index - 1]?.dst ?? 0) + MARKER_GAP, most = (c.warp[index + 1]?.dst ?? Infinity) - MARKER_GAP;
  return { ...c, warp: c.warp.map((w, i) => (i === index ? { ...w, dst: Math.min(most, Math.max(least, heard / c.stretch)) } : w)) };
});
export const removeMarker = (p: Project, id: string, index: number): Project => change(p, id, (c) => (c.warp[index] ? { ...c, warp: c.warp.filter((_, i) => i !== index) } : c));
/** Take all markers away. The same part of the file stays in the clip. */
export const clearMarkers = (p: Project, id: string, seconds: number): Project => change(p, id, (c) => {
  if (!c.warp.length) return c;
  const plain = { ...c, warp: [] }, from = fileTime(seconds, c, c.offset) * c.stretch, whole = c.loopLength || c.length, to = fileTime(seconds, c, c.offset + whole) * c.stretch;
  const length = Math.max(MIN_CLIP_SECONDS, to - from);
  return fitFades({ ...plain, offset: from, length: c.loopLength ? c.length : length, loopLength: c.loopLength ? length : 0 });
});

/** A moment that is heard at `at` and is to be heard at `goes`. */
export interface Move { at: number; goes: number }
/**
 * Bring moments of a clip to other places. Times are heard ones, in order. The beginning and end of the clip
 * stay, so it still fits where it is. A moment that would come too near another is left out.
 */
function carry(c: AudioClip, seconds: number, moves: readonly Move[]): AudioClip {
  const long = c.loopLength || c.length, from = c.offset, to = c.offset + long, gap = MARKER_GAP * c.stretch;
  const hold = (heard: number, goes = heard): WarpPoint => ({ src: fileTime(seconds, c, heard), dst: goes / c.stretch });
  const warp: WarpPoint[] = from > MARKER_GAP ? [hold(from)] : [];
  let last = from;
  for (const { at, goes } of moves) {
    if (at - from < gap || to - at < gap || goes - last < gap || to - goes < gap) continue;
    warp.push(hold(at, goes)); last = goes;
  }
  if (last === from) return c;
  warp.push(hold(to));
  return { ...c, warp: tidy(warp, seconds) };
}
export const carryClip = (p: Project, id: string, seconds: number, moves: readonly Move[]): Project => change(p, id, (c) => carry(c, seconds, moves));

/** Where hits of a clip go on the grid, in heard times. */
function toGrid(p: Project, c: AudioClip, hits: readonly number[], grid: number, strength: number): Move[] {
  const tempo = tempoOf(p);
  return [...hits].sort((a, b) => a - b).map((at) => {
    const line = Math.round(tempo.after(c.start, at - c.offset) / grid) * grid;
    return { at, goes: at + strength * (tempo.between(c.start, line) - (at - c.offset)) };
  });
}
/** Move each hit towards the nearest line of the grid. `hits` are heard times, `grid` is in ticks, and `strength` 1 goes all the way. */
export const quantiseClip = (p: Project, id: string, seconds: number, hits: readonly number[], grid: number, strength = 1): Project => change(p, id, (c) => carry(c, seconds, toGrid(p, c, hits, grid, strength)));

/**
 * Fit several recordings of one performance to the beat together. The hits of `guide` say where to cut, and every
 * other clip is cut at the same moments of the song and moved by the same amounts, so microphones of one drum
 * kit stay in step with each other. All of them are sliced: stretching each on its own would pull them apart.
 */
export function quantiseTogether(p: Project, ids: readonly string[], guide: string, secondsOf: (asset: string) => number, hits: readonly number[], grid: number, strength = 1): Project {
  const lead = p.clips.find((c) => c.id === guide), tempo = tempoOf(p);
  if (!lead) return p;
  const moves: Move[] = [];
  // Which hits have room is decided once, or one microphone could move while another stays.
  for (const m of toGrid(p, lead, hits, grid, strength)) if (!moves.length || (m.goes - moves[moves.length - 1].goes >= MARKER_GAP * 1.5 && m.at - moves[moves.length - 1].at >= MARKER_GAP * 1.5)) moves.push(m);
  return ids.reduce((x, id) => change(x, id, (c) => {
    const by = tempo.between(c.start, lead.start) - lead.offset + c.offset, seconds = secondsOf(c.asset);
    if (c.loopLength || !seconds) return c;
    const next = carry(c, seconds, moves.map((m) => ({ at: m.at + by, goes: m.goes + by })));
    return next === c ? c : { ...next, character: 'drums' };
  }), p);
}

/** Say what stretching has to keep. Drums need something to cut at, so their hits become markers, which leaves everything in its place. */
export function setCharacter(p: Project, id: string, seconds: number, character: Character | undefined, hits: readonly number[] = []): Project {
  return change(p, id, (c) => {
    const { character: was, ...rest } = c;
    if (was === character) return c;
    const warp = character === 'drums' ? tidy([...c.warp, ...hits.map((heard) => ({ src: fileTime(seconds, c, heard), dst: heard / c.stretch }))], seconds) : c.warp;
    return character ? { ...rest, warp, character } : rest;
  });
}

/** Play a sound that was made at `bpm` at the tempo the song has where the clip begins. The pitch stays. */
export const speedForTempo = (p: Project, c: Pick<AudioClip, 'start'>, bpm: number) => Math.min(4, Math.max(0.25, bpm / tempoOf(p).bpmAt(c.start)));

/** Keep only the parts of a clip that make sound, each as a clip of its own. `regions` are heard times. */
export function cutSilence(p: Project, id: string, regions: readonly { start: number; end: number }[]): { project: Project; ids: string[] } {
  const c = p.clips.find((x) => x.id === id), tempo = tempoOf(p);
  if (!c || c.loopLength) return { project: p, ids: [] };
  const end = c.offset + c.length, FADE = 0.005;
  const pieces = regions.map((r) => ({ from: Math.max(c.offset, r.start), to: Math.min(end, r.end) })).filter((r) => r.to - r.from >= MIN_CLIP_SECONDS);
  const whole = pieces.length === 1 && pieces[0].from - c.offset < 0.001 && end - pieces[0].to < 0.001;
  if (!pieces.length || whole || p.clips.length - 1 + pieces.length > DAW_LIMITS.clips) return { project: p, ids: [] };
  const made = pieces.map((r, i) => fitFades({
    ...c, id: i ? uid() + uid() : c.id, start: Math.round(tempo.after(c.start, r.from - c.offset)), offset: r.from, length: r.to - r.from,
    fadeIn: r.from === c.offset ? c.fadeIn : FADE, fadeOut: r.to === end ? c.fadeOut : FADE,
  }));
  return { project: { ...p, clips: p.clips.flatMap((x) => (x.id === id ? made : [x])) }, ids: made.map((x) => x.id) };
}
