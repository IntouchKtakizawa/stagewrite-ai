// How a sound is brought to the tempo and key of the song, and where in the running song it comes in.
import { barAt, nextBar, type Metres } from '../../music/metre';
import type { TempoMap } from '../../music/tempo';
import type { ModeId } from '../../music/theory';
import { PPQ } from '../../music/timing';
import { nearTempo } from '../../state/slices';

export interface Key { tonic: number; mode: ModeId }
export interface Fit {
  /** How much longer it becomes. */
  stretch: number;
  /** Semitones it is moved. */
  pitch: number;
  /** Beats of the song that one round takes, when it is a whole number of them and can go round. */
  beats: number | null;
  /** Its tempo as it was counted: that of the sound, or half or double. */
  from: number;
}

/** Further than this and the sound is no longer itself. */
export const MOST_SHIFT = 3;
const MOST_STRETCH = 2;
/** Modes by the major key that has the same notes: its tonic lies this much above. */
const PARENT: Record<ModeId, number> = { major: 0, dorian: 10, phrygian: 8, lydian: 7, mixolydian: 5, minor: 3, harmonic: 3 };
export const parentOf = (k: Key) => (k.tonic + PARENT[k.mode]) % 12;
/** The shortest way from one key to another, with A minor and C major the same: -5 to 6 semitones. */
export const keyShift = (from: Key, to: Key) => { const d = (((parentOf(to) - parentOf(from)) % 12) + 12) % 12; return d > 6 ? d - 12 : d; };
/** Notes that go together: the same key, or one a fifth up or down. */
export const related = (a: Key, b: Key) => [0, 5, -5].includes(keyShift(a, b));

/** Null when the tempo of the sound is so far off that it is better left alone. */
export function fitTo(sound: { seconds: number; bpm: number; key: Key | null }, song: { bpm: number; key: Key }): Fit | null {
  const from = nearTempo(sound.bpm, song.bpm), stretch = from / song.bpm;
  if (!(sound.seconds > 0) || stretch > MOST_STRETCH || stretch < 1 / MOST_STRETCH) return null;
  const beats = (sound.seconds * from) / 60, whole = Math.round(beats), shift = sound.key ? keyShift(sound.key, song.key) : 0;
  return { stretch: Math.abs(stretch - 1) < 1e-4 ? 1 : stretch, pitch: Math.abs(shift) <= MOST_SHIFT ? shift : 0, beats: whole >= 1 && Math.abs(beats - whole) < Math.min(0.12, whole * 0.02) ? whole : null, from };
}

export interface Running { anchors: readonly { time: number; tick: number; tempo: TempoMap }[]; metres: Metres; /** What playback goes round. */ round: { start: number; end: number } | null }
/** The next bar of the running song that begins at or after `time` of the audio clock, or the start of the loop when that comes first. */
export function nextStart({ anchors, metres, round }: Running, time: number): { time: number; tick: number } {
  let a = anchors[0];
  for (const x of anchors) if (x.time <= time) a = x;
  // Before the song begins, while it is counted in, it comes in with the song.
  const now = Math.max(a.tick, a.tempo.after(a.tick, time - a.time)), { start } = barAt(metres, now + 0.01), bar = Math.abs(now - start) < 0.02 ? start : nextBar(metres, now);
  const at = (tick: number) => a.time + a.tempo.between(a.tick, tick);
  return round && now < round.end && bar >= round.end ? { time: at(round.end), tick: round.start } : { time: at(bar), tick: bar };
}
/** How far a round that began at `start` is from where the song is now, in ticks: above nought it is ahead. */
export function drift(start: { time: number; tick: number }, beats: number, bpm: number, time: number, tick: number): number {
  const round = beats * PPQ, d = ((((time - start.time) * bpm * PPQ) / 60 - (tick - start.tick)) % round + round) % round;
  return d > round / 2 ? d - round : d;
}
