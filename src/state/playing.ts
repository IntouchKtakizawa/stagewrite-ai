// What the user changes about how a song is played. All of it leaves the notes of the song alone, except
// `writePerformance`, which is asked for by name.
import { renderArrangement, segmentAt } from '../audio/arrange';
import { BUILT_IN, patchOf, soundOfTrack } from '../audio/library/assign';
import { infoOf } from '../audio/library/catalogue';
import type { Family } from '../audio/library/types';
import { familyOf, settingsFor } from '../audio/performance';
import { asPlayed, pedalUnder } from '../audio/performance/played';
import type { NoteEvent } from '../music/notes';
import { tempoOf } from '../music/tempo';
import { uid } from '../music/theory';
import { barTicks } from '../music/timing';
import { unswing } from '../features/pianoroll/record';
import type { Patch } from './daw';
import { freshSeed, newPerformance, OLD_SOUND, withStyle, type Performance, type PlayStyle } from './performance';
import type { ChordInstrument, InstrumentId } from '../audio/presets';
import { isBand, LIMITS, updatePlayback, updateTrack, withPlayers } from './project';
import { CONTROL, sectionSig, type ControlPoint, type Project, type Track } from './schema';

/** Whether what nobody chose anything for sounds as it did before version 6, in all of the song. */
export const playsOld = (p: Project) => !p.performance || p.performance.song.set === OLD_SOUND;
/** Play an older song with the recorded instruments. What was chosen for single channels stays. */
export function addPlayers(p: Project): Project {
  const perf = p.performance;
  if (!perf || perf.song.set !== OLD_SOUND) return withPlayers(p);
  const { human: _straight, ...params } = perf.song.params ?? {};
  return { ...p, performance: withStyle(perf, null, { set: undefined, params: Object.keys(params).length ? params : undefined }) };
}
/** The song as it sounded before version 6. Instruments that were chosen for single tracks stay on them. */
export function withoutPlayers(p: Project): Project {
  if (!p.performance) return p;
  const { performance: _gone, ...rest } = p;
  return rest;
}
/** The sound and the straight playing from before version 6, as a performance that single channels can differ from. */
const asBefore = (): Performance => ({ ...newPerformance(), song: { set: OLD_SOUND, params: { human: 0 } } });

/** Change how a channel is played, or the whole song with `null`. A song without a performance stays as it is. */
export const changeStyle = (p: Project, channel: string | null, change: (was: PlayStyle) => Partial<PlayStyle>): Project => {
  const perf = p.performance;
  return perf ? { ...p, performance: withStyle(perf, channel, change((channel === null ? perf.song : perf.channels[channel]) ?? {})) } : p;
};
/** One setting of a style. Undefined goes back to what the style says. */
export const setPlayParam = (p: Project, channel: string | null, id: string, value: number | undefined): Project => changeStyle(p, channel, ({ params = {} }) => {
  const { [id]: _was, ...rest } = params, next = value === undefined ? rest : { ...rest, [id]: value };
  return { params: Object.keys(next).length ? next : undefined };
});
/** Another style. Settings that were turned by hand go with the old one, or the new one would not be heard. */
export const choosePreset = (p: Project, channel: string | null, preset: string | undefined): Project => changeStyle(p, channel, () => ({ preset, params: undefined }));
/** Back to how a channel, or the song, is played when nothing is chosen. A song with its old sounds is then played straight again. */
export const resetStyle = (p: Project, channel: string | null): Project => changeStyle(p, channel, ({ set }) => ({ preset: undefined, params: channel === null && set === OLD_SOUND ? asBefore().song.params : undefined }));
/** The same settings, played once more: everything falls a little differently. */
export const newTake = (p: Project): Project => {
  const perf = p.performance;
  if (!perf) return p;
  let seed = freshSeed();
  if (seed === perf.seed) seed = (seed % 999_999) + 1;
  return { ...p, performance: { ...perf, seed } };
};
/** How much of the human touch a section gets, as a share. 1 is what everything else gets, and is not kept. */
export function setSectionTouch(p: Project, section: string, share: number): Project {
  if (!p.performance) return p;
  const { [section]: _was, ...rest } = p.performance.sections, value = Math.min(2, Math.max(0, share));
  return { ...p, performance: { ...p.performance, sections: value === 1 ? rest : { ...rest, [section]: value } } };
}

