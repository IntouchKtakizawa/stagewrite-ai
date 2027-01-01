// How loud each part of a measured song is, so that a chorus that does not lift is easy to find.
import { layoutSong } from '../../audio/arrange';
import { gated, STEP_SECONDS } from '../../audio/fx/loudness';
import { tempoOf } from '../../music/tempo';
import type { Project } from '../../state/project';

export interface Part { name: string; /** In LUFS. -Infinity when nothing sounds. */ loudness: number }
/** Seconds that one of the readings covers. */
const BLOCK = 0.4;

/** Integrated loudness between two moments, from readings of 400 ms that begin a tenth of a second apart. */
export function loudnessBetween(momentary: Float32Array, from: number, to: number): number {
  const first = Math.ceil(from / STEP_SECONDS - 1e-6), last = Math.floor((to - BLOCK) / STEP_SECONDS + 1e-6);
  return gated(Float64Array.from(momentary.subarray(first, Math.max(first, last + 1)), (l) => 10 ** ((l + 0.691) / 10)));
}
export function partsOf(p: Project, momentary: Float32Array): Part[] {
  const tempo = tempoOf(p);
  return layoutSong(p).segments.map((s) => { const { name, repeat } = p.sections[s.sectionIndex]; return { name: repeat > 1 ? `${name} (${s.pass + 1})` : name, loudness: loudnessBetween(momentary, tempo.seconds(s.start), tempo.seconds(s.start + s.length)) }; });
}
