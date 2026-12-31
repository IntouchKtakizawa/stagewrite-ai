// Teaches the noise reduction what the noise of a track is like. The track is rendered up to the effect, as an
// export would do it, and a passage of nothing but noise is looked for in that. Nothing is recorded or kept
// but the level of the noise in each band.
import { renderArrangement } from '../../audio/arrange';
import { learnNoise } from '../../audio/fx/kernels/denoise';
import { wholeLevels, withKeys } from '../../audio/mix';
import { renderPcm } from '../../audio/renderAudio';
import { tempoOf } from '../../music/tempo';
import { bounceSong, cleanLanes, findInsert, stripOf } from '../../state/mixer';
import type { Project } from '../../state/project';

const RATE = 48000, BLOCK = 1024;
/** Blocks in the passage that is looked for: half a second. */
const LONG = Math.round((0.5 * RATE) / BLOCK);
/** Quieter than this is the nothing between two recordings, and no noise. */
const NOTHING = 1e-5;
/** A passage must be this much quieter than the loud parts, and its own level no less even than this. */
const QUIETER = 10 ** (10 / 10), EVEN = 10 ** (12 / 10);

export interface Passage { from: number; to: number; /** Power, 1 for the loudest square wave. */ power: number }
/** Power of each block, and -1 for one with silence in it. */
function blocks(l: Float32Array, r: Float32Array): Float64Array {
  return Float64Array.from({ length: Math.floor(l.length / BLOCK) }, (_, b) => {
    let sum = 0;
    for (let part = 0; part < 4; part++) {
      let top = 0;
      for (let i = b * BLOCK + (part * BLOCK) / 4; i < b * BLOCK + ((part + 1) * BLOCK) / 4; i++) { sum += (l[i] * l[i] + r[i] * r[i]) / 2; top = Math.max(top, Math.abs(l[i]), Math.abs(r[i])); }
      if (top < NOTHING) return -1;
    }
    return sum / BLOCK;
  });
}
/** The quietest half second in which something sounds. Null when nothing there is much quieter than the rest. */
export function quietest(l: Float32Array, r: Float32Array): Passage | null {
  const power = blocks(l, r), sounding = power.filter((v) => v >= 0).sort();
  if (!sounding.length) return null;
  const loud = sounding[Math.floor(sounding.length * 0.95)];
  let best: Passage | null = null;
  for (let b = 0; b + LONG <= power.length; b++) {
    let sum = 0, low = Infinity, high = 0;
    for (let k = b; k < b + LONG; k++) { sum += power[k]; low = Math.min(low, power[k]); high = Math.max(high, power[k]); }
    // The end of a fade is quieter than any noise, and says nothing about it.
    if (low < 0 || high > low * EVEN) continue;
    if (!best || sum / LONG < best.power) best = { from: b * BLOCK, to: (b + LONG) * BLOCK, power: sum / LONG };
  }
  return best && best.power * QUIETER < loud ? best : null;
}
/** The longest part without a gap in it. */
export function sounding(l: Float32Array, r: Float32Array): Passage | null {
  const power = blocks(l, r);
  let best: Passage | null = null;
  for (let b = 0, from = 0, sum = 0; b <= power.length; b++) {
    if (b < power.length && power[b] >= 0) { sum += power[b]; continue; }
    if (b > from && (!best || (b - from) * BLOCK > best.to - best.from)) best = { from: from * BLOCK, to: b * BLOCK, power: sum / (b - from) };
    from = b + 1; sum = 0;
  }
  return best;
}

export interface Learned { params: Record<string, number>; /** Seconds into the song. */ at: number; /** Level of the noise, in dB. */ level: number }

/** `range` is a passage in ticks that holds nothing but noise. Without one the quietest passage is taken. Throws a sentence when there is none. */
export async function learnFrom(p: Project, insertId: string, range: { start: number; end: number } | null, o: { onProgress?: (share: number) => void; signal?: AbortSignal } = {}): Promise<Learned> {
  const at = findInsert(p, insertId);
  if (!at) throw new Error('The effect is gone.');
  // The effect itself stays in its place, switched off: what comes out is then what goes in.
  const upTo = stripOf(p, at.channel).inserts.slice(0, at.index + 1).map((i) => (i.id === insertId ? { ...i, on: false } : i));
  const song = cleanLanes(bounceSong({ ...p, strips: { ...p.strips, [at.channel]: { ...stripOf(p, at.channel), inserts: upTo } } }, at.channel));
  const arr = renderArrangement(song), whole = wholeLevels(p), silent = Object.fromEntries(Object.keys(whole).map((k) => [k, { gain: 0, pan: 0, silent: true }]));
  const mix = withKeys(song, { ...silent, [at.channel]: { gain: 1, pan: 0 } }, whole);
  const [l, r] = await renderPcm(arr, { bpm: p.bpm, humanize: p.playback.humanize, project: song, mix, sampleRate: RATE, bits: 24, tail: 0, ...(range && { range }), onProgress: o.onProgress, signal: o.signal });
  const found = range ? sounding(l, r) : quietest(l, r), params = found && learnNoise(l, r, RATE, found.from, found.to);
  if (!found || !params) throw new Error(range ? 'The loop holds too little sound of this track.' : 'No passage of this track is much quieter than the rest. Loop a place with nothing but noise, and learn again.');
  return { params, at: tempoOf(p).seconds(range?.start ?? 0) + found.from / RATE, level: 10 * Math.log10(found.power) };
}
