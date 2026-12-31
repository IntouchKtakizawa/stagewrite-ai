// Moving moments inside a recording: timing markers, fitting hits to the beat, the tempo of the song, and
// cutting out silence. Times called "heard" are seconds of the processed sound, after stretching.
import { tempoOf } from '../music/tempo';
import { warpLegs } from '../audio/clips/buffers';
import { fitFades } from './clips';
import { DAW_LIMITS, MIN_CLIP_SECONDS, type AudioClip, type WarpPoint } from './daw';
import type { Project } from './project';
import { uid } from '../music/theory';

type Timing = Pick<AudioClip, 'stretch' | 'warp'>;
/** Two markers may not come closer than this, in seconds of the file: less cannot be stretched cleanly. */
export const MARKER_GAP = 0.03;

/** The second of the file that is heard at a second of the processed sound. */
export function fileTime(seconds: number, c: Timing, heard: number): number {
  const legs = warpLegs(seconds, c), l = legs.find((x) => heard <= x.end) ?? legs[legs.length - 1];
  return Math.min(seconds, l.from + ((heard - l.at) / Math.max(1e-9, l.end - l.at)) * (l.to - l.from));
}
/** Where a second of the file is heard. */
export function heardTime(seconds: number, c: Timing, file: number): number {
  const legs = warpLegs(seconds, c), l = legs.find((x) => file <= x.to) ?? legs[legs.length - 1];
  return l.at + ((file - l.from) / Math.max(1e-9, l.to - l.from)) * (l.end - l.at);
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

/**
 * Move each hit towards the nearest line of the grid. `hits` are heard times, `grid` is in ticks, and
 * `strength` 1 goes all the way. The beginning and end of the clip stay, so it still fits where it is.
 */
export const quantiseClip = (p: Project, id: string, seconds: number, hits: readonly number[], grid: number, strength = 1): Project => change(p, id, (c) => {
  const tempo = tempoOf(p), long = c.loopLength || c.length, from = c.offset, to = c.offset + long;
  const hold = (heard: number, goes = heard): WarpPoint => ({ src: fileTime(seconds, c, heard), dst: goes / c.stretch });
  const warp: WarpPoint[] = from > MARKER_GAP ? [hold(from)] : [];
  let last = from;
  for (const h of [...hits].sort((a, b) => a - b)) {
    if (h - from < MARKER_GAP * c.stretch || to - h < MARKER_GAP * c.stretch) continue;
    const tick = tempo.after(c.start, h - from), line = Math.round(tick / grid) * grid;
    const goes = h + strength * (tempo.between(c.start, line) - (h - from));
    if (goes - last < MARKER_GAP * c.stretch || to - goes < MARKER_GAP * c.stretch) continue;
    warp.push(hold(h, goes)); last = goes;
  }
  if (last === from) return c;
  warp.push(hold(to));
  return { ...c, warp: tidy(warp, seconds) };
});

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
