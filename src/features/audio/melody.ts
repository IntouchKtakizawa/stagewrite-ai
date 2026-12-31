// What was sung in a recording, taken further: as notes on a track, or as a second voice beside it.
import { layoutSong, type Segment } from '../../audio/arrange';
import { placeNote, type PlayedNote } from '../perform/take';
import { tempoOf } from '../../music/tempo';
import { uid } from '../../music/theory';
import { heardTime } from '../../state/clipTiming';
import { addClips, newAudioTrack } from '../../state/clips';
import { DAW_LIMITS, TUNE_RANGE, type AudioClip, type TuneNote } from '../../state/daw';
import { LIMITS, newTrack, sectionKey, type Project, type Track } from '../../state/project';
import { nearestInScale, nextInScale, type Key, type Notes } from '../../state/tune';

type Centres = ReadonlyMap<string, number | null>;
const freshId = () => uid() + uid();

/** From when to when a note is heard in the clip, in seconds after its beginning. */
function heardSpan(c: AudioClip, seconds: number, n: TuneNote): [number, number] {
  const flip = (t: number) => (c.reverse ? seconds - t : t), at = [heardTime(seconds, c, flip(n.start)) - c.offset, heardTime(seconds, c, flip(n.end)) - c.offset];
  return at[0] < at[1] ? [at[0], at[1]] : [at[1], at[0]];
}
/** Shorter than this a note at the edge of a clip is only the rest of one, in seconds. */
const REST = 0.05;
/** The quietest and loudest a copied note gets, and how much louder it is for each decibel. */
const SOFT = 40, LOUD = 110, PER_DB = 2.5;

/** The notes that a clip plays, at their places in the song. `levels` are decibels, by note. */
export function melodyOf(p: Project, c: AudioClip, seconds: number, notes: Notes, own: Centres, levels?: ReadonlyMap<string, number>): PlayedNote[] {
  const tempo = tempoOf(p), long = c.loopLength || c.length, out: PlayedNote[] = [], top = Math.max(...(levels?.values() ?? [0]));
  for (let round = 0; round * long < c.length - 1e-6 && out.length < DAW_LIMITS.tune; round++) for (const n of notes) {
    const centre = own.get(n.id);
    if (centre === null || centre === undefined) continue;
    const [a, b] = heardSpan(c, seconds, n), from = Math.max(0, a), to = Math.min(long, b, c.length - round * long);
    if (to - from < Math.min(REST, (b - a) / 2)) continue;
    const tick = tempo.after(c.start, round * long + from), level = levels?.get(n.id);
    out.push({ pitch: Math.round(centre + n.shift + c.pitch), vel: level === undefined ? 90 : Math.round(Math.max(SOFT, Math.min(LOUD, LOUD + (level - top) * PER_DB))), tick: Math.round(tick), dur: Math.max(1, Math.round(tempo.after(c.start, round * long + to) - tick)) });
  }
  return out.sort((x, y) => x.tick - y.tick);
}

/** How loud each note was sung, in decibels. */
export function levelsOf(b: Pick<AudioBuffer, 'getChannelData' | 'sampleRate' | 'length'>, notes: Notes): Map<string, number> {
  const x = b.getChannelData(0);
  return new Map(notes.map((n) => {
    const from = Math.round(n.start * b.sampleRate), to = Math.max(from + 1, Math.min(b.length, Math.round(n.end * b.sampleRate)));
    let sum = 0;
    for (let i = from; i < to; i++) sum += (x[i] ?? 0) ** 2;
    return [n.id, 10 * Math.log10(sum / (to - from) + 1e-9)];
  }));
}

const beside = (p: Project, trackId: string, t: Track): Project => { const i = p.tracks.findIndex((x) => x.id === trackId); return { ...p, tracks: [...p.tracks.slice(0, i + 1), t, ...p.tracks.slice(i + 1)] }; };
const segmentAt = (segments: readonly Segment[], tick: number) => segments.find((s) => tick >= s.start && tick < s.start + s.length);