const instrumentOf = (p: Project, channel: string) => (channel === 'chords' ? p.playback.instrument : channel === 'bass' || channel === 'drums' ? channel : p.tracks.find((t) => t.id === channel && t.kind === 'instrument')?.instrument);
/** What was chosen for a channel: the id of a set, `old`, or undefined for the usual recordings of its instrument. */
export function chosenSet(p: Project, channel: string): string | undefined {
  const t = p.tracks.find((x) => x.id === channel);
  return t?.patch?.type === 'samples' ? t.patch.set : p.performance?.channels[channel]?.set ?? (p.performance && p.performance.song.set !== OLD_SOUND ? undefined : OLD_SOUND);
}
/** Recordings that a channel gets when nothing is chosen, if there are any. */
export const usualSet = (p: Project, channel: string) => { const i = instrumentOf(p, channel), set = i && BUILT_IN[i]; return set ? patchOf(set)?.set : undefined; };
/**
 * Choose what plays a channel. A track carries recordings as its own sound, as it does any other instrument, and the
 * band has them in the performance. In a song from before version 6 only this channel changes.
 */
export function chooseSet(p: Project, channel: string, set: string | undefined): Project {
  const track = !isBand(channel) && p.tracks.find((t) => t.id === channel), patch: Patch | null = set && set !== OLD_SOUND ? patchOf(set) : null;
  // A drum track has a kit of its own, and its `instrument` says nothing.
  if (track && track.kind !== 'instrument') return p;
  if (track && patch) return updateTrack(withoutSet(p, channel), channel, { patch });
  const q = track ? updateTrack(p, channel, { patch: null }) : p;
  if (!q.performance && set === OLD_SOUND) return q;
  const base: Project = q.performance ? q : { ...q, performance: asBefore() }, before = base.performance!.song.set === OLD_SOUND;
  // Where the song keeps its old sounds, the usual recordings have to be named.
  const named = set ?? (before ? usualSet(base, channel) : undefined), human = before && named && named !== OLD_SOUND && !base.performance!.channels[channel]?.params ? { params: { human: 100 } } : {};
  return { ...base, performance: withStyle(base.performance!, channel, { set: named, ...human }) };
}
/** Another instrument for the chords, or for a track: recordings that were chosen for the one before would go on being heard. */
export const chooseInstrument = (p: Project, channel: string, instrument: InstrumentId): Project => {
  // The old sound stays old, and recordings in a song with the old sounds stay recordings.
  const was = p.performance?.channels[channel]?.set, q = was === OLD_SOUND ? p : withoutSet(p, channel);
  const next = channel === 'chords' ? updatePlayback(q, { instrument: instrument as ChordInstrument }) : updateTrack(q, channel, { instrument, patch: null });
  return was && was !== OLD_SOUND && playsOld(next) ? chooseSet(next, channel, undefined) : next;
};
const withoutSet = (p: Project, channel: string): Project => (p.performance?.channels[channel]?.set ? { ...p, performance: withStyle(p.performance, channel, { set: undefined }) } : p);

/** Families whose notes are struck or bowed one way or the other. */
export const STROKES: Readonly<Partial<Record<Family, { down: string; up: string }>>> = { guitar: { down: 'Down', up: 'Up' }, ukulele: { down: 'Down', up: 'Up' }, bass: { down: 'Down', up: 'Up' }, strings: { down: 'Down bow', up: 'Up bow' } };
/** Whether single notes of a track can say how they are played. */
export function canTouch(p: Project, t: Track): boolean {
  const patch = soundOfTrack(p, t), info = patch?.type === 'samples' ? infoOf(patch.set) : undefined;
  return t.kind !== 'audio' && (!!p.performance || (!!info && (info.articulations.length > 1 || (info.strings?.length ?? 0) > 1 || !!STROKES[info.family])));
}