export interface Written { project: Project; trackId: string; /** Notes that were written. */ count: number; /** Notes after the end of the song. */ outside: number; /** A section that comes round again plays its notes each time, so they are only taken from the first time. */ repeats: boolean }
/** Write notes to a new track below the recording. The song comes back as it was when nothing could be written. */
export function writeMelody(p: Project, c: AudioClip, played: readonly PlayedNote[], grid: number | null): Written {
  const none = { project: p, trackId: '', count: 0, outside: 0, repeats: false };
  if (p.tracks.length >= LIMITS.tracks) return none;
  const { segments } = layoutSong(p), track = newTrack('piano', `${c.name} notes`.slice(0, LIMITS.trackName)), first = new Map<string, Segment>();
  let project = beside(p, c.trackId, track), count = 0, outside = 0, repeats = false;
  for (const n of played) {
    const s = segmentAt(segments, n.tick);
    if (!s) { outside++; continue; }
    if (!first.has(s.sectionId)) first.set(s.sectionId, s);
    if (first.get(s.sectionId) !== s) { repeats = true; continue; }
    if (p.sections[s.sectionIndex].repeat > 1) repeats = true;
    const next = placeNote(project, segments, track.id, n, null, grid ? { grid, strength: 1, swing: 0, ends: false } : null);
    if (next !== project) { project = next; count++; }
  }
  return count ? { project, trackId: track.id, count, outside, repeats } : { ...none, outside };
}

/** How far a second voice goes, in steps of the scale. */
export const HARMONIES = [['Third above', 2], ['Fifth above', 4], ['Third below', -2], ['Fifth below', -4]] as const;
/** The note so many steps of the scale from `pitch`. A sung note keeps how far it is off its own. */
export function harmonyOf(pitch: number, steps: number, key: Key): number {
  const near = nearestInScale(pitch, key);
  let at = near;
  for (let i = 0; i < Math.abs(steps); i++) at = nextInScale(at, steps > 0, key);
  return at + pitch - near;
}
/** Another recording beside this one that plays the same file, with every note moved to its place in the key of its section. */
export function addHarmony(p: Project, c: AudioClip, seconds: number, notes: Notes, own: Centres, steps: number, name: string): { project: Project; clipId: string } {
  if (p.tracks.length >= LIMITS.tracks || p.clips.length >= DAW_LIMITS.clips) return { project: p, clipId: '' };
  const tempo = tempoOf(p), { segments } = layoutSong(p), track = newAudioTrack(name.slice(0, LIMITS.trackName));
  const tune = notes.map((n) => {
    const centre = own.get(n.id);
    if (centre === null || centre === undefined) return n;
    // Its middle says which section it is in, as a singer often begins a little early.
    const [a, b] = heardSpan(c, seconds, n), at = tempo.after(c.start, Math.max(0, Math.min(c.length, (a + b) / 2))), s = segmentAt(segments, at);
    const was = centre + n.shift + c.pitch, shift = n.shift + harmonyOf(was, steps, sectionKey(p, s && p.sections[s.sectionIndex])) - was;
    return { ...n, shift: Math.max(-TUNE_RANGE, Math.min(TUNE_RANGE, Math.round(shift * 1000) / 1000)) };
  });
  const { take: _t, piece: _p, ...rest } = c, clip: AudioClip = { ...rest, id: freshId(), trackId: track.id, name: `${c.name}, ${name.toLowerCase()}`.slice(0, 80), takes: null, tune };
  return { project: addClips(beside(p, c.trackId, track), [clip]), clipId: clip.id };
}
/** The key where a clip begins. */
export const keyAt = (p: Project, tick: number): Key => { const s = segmentAt(layoutSong(p).segments, tick); return sectionKey(p, s && p.sections[s.sectionIndex]); };