export type Written = { project: Project; notes: number } | { reason: string };
/** Whether a track has notes of its own that are played in a way that could be written down. */
export const canWrite = (p: Project, t: Track) => !!p.performance && t.kind !== 'audio' && p.sections.some((s) => s.notes[t.id]?.length);
/**
 * Write how a track is played into its notes: when they fall, how strong and long they are, and the notes that the
 * player added. The pedal that the player used is drawn under them. After that nothing is added to them any more. A section that repeats keeps what its first pass plays.
 * An arpeggiator is written out with them. Patterns of a drum track are left as they are.
 */
export function writePerformance(p: Project, id: string): Written {
  const t = p.tracks.find((x) => x.id === id);
  if (!t || !canWrite(p, t)) return { reason: 'There are no performed notes on this track.' };
  // The whole song is played, since a bass waits for the kick of whoever plays the drums.
  const arr = asPlayed(renderArrangement({ ...p, blocks: p.blocks.filter((b) => b.trackId !== id), clips: [] }), tempoOf(p)), sections = new Map<string, NoteEvent[]>(), pedals = new Map<string, ControlPoint[]>();
  let count = 0;
  for (const seg of arr.segments) {
    if (seg.pass > 0 || sections.has(seg.sectionId)) continue;
    // A note that is played early at the start of a section belongs to it, and not to the end of the one before.
    const own = arr.notes.filter((n) => n.channel === id && segmentAt(arr, n.written) === seg), bar = barTicks(sectionSig(p, p.sections[seg.sectionIndex]));
    const place = (tick: number) => Math.max(0, Math.round(unswing(Math.max(0, tick - seg.start), p.playback.swing, bar)));
    const notes = own.map((n): NoteEvent => {
      const start = Math.min(seg.length - 1, place(n.tick)), { art, string, stroke } = n.play ?? n.touch ?? {};
      return {
        id: uid() + uid(), pitch: n.pitch, start, dur: Math.max(1, Math.round(Math.min(n.held ?? n.dur, seg.length - start))), vel: Math.min(127, Math.max(1, Math.round(n.vel * 127))),
        ...(art && art !== 'sustain' ? { art } : {}), ...(string === undefined ? {} : { string }), ...(stroke ? { stroke } : {}),
      };
    }).sort((a, b) => a.start - b.start || a.pitch - b.pitch);
    if (notes.length > LIMITS.notesPerPart) return { reason: `${p.sections[seg.sectionIndex].name} would have more than ${LIMITS.notesPerPart.toLocaleString('en-GB')} notes on this track, which is as many as it can hold.` };
    const old = p.sections[seg.sectionIndex].controls?.[id] ?? [];
    if (!old.some((x) => x.control === CONTROL.sustain)) {
      const made = pedalUnder(own).flatMap(([down, up]) => [{ tick: place(down), control: CONTROL.sustain, value: 1 }, { tick: place(up), control: CONTROL.sustain, value: 0 }]).filter((x) => x.tick < seg.length);
      if (made.length && old.length + made.length <= LIMITS.controls) pedals.set(seg.sectionId, [...old, ...made].sort((a, b) => a.tick - b.tick));
    }
    sections.set(seg.sectionId, notes);
    count += notes.length;
  }
  const { arp: _arp, ...plain } = t;
  const next: Project = { ...p, tracks: p.tracks.map((x) => (x.id === id ? plain : x)), sections: p.sections.map((s) => (sections.has(s.id) && (s.notes[id]?.length || sections.get(s.id)!.length) ? { ...s, notes: { ...s.notes, [id]: sections.get(s.id)! }, ...(pedals.has(s.id) ? { controls: { ...s.controls, [id]: pedals.get(s.id)! } } : {}) } : s)) };
  // The style is in the notes now: its swing, its damped strings and its patterns would be added to them again. How the
  // strings are tuned stays, since the notes say which string they are on.
  const own = settingsFor(familyOf(arr, id, t.instrument), p.performance!.song, p.performance!.channels[id]), params = Object.fromEntries(['tuning', 'capo'].filter((k) => own[k]).map((k) => [k, own[k]]));
  return { project: changeStyle(next, id, () => ({ preset: 'natural', params: { ...params, human: 0, push: 0, swing: 0 } })), notes: count };
}
