import { DAW_LIMITS } from './daw';
import { useCallback, useEffect, useRef, useState } from 'react';
import { generateProgression, GENRES, transposeChord, uid, type Chord } from '../music/theory';
import { clampPitch, type NoteEvent } from '../music/notes';
import { barQuarters, barTicks, COMMON_TIME, PPQ, sameTs, stepsPerBar, type TimeSignature } from '../music/timing';
import { DRUM_PRESETS, fitDrums, instrumentLabel, isBassInstrument, type InstrumentId } from '../audio/presets';
import { refitChords } from '../music/refit';
import { formatOf, OLD_FORMAT, stamped } from './format';
import { newPerformance, type Performance, type PlayStyle } from './performance';
import { thawChanged } from './freeze';
import { resized, withSections } from './ripple';
import { BAND_CHANNELS, cleanDaw, emptyDaw, LIMITS, playsPads, TRACK_BASE, playbackForGenre, sectionSig, sectionTicks, type BandChannel, type ChannelLook, type PlaybackSettings, type Project, type Section, type Track } from './schema';
import {
  acceptOverwrite, acceptRemote, addSnapshot, checkOpenSong, getCurrentId, getSong, isUnsaved, journalWaiting, keepChangesBeside, onRemoteChange,
  openInEditor, readSong, sameSong, sameWork, saveOpen, setCurrentId, writeJournal,
} from './library';
import { change, redo as redoStep, startHistory, undo as undoStep, type ChangeOptions, type History } from './history';

export * from './schema';

/** Stretch generated chords (always four beats) to fill one bar of the song's metre. */
export const fitToBar = (chords: Chord[], ts: TimeSignature): Chord[] => chords.map((c) => (c.beats === 4 ? { ...c, beats: barQuarters(ts) } : c));

export const emptySection = (name: string, bars = 4): Section => ({ id: uid(), name, chords: [], repeat: 1, bars, notes: {} });

export const newTrack = (instrument: InstrumentId, name = instrumentLabel(instrument)): Track => ({
  ...TRACK_BASE, id: uid(), name, instrument, volume: 0.8, pan: 0, mute: false, solo: false, clef: isBassInstrument(instrument) ? 'bass' : 'treble',
});

export function newProject(): Project {
  const genre = 'pop' as const;
  const tonic = 0;
  const chords = generateProgression({ tonic, mode: 'major', genre, complexity: 'standard', length: 4 });
  const now = Date.now();
  return {
    ...emptyDaw(),
    schemaVersion: OLD_FORMAT,
    id: uid(),
    name: 'Untitled song',
    tonic, mode: 'major', genre, mood: 'happy', complexity: 'standard', length: 4, bpm: GENRES[genre].bpm,
    timeSig: COMMON_TIME,
    tracks: [newTrack('piano', 'Melody')],
    sections: [{ id: uid(), name: 'Verse', chords, repeat: 1, bars: 4, notes: {} }],
    activeSection: 0,
    notes: '',
    playback: playbackForGenre(genre),
    folder: '',
    favourite: false,
    createdAt: now,
    updatedAt: now,
  };
}

/** A song with nothing in it: no tracks, no band and no chords, only room for some bars. */
export function emptyProject(): Project {
  const p: Project = { ...newProject(), ...emptyDaw('clean'), band: [], tracks: [], sections: [emptySection('Section 1', 8)] };
  return { ...p, playback: { ...p.playback, loop: false }, schemaVersion: formatOf(p) };
}

/**
 * A song that was just made, to be played by the recorded instruments and with a human touch. Songs from before
 * version 6 have no performance and go on sounding as they did, until the user changes that.
 */
export function withPlayers(p: Project): Project {
  const next = p.performance ? p : { ...p, performance: newPerformance() };
  return { ...next, schemaVersion: formatOf(next) };
}

/** A song is worth keeping once the user has changed anything in it. */
export const isTouched = (p: Project) => p.updatedAt !== p.createdAt;

/** Change one section. When that makes it longer or shorter, what lies on the timeline after it moves along. */
export const updateSection = (p: Project, idx: number, fn: (s: Section) => Section): Project => resized(p, {
  ...p,
  sections: p.sections.map((s, i) => (i === idx ? fn(s) : s)),
});

const SECTION_NAMES = ['Verse', 'Pre-chorus', 'Chorus', 'Bridge', 'Outro', 'Intro'];

/** Append a new section and select it. A song that the whole band plays gets a fresh progression in its vibe. */
export function addSection(p: Project): Project {
  // Anything past the limit would be dropped the next time the song is opened.
  if (p.sections.length >= LIMITS.sections) return p;
  const used = new Set(p.sections.map((s) => s.name));
  const name = SECTION_NAMES.find((n) => !used.has(n)) ?? `Part ${p.sections.length + 1}`;
  // Someone who puts a song together by hand gets room, and no chords that they did not choose.
  if (p.band.length < BAND_CHANNELS.length || !hasChords(p)) return { ...p, sections: [...p.sections, emptySection(`Section ${p.sections.length + 1}`, p.sections[p.activeSection]?.bars ?? 8)], activeSection: p.sections.length };
  const chords = fitToBar(generateProgression({ tonic: p.tonic, mode: p.mode, genre: p.genre, complexity: p.complexity, length: p.length }), p.timeSig);
  return { ...p, sections: [...p.sections, { id: uid(), name, chords, repeat: 1, bars: p.length, notes: {} }], activeSection: p.sections.length };
}

/** Move a chord within the active section. */
export function moveChord(p: Project, from: number, to: number): Project {
  return updateSection(p, p.activeSection, (s) => {
    if (from === to || to < 0 || to >= s.chords.length) return s;
    const chords = [...s.chords];
    const [c] = chords.splice(from, 1);
    chords.splice(to, 0, c);
    return { ...s, chords };
  });
}

/** Put a removed chord back into its section (found by id), at its old position or the end. */
export const restoreChord = (p: Project, sectionId: string, index: number, chord: Chord): Project => ({
  ...p,
  sections: p.sections.map((s) => (s.id === sectionId && !s.chords.some((c) => c.id === chord.id)
    ? { ...s, chords: [...s.chords.slice(0, index), chord, ...s.chords.slice(index)] }
    : s)),
});

/** Put a removed section back at its old position and make it active, with what lay over it in `from`. */
export const restoreSection = (p: Project, index: number, section: Section, from?: Project): Project => {
  if (p.sections.some((s) => s.id === section.id)) return p;
  const at = Math.min(index, p.sections.length);
  return withSections(p, { ...p, sections: [...p.sections.slice(0, at), section, ...p.sections.slice(at)], activeSection: at }, from && { id: section.id, of: section.id, song: from });
};

// ---------- tracks, notes and song-wide edits ----------

export const updateTrack = (p: Project, id: string, patch: Partial<Omit<Track, 'id'>>): Project => ({
  ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, ...patch } : t)),
});

export const addTrack = (p: Project, track: Track): Project => (p.tracks.length >= LIMITS.tracks ? p : { ...p, tracks: [...p.tracks, track] });

/** Take out a track with its notes, recordings, effects and automation. */
export const removeTrack = (p: Project, id: string): Project => ({
  ...p,
  ...withoutChannel(p, id),
  tracks: p.tracks.filter((t) => t.id !== id),
  sections: p.sections.map((s) => {
    if (!s.notes[id] && !s.controls?.[id]) return s;
    const { [id]: _removed, ...notes } = s.notes, { controls, ...rest } = s, { [id]: _moves, ...others } = controls ?? {};
    return { ...rest, notes, ...(Object.keys(others).length ? { controls: others } : {}) };
  }),
});

/** The studio parts of a song without anything that belongs to one channel. */
export function withoutChannel(p: Project, id: string) {
  const { [id]: _gone, ...strips } = p.strips;
  return {
    strips: id in p.strips ? strips : p.strips,
    clips: p.clips.some((c) => c.trackId === id) ? p.clips.filter((c) => c.trackId !== id) : p.clips,
    blocks: p.blocks.some((b) => b.trackId === id) ? p.blocks.filter((b) => b.trackId !== id) : p.blocks,
    automation: p.automation.some((l) => l.channel === id) ? p.automation.filter((l) => l.channel !== id) : p.automation,
    looks: id in p.looks ? Object.fromEntries(Object.entries(p.looks).filter(([k]) => k !== id)) : p.looks,
    ...playedAs(p, id, undefined),
  };
}

/** How a channel is played, set to `style` or taken out. Nothing for a song that is not performed, or when it stays as it is. */
function playedAs(p: Pick<Project, 'performance'>, id: string, style: PlayStyle | undefined): { performance?: Performance } {
  if (!p.performance || p.performance.channels[id] === style) return {};
  const { [id]: _was, ...channels } = p.performance.channels;
  return { performance: { ...p.performance, channels: style ? { ...channels, [id]: style } : channels } };
}

export const partNotes = (s: Section | undefined, trackId: string | null): NoteEvent[] => (s && trackId ? s.notes[trackId] ?? NO_NOTES : NO_NOTES);
const NO_NOTES: NoteEvent[] = [];

/** Replace the notes of one track in one section. */
export const setPart = (p: Project, sectionIndex: number, trackId: string, notes: NoteEvent[]): Project =>
  updateSection(p, sectionIndex, (s) => ({ ...s, notes: { ...s.notes, [trackId]: notes } }));

export const editPart = (p: Project, sectionIndex: number, trackId: string, fn: (n: NoteEvent[]) => NoteEvent[]): Project => {
  const notes = p.sections[sectionIndex]?.notes[trackId] ?? [], next = fn(notes);
  return next === notes ? p : setPart(p, sectionIndex, trackId, next);
};

/** The name with the next number that is free: Verse 2 after Verse. */
function nextName(name: string, sections: readonly Section[]): string {
  const base = name.replace(/ \d{1,3}$/, ''), taken = new Set(sections.map((s) => s.name));
  let n = 2;
  while (taken.has(`${base.slice(0, LIMITS.sectionName - 4)} ${n}`)) n++;
  return `${base.slice(0, LIMITS.sectionName - 4)} ${n}`;
}
/** Copy a section with fresh ids, right after the original. */
export function duplicateSection(p: Project, index: number): Project {
  const s = p.sections[index];
  if (!s || p.sections.length >= LIMITS.sections) return p;
  const copy: Section = {
    ...s, id: uid(), name: nextName(s.name, p.sections), chords: s.chords.map((c) => ({ ...c, id: uid() })),
    notes: Object.fromEntries(Object.entries(s.notes).map(([k, v]) => [k, v.map((n) => ({ ...n, id: uid() }))])),
  };
  // Everything that was recorded or drawn over the section is copied along.
  const human = p.performance?.sections[s.id], performance = p.performance && human !== undefined ? { ...p.performance, sections: { ...p.performance.sections, [copy.id]: human } } : p.performance;
  const next = { ...p, ...(performance ? { performance } : {}), sections: [...p.sections.slice(0, index + 1), copy, ...p.sections.slice(index + 1)], activeSection: index + 1 };
  return withSections(p, next, { id: copy.id, of: s.id });
}

export function moveSection(p: Project, from: number, to: number): Project {
  if (from === to || to < 0 || to >= p.sections.length) return p;
  const active = p.sections[p.activeSection]?.id;
  const sections = [...p.sections];
  sections.splice(to, 0, ...sections.splice(from, 1));
  return withSections(p, { ...p, sections, activeSection: Math.max(0, sections.findIndex((s) => s.id === active)) });
}

/** Move the whole song: its keys, chords and written notes together. */
export const transposeSong = (p: Project, semis: number): Project => ({
  ...p,
  tonic: (((p.tonic + semis) % 12) + 12) % 12,
  sections: p.sections.map((s) => ({
    ...s, ...(s.key ? { key: { ...s.key, tonic: (((s.key.tonic + semis) % 12) + 12) % 12 } } : {}),
    chords: s.chords.map((c) => transposeChord(c, semis)),
    notes: Object.fromEntries(Object.entries(s.notes).map(([k, v]) => [k, isDrum(p, k) ? v : v.map((n) => ({ ...n, pitch: clampPitch(n.pitch + semis) }))])),
  })),
});
/** The pitches of a drum track are its pads, which no key moves. */
const isDrum = (p: Project, trackId: string) => p.tracks.some((t) => t.id === trackId && playsPads(t));

/** Whether a section holds written notes, which keep their time, and its chords with them, when the metre changes. */
export const holdsNotes = (s: Section): boolean => Object.values(s.notes).some((l) => l.length > 0);

/**
 * The music of a section under another metre. Chords alone stay in their bars and fill them. Where notes are written,
 * nothing moves but the bar lines, and there are as many bars as it takes to hold every note to its end.
 */
function inMetre(s: Section, from: TimeSignature, to: TimeSignature): Section {
  if (sameTs(from, to)) return s;
  if (!holdsNotes(s)) return { ...s, chords: refitChords(s.chords, from, to) };
  const length = sectionTicks(s, from), bar = barTicks(to);
  let end = s.chords.reduce((t, c) => t + c.beats * PPQ, 0);
  for (const list of Object.values(s.notes)) for (const n of list) end = Math.max(end, n.start + n.dur);
  // What rang past the end of the section was not heard before either.
  return { ...s, bars: whole(Math.max(Math.ceil(Math.min(end, length) / bar), Math.floor(length / bar)), LIMITS.bars) };
}

/**
 * Give one section a metre of its own, or null for that of the song. What comes later, recordings and tempo changes too,
 * moves by as much as the section grows or shrinks.
 */
export function setSectionTimeSignature(p: Project, index: number, ts: TimeSignature | null): Project {
  const s = p.sections[index];
  if (!s || (ts ? !!s.timeSig && identical(s.timeSig, ts) : !s.timeSig)) return p;
  const from = sectionSig(p, s), to = ts ?? p.timeSig;
  return updateSection(p, index, () => { const { timeSig: _old, ...music } = inMetre(s, from, to); return { ...music, ...(ts ? { timeSig: ts } : {}) }; });
}
const identical = (a: TimeSignature, b: TimeSignature) => sameTs(a, b) && !a.groups === !b.groups;

/** Change the metre of the song. Chords and what lies on the timeline follow as they do for one section. */
export function setTimeSignature(p: Project, ts: TimeSignature): Project {
  if (identical(p.timeSig, ts)) return p;
  const same = sameTs(p.timeSig, ts), pb = p.playback, steps = stepsPerBar(ts);
  // A beat from the list is fitted from its full bar, so that going to a short metre and back loses nothing.
  const listed = DRUM_PRESETS[pb.drumPreset]?.pattern, whole = listed && JSON.stringify(fitDrums(listed, stepsPerBar(p.timeSig))) === JSON.stringify(pb.drums) ? listed : pb.drums;
  return resized(p, {
    ...p, timeSig: ts,
    // Sections with a metre of their own keep it.
    sections: same ? p.sections : p.sections.map((s) => (s.timeSig ? s : inMetre(s, p.timeSig, ts))),
    playback: pb.drums.kick.length === steps ? pb : { ...pb, drums: fitDrums(whole, steps) },
  });
}

/** Remove a section. In place of the last one comes an empty one of the same length, because a song always has one: recordings stay then. */
export function removeSection(p: Project, index: number): Project {
  if (!p.sections[index]) return p;
  if (p.sections.length === 1) return { ...p, sections: [emptySection('Section 1', p.sections[0].bars)], activeSection: 0 };
  const active = p.activeSection > index || p.activeSection === p.sections.length - 1 ? p.activeSection - 1 : p.activeSection;
  return withSections(p, { ...p, sections: p.sections.filter((_, i) => i !== index), activeSection: Math.max(0, active) });
}

const whole = (v: number, max: number) => Math.min(max, Math.max(1, Math.round(v)));
export const setSectionRepeat = (p: Project, index: number, repeat: number): Project => {
  const v = whole(repeat, LIMITS.repeat);
  return !p.sections[index] || p.sections[index].repeat === v ? p : updateSection(p, index, (s) => ({ ...s, repeat: v }));
};
export const setSectionBars = (p: Project, index: number, bars: number): Project => {
  const v = whole(bars, LIMITS.bars);
  return !p.sections[index] || p.sections[index].bars === v ? p : updateSection(p, index, (s) => ({ ...s, bars: v }));
};

export function moveTrack(p: Project, from: number, to: number): Project {
  if (from === to || !p.tracks[from] || to < 0 || to >= p.tracks.length) return p;
  if (p.order.length) { const all = channelOrder(p), id = p.tracks[from].id, at = all.indexOf(p.tracks[to].id); return moveChannels(p, new Set([id]), from < to ? at + 1 : at); }
  const tracks = [...p.tracks];
  tracks.splice(to, 0, ...tracks.splice(from, 1));
  return { ...p, tracks };
}

/** Copy a track and all its notes, right after the original. */
export function duplicateTrack(p: Project, id: string, copyId = uid()): Project {
  const at = p.tracks.findIndex((t) => t.id === id);
  if (at < 0 || p.tracks.length >= LIMITS.tracks) return p;
  const copied = copyChannel(p, id, copyId);
  // What is over a limit would be cut off when the song is opened next.
  if (copied.clips.length > DAW_LIMITS.clips || copied.blocks.length > DAW_LIMITS.blocks || copied.automation.length > DAW_LIMITS.lanes) return p;
  const copy: Track = { ...p.tracks[at], id: copyId, name: `${p.tracks[at].name.slice(0, LIMITS.trackName - 5)} copy`, solo: false };
  return {
    ...p, ...copied, order: orderAfter(p, id, copyId), tracks: [...p.tracks.slice(0, at + 1), copy, ...p.tracks.slice(at + 1)],
    sections: p.sections.map((s) => (s.notes[id]?.length || s.controls?.[id] ? {
      ...s, ...(s.notes[id]?.length ? { notes: { ...s.notes, [copyId]: s.notes[id].map((n) => ({ ...n, id: uid() })) } } : {}), ...(s.controls?.[id] ? { controls: { ...s.controls, [copyId]: s.controls[id] } } : {}),
    } : s)),
    looks: p.looks[id] ? { ...p.looks, [copyId]: p.looks[id] } : p.looks,
    ...playedAs(p, copyId, p.performance?.channels[id]),
  };
}

/** Give `copyId` the recordings, patterns, effects and automation of a channel. */
function copyChannel(p: Project, id: string, copyId: string) {
  const strip = p.strips[id];
  // Automation names an effect by its id, so both get their new ids together.
  const fresh = new Map((strip?.inserts ?? []).map((i) => [i.id, uid() + uid()]));
  const takes = new Map<string, string>();
  const take = (t: string | null) => { if (!t) return t; if (!takes.has(t)) takes.set(t, uid() + uid()); return takes.get(t)!; };
  const target = (t: string) => { const [kind, insert, param] = t.split(':'); return kind === 'fx' && fresh.has(insert) ? `fx:${fresh.get(insert)}:${param}` : t; };
  return {
    strips: strip ? { ...p.strips, [copyId]: { ...strip, inserts: strip.inserts.map((i) => ({ ...i, id: fresh.get(i.id)! })), ...(strip.macros && { macros: strip.macros.map((m) => ({ ...m, id: uid() + uid(), maps: m.maps.flatMap((x) => (fresh.has(x.insert) ? [{ ...x, insert: fresh.get(x.insert)! }] : [])) })) }) } } : p.strips,
    clips: [...p.clips, ...p.clips.filter((c) => c.trackId === id).map((c) => ({ ...c, id: uid() + uid(), trackId: copyId, takes: take(c.takes) }))],
    blocks: [...p.blocks, ...p.blocks.filter((b) => b.trackId === id).map((b) => ({ ...b, id: uid() + uid(), trackId: copyId }))],
    automation: [...p.automation, ...p.automation.filter((l) => l.channel === id).map((l) => ({ ...l, id: uid() + uid(), channel: copyId, target: target(l.target), points: l.points.map((q) => ({ ...q, id: uid() + uid() })) }))],
  };
}

/** Put a removed track back with the notes it had in `from`. Sections added since are left alone. */
export function restoreTrack(p: Project, from: Project, id: string): Project {
  const at = from.tracks.findIndex((t) => t.id === id);
  if (at < 0 || p.tracks.some((t) => t.id === id) || p.tracks.length >= LIMITS.tracks) return p;
  const notes = new Map(from.sections.map((s) => [s.id, s.notes[id]])), controls = new Map(from.sections.map((s) => [s.id, s.controls?.[id]]));
  const tracks = [...p.tracks.slice(0, at), from.tracks[at], ...p.tracks.slice(at)];
  return {
    ...p, ...rejoined(p, from, id, tracks, p.band), tracks, ...playedAs(p, id, from.performance?.channels[id]),
    sections: p.sections.map((s) => { const n = notes.get(s.id), c = controls.get(s.id); return n?.length || c ? { ...s, ...(n?.length ? { notes: { ...s.notes, [id]: n } } : {}), ...(c ? { controls: { ...s.controls, [id]: c } } : {}) } : s; }),
  };
}

/** The studio parts of a song with those that `id` had in `from`. */
function rejoined(p: Project, from: Project, id: string, tracks: readonly { id: string }[], band: BandChannel[]) {
  // Buses and patterns may have gone since, so the connections are checked again.
  const { strips, clips, blocks, automation } = cleanDaw({
    ...p, band,
    strips: from.strips[id] ? { ...p.strips, [id]: from.strips[id] } : p.strips,
    clips: [...p.clips, ...from.clips.filter((c) => c.trackId === id)],
    blocks: [...p.blocks, ...from.blocks.filter((b) => b.trackId === id)],
    automation: [...p.automation, ...from.automation.filter((l) => l.channel === id)],
    // An effect may be waiting for another deleted channel, which can still come back too.
  }, [...tracks, ...Object.values(p.strips).flatMap((s) => s.inserts.flatMap((i) => (i.side && !p.buses.some((b) => b.id === i.side) ? [{ id: i.side }] : [])))]);
  return { strips, clips, blocks, automation };
}

export const isBand = (id: string | null): id is BandChannel => BAND_CHANNELS.some((c) => c === id);
/** Whether the song has this channel of the band. */
export const hasBand = (p: Pick<Project, 'band'>, id: string | null): id is BandChannel => p.band.some((c) => c === id);

const BAND_NAMES: Record<BandChannel, string> = { chords: 'Chords', bass: 'Bass', drums: 'Drums' };
export const bandName = (p: { looks?: Project['looks'] }, id: BandChannel): string => p.looks?.[id]?.name ?? BAND_NAMES[id];

/** What plays without notes of its own, in a sentence, for places that have only written tracks to show. */
export const playedForYou = (p: Project): string => {
  const names = BAND_CHANNELS.filter((c) => hasBand(p, c)).map((c) => bandName(p, c));
  return names.length ? `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ` : ''}${names.at(-1)} ${names.length > 1 ? 'are' : 'is'} played for you.` : '';
};
/** Tracks as the user sees them: those of the band are among them. */
export const channelCount = (p: Pick<Project, 'band' | 'tracks'>): number => p.band.length + p.tracks.length;

/** Every channel of the band and every track, from top to bottom. */
export function channelOrder(p: Pick<Project, 'band' | 'tracks' | 'order'>): string[] {
  const there = [...BAND_CHANNELS.filter((c) => p.band.includes(c)), ...p.tracks.map((t) => t.id)];
  if (!p.order.length) return there;
  const all = new Set<string>(there), placed = new Set(p.order);
  return [...p.order.filter((id) => all.has(id)), ...there.filter((id) => !placed.has(id))];
}
/** Put the channels in this order. Tracks take the same order everywhere else: in the score, the mixer and files. */
export function setChannelOrder(p: Project, ids: readonly string[]): Project {
  const was = channelOrder(p), next = [...new Set([...ids.filter((id) => was.includes(id)), ...was])];
  if (next.every((id, i) => id === was[i])) return p;
  const at = new Map(next.map((id, i) => [id, i]));
  const tracks = [...p.tracks].sort((a, b) => at.get(a.id)! - at.get(b.id)!);
  const usual = channelOrder({ band: p.band, tracks, order: [] });
  return { ...p, tracks: tracks.every((t, i) => t === p.tracks[i]) ? p.tracks : tracks, order: usual.every((id, i) => id === next[i]) ? [] : next };
}
/** Move channels together to a place, which counts the channels before any are taken out. */
export function moveChannels(p: Project, ids: ReadonlySet<string>, to: number): Project {
  const now = channelOrder(p);
  return setChannelOrder(p, [...now.slice(0, to).filter((id) => !ids.has(id)), ...now.filter((id) => ids.has(id)), ...now.slice(to).filter((id) => !ids.has(id))]);
}
/** The place in the order right after a channel, for a track that was made from it. */
const orderAfter = (p: Project, id: string, fresh: string): string[] => (p.order.length ? channelOrder(p).flatMap((x) => (x === id ? [x, fresh] : [x])) : p.order);

export const setLook = (p: Project, id: string, patch: ChannelLook): Project => {
  const next = Object.fromEntries(Object.entries({ ...p.looks[id], ...patch }).filter(([, v]) => v !== undefined && v !== false && v !== '')), { [id]: _was, ...rest } = p.looks;
  return { ...p, looks: Object.keys(next).length ? { ...rest, [id]: next } : rest };
};

/** The band without a channel that the user takes out. */
export const withoutBand = (p: Project, id: BandChannel): Pick<Project, 'band' | 'gone'> => ({ band: p.band.filter((c) => c !== id), gone: [...stillGone(p, id) ?? [], id] });
const stillGone = (p: Project, back: BandChannel): Project['gone'] => { const left = p.gone?.filter((c) => c !== back); return left?.length ? left : undefined; };

/** Take out channels of any kind with everything on them. What their sound moved in other channels rests until they come back. */
export function removeChannels(p: Project, ids: Iterable<string>): Project {
  let next = p;
  for (const id of ids) {
    if (next.tracks.some((t) => t.id === id)) next = removeTrack(next, id);
    else if (hasBand(next, id)) {
      const { [id]: _gone, ...freezes } = next.freezes;
      next = { ...next, ...withoutChannel(next, id), freezes: id in next.freezes ? freezes : next.freezes, ...withoutBand(next, id), playback: { ...next.playback, solo: { ...next.playback.solo, [id]: false } } };
    }
  }
  return next;
}
/** Put channels back as they were in `from`, into a song that may have changed since. */
export function restoreChannels(p: Project, from: Project, ids: Iterable<string>): Project {
  let next = p;
  for (const id of ids) {
    if (!hasBand(from, id)) { next = restoreTrack(next, from, id); if (from.looks[id] && next.tracks.some((t) => t.id === id)) next = setLook(next, id, from.looks[id]); continue; }
    if (hasBand(next, id)) continue;
    const band = BAND_CHANNELS.filter((c) => c === id || next.band.includes(c));
    next = {
      ...next, band, gone: stillGone(next, id), playback: { ...next.playback, solo: { ...next.playback.solo, [id]: from.playback.solo[id] } },
      ...rejoined(next, from, id, [...next.tracks], band), looks: from.looks[id] ? { ...next.looks, [id]: from.looks[id] } : next.looks, ...playedAs(next, id, from.performance?.channels[id]),
    };
  }
  return next;
}
/** Give the song a channel of the band that it does not have, as a new song has it. */
export const addBand = (p: Project, id: BandChannel): Project => (hasBand(p, id) ? p : {
  ...p, band: BAND_CHANNELS.filter((c) => c === id || p.band.includes(c)), gone: stillGone(p, id),
  playback: { ...p.playback, mute: { ...p.playback.mute, [id]: false }, ...(id === 'drums' ? { drumsOn: true } : id === 'bass' && p.playback.bass === 'off' ? { bass: 'root' as const } : {}) },
});
/** The same, for music that needs the channel to be heard. One that the user took out stays away. */
export const needBand = (p: Project, id: BandChannel): Project => (p.gone?.includes(id) ? p : addBand(p, id));
const hasChords = (p: Project) => p.sections.some((s) => s.chords.length > 0);
/** Whether the song has chords that no track of the band plays. */
export const silentChords = (p: Project) => hasChords(p) && !hasBand(p, 'chords');
/** An edit of the chords. The first chords of a song bring the track that plays them. */
export const withChords = (was: Project, now: Project): Project => (hasChords(was) || !hasChords(now) ? now : needBand(now, 'chords'));
/** The whole band, with a progression to play in the open section when the song has no chords at all. */
export function startBand(p: Project): Project {
  const next = BAND_CHANNELS.reduce(addBand, p);
  if (p.sections.some((s) => s.chords.length)) return next;
  const chords = fitToBar(generateProgression({ tonic: p.tonic, mode: p.mode, genre: p.genre, complexity: p.complexity, length: p.length }), p.timeSig);
  // Nothing else is there that the length was made for.
  const bare = !p.clips.length && !p.blocks.length && !p.sections.some((s) => Object.values(s.notes).some((n) => n.length));
  return updateSection(next, p.activeSection, (s) => ({ ...s, chords, bars: bare ? chords.length : s.bars }));
}
export const updatePlayback = (p: Project, patch: Partial<PlaybackSettings>): Project => ({ ...p, playback: { ...p.playback, ...patch } });

/** Flip mute or solo on a band channel, a track or a bus. */
export function toggleChannel(p: Project, id: string, what: 'mute' | 'solo'): Project {
  if (isBand(id)) return updatePlayback(p, { [what]: { ...p.playback[what], [id]: !p.playback[what][id] } });
  if (p.buses.some((b) => b.id === id)) return { ...p, buses: p.buses.map((b) => (b.id === id ? { ...b, [what]: !b[what] } : b)) };
  return { ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, [what]: !t[what] } : t)) };
}

/** Level of any mixer channel, 0..1. */
export function setChannelVolume(p: Project, id: string, volume: number): Project {
  const v = Math.min(1, Math.max(0, volume));
  if (isBand(id) || id === 'click') return updatePlayback(p, { mix: { ...p.playback.mix, [id]: v } });
  if (id === 'master') return { ...p, master: { ...p.master, volume: v } };
  if (p.buses.some((b) => b.id === id)) return { ...p, buses: p.buses.map((b) => (b.id === id ? { ...b, volume: v } : b)) };
  return updateTrack(p, id, { volume: v });
}
export const channelVolume = (p: Project, id: string): number =>
  (isBand(id) || id === 'click' ? p.playback.mix[id] : id === 'master' ? p.master.volume : (p.tracks.find((t) => t.id === id) ?? p.buses.find((b) => b.id === id))?.volume ?? 0);

// ---------- hook: open song, undo/redo, autosave ----------

/** Wait for a pause in the editing before writing, but never put it off for longer than MAX_WAIT. */
const JOURNAL_MS = 150;
const JOURNAL_MAX_WAIT_MS = 1000;
const AUTOSAVE_MS = 700;
const AUTOSAVE_MAX_WAIT_MS = 4000;
const RETRY_MS = 15_000;
/** While a song is being worked on, keep a restorable version this often. */
const SNAPSHOT_MS = 10 * 60_000;
/** Deletions closer together than this share the version from before the first of them. */
const LOSS_MS = 5 * 60_000;
/** Whether a track, a section or a part of the band is gone. */
const hasLost = (was: Project, now: Project) => was.band.some((b) => !now.band.includes(b))
  || (['tracks', 'sections'] as const).some((k) => { const left = new Set(now[k].map((x) => x.id)); return was[k].some((x) => !left.has(x.id)); });

/** new: nothing worth saving yet. conflict: another tab changed or deleted the song, and the user has to choose. */
export type SaveState = 'new' | 'saved' | 'saving' | 'failed' | 'conflict';
/** What another tab did to the open song. `theirs` is null when it was deleted. */
export interface SongConflict { theirs: Project | null }
export type ConflictChoice = 'both' | 'mine' | 'theirs';

function initialProject(fresh: () => Project): Project {
  const id = getCurrentId();
  return (id ? getSong(id) : undefined) ?? fresh();
}

/** How the open song stands before anything is done to it. */
const restState = (p: Project): SaveState => (!getSong(p.id) ? 'new' : isUnsaved(p.id) ? 'failed' : 'saved');

/** `fresh` makes the song that opens when there is none to go back to. */
export function useProject(fresh: () => Project = newProject) {
  const [h, setH] = useState<History<Project>>(() => startHistory(initialProject(fresh)));
  // Mirror for synchronous reads inside callbacks (never read during render).
  const ref = useRef(h);
  const [saveState, setSaveState] = useState<SaveState>(() => restState(h.present));
  const [conflict, setConflictState] = useState<SongConflict | null>(null);
  const conflictRef = useRef<SongConflict | null>(null);
  /** The state known to be on disk. */
  const lastSaved = useRef<Project>(h.present);
  const lastSnapshot = useRef(0), lastLoss = useRef(0);
  const dirtySince = useRef({ journal: 0, disk: 0 });
  /** False when unsaved work is only in this page's memory, so leaving has to be questioned. */
  const journalOk = useRef(true);

  const commit = useCallback((next: History<Project>) => { ref.current = next; setH(next); }, []);
  const setConflict = useCallback((c: SongConflict | null) => { conflictRef.current = c; setConflictState(c); if (c) setSaveState('conflict'); }, []);

  const save = useCallback(async (p: Project, force = false): Promise<boolean> => {
    dirtySince.current.disk = 0;
    if (conflictRef.current) return false;
    const stuck = force || isUnsaved(p.id);
    if (!stuck && (p === lastSaved.current || (!isTouched(p) && !getSong(p.id)))) return true;
    const before = lastSaved.current;
    const onDisk = !!getSong(p.id);
    const viewOnly = !stuck && before.id === p.id && sameWork(before, p);
    const result = await saveOpen(p, viewOnly);
    // The user may have opened another song in the meantime; what follows is about the open one.
    if (ref.current.present.id !== p.id) {
      if (!result.ok && (result.why === 'conflict' || result.why === 'deleted')) await keepChangesBeside(p);
      return result.ok;
    }
    if (result.ok) {
      lastSaved.current = p;
      journalOk.current = true;
      // A newer edit may have been made while this one was being written.
      if (ref.current.present === p) setSaveState('saved');
      const now = Date.now(), first = !lastSnapshot.current;
      // Undo ends with the page, so what a large deletion took away is kept for longer than that.
      if (!viewOnly && before.id === p.id && now - lastLoss.current > LOSS_MS && hasLost(before, p)) {
        void addSnapshot(before, 'Before something was deleted');
        lastLoss.current = now;
        if (first) lastSnapshot.current = now;
      } else if (now - lastSnapshot.current > SNAPSHOT_MS && !viewOnly) {
        // The first save of a session keeps the song as it was when it was opened, also a new one that began with something.
        if (!first) void addSnapshot(p, 'Automatic');
        else if (before.id === p.id && (onDisk || before.sections.some((s) => s.chords.length))) void addSnapshot(before, onDisk ? 'When opened' : 'As it began');
        lastSnapshot.current = now;
      }
      return true;
    }
    if (result.why === 'conflict') setConflict({ theirs: await readSong(p.id) });
    else if (result.why === 'deleted') setConflict({ theirs: null });
    else setSaveState('failed');
    return false;
  }, [setConflict]);

  useEffect(() => { openInEditor(ref.current.present.id); setCurrentId(ref.current.present.id); }, []);

  useEffect(() => {
    const p = h.present;
    if (!isTouched(p) || p === lastSaved.current) return;
    const due = (kind: 'journal' | 'disk', pause: number, max: number) => {
      const now = Date.now();
      const since = (dirtySince.current[kind] ||= now);
      return Math.max(0, Math.min(pause, since + max - now));
    };
    const journal = window.setTimeout(() => { dirtySince.current.journal = 0; if (p !== lastSaved.current) journalOk.current = writeJournal(p); }, due('journal', JOURNAL_MS, JOURNAL_MAX_WAIT_MS));
    const disk = window.setTimeout(() => { void save(p); }, due('disk', AUTOSAVE_MS, AUTOSAVE_MAX_WAIT_MS));
    return () => { clearTimeout(journal); clearTimeout(disk); };
  }, [h.present, save]);

  useEffect(() => {
    if (saveState !== 'failed') return;
    const t = window.setInterval(() => { void save(ref.current.present); }, RETRY_MS);
    return () => clearInterval(t);
  }, [saveState, save]);

  // Never lose the last few hundred milliseconds when the page is hidden or closed.
  useEffect(() => {
    const flush = () => {
      const p = ref.current.present;
      if (isTouched(p) && p !== lastSaved.current) journalOk.current = writeJournal(p, true);
      void save(p);
    };
    const onVisibility = () => { if (document.visibilityState === 'hidden') { flush(); journalWaiting(); } else void checkOpenSong(); };
    const onLeave = (e: BeforeUnloadEvent) => { flush(); const others = journalWaiting(); if (!others || (!journalOk.current && ref.current.present !== lastSaved.current)) e.preventDefault(); };
    document.addEventListener('visibilitychange', onVisibility);
    const onHide = () => { flush(); journalWaiting(); };
    window.addEventListener('pagehide', onHide);
    window.addEventListener('beforeunload', onLeave);
    return () => { document.removeEventListener('visibilitychange', onVisibility); window.removeEventListener('pagehide', onHide); window.removeEventListener('beforeunload', onLeave); };
  }, [save]);

  /** Take over another tab's version as one step that can be undone. The section on screen stays the same. */
  const adopt = useCallback((theirs: Project, key?: string) => {
    const openSection = ref.current.present.sections[ref.current.present.activeSection]?.id;
    const at = theirs.sections.findIndex((s) => s.id === openSection);
    const next = { ...theirs, activeSection: at < 0 ? theirs.activeSection : at };
    acceptRemote(theirs.id);
    lastSaved.current = next;
    setConflict(null);
    setSaveState('saved');
    commit(change(ref.current, next, { key }, Date.now()));
  }, [commit, setConflict]);

  useEffect(() => onRemoteChange((id, theirs) => {
    const p = ref.current.present;
    if (id !== p.id) return;
    if (theirs && sameSong(theirs, p)) { acceptRemote(id); lastSaved.current = p; setConflict(null); setSaveState('saved'); return; }
    if (theirs && !conflictRef.current && sameWork(p, lastSaved.current)) { adopt(theirs, 'other-tab'); return; }
    setConflict({ theirs });
  }), [adopt, setConflict]);

  /** Apply a change. Returns the new project so a caller can later check it is still the latest. */
  const update = useCallback((fn: (p: Project) => Project, opts: ChangeOptions = {}): Project => {
    const prev = ref.current;
    const changed = thawChanged(prev.present, fn(prev.present));
    if (changed === prev.present) return changed;
    // Looking at another section is not an edit: it does not date the song or count as unsaved work.
    const view = opts.record === false && sameWork(prev.present, changed);
    const next = view ? { ...changed, updatedAt: prev.present.updatedAt } : { ...changed, schemaVersion: formatOf(changed), updatedAt: Math.max(Date.now(), prev.present.createdAt + 1) };
    if (!view && !conflictRef.current) setSaveState('saving');
    commit(change(prev, next, opts, Date.now()));
    return next;
  }, [commit]);

  /** Open another song. The current one is saved first, so switching never loses work. */
  const switchTo = useCallback((wanted: Project) => {
    const leaving = ref.current.present;
    if (isTouched(leaving) && !sameWork(leaving, lastSaved.current)) {
      writeJournal(leaving);
      if (conflictRef.current) void keepChangesBeside(leaving);
      else void save(leaving);
    } else if (leaving !== lastSaved.current) void save(leaving);
    // An Undo button may hold a copy from before the song was last saved.
    const known = getSong(wanted.id);
    const p = known && known.updatedAt >= wanted.updatedAt ? known : wanted;
    lastSaved.current = p;
    lastSnapshot.current = 0;
    lastLoss.current = 0;
    dirtySince.current = { journal: 0, disk: 0 };
    setConflict(null);
    commit(startHistory(p));
    openInEditor(p.id);
    setCurrentId(p.id);
    setSaveState(restState(p));
  }, [commit, save, setConflict]);

  const step = useCallback((fn: (x: History<Project>) => History<Project>) => {
    const next = fn(ref.current);
    if (next === ref.current) return;
    if (!conflictRef.current) setSaveState('saving');
    commit({ ...next, present: { ...stamped(next.present), updatedAt: Date.now() } });
  }, [commit]);
  const undo = useCallback(() => step(undoStep), [step]);
  const redo = useCallback(() => step(redoStep), [step]);

  /** Undo only if `p` is still the latest state, so a toast's Undo never reverts a later edit. */
  const undoIfLatest = useCallback((p: Project) => {
    if (ref.current.present !== p) return false;
    undo();
    return true;
  }, [undo]);

  /** Write what is unsaved now. False when it did not reach the disk. */
  const flush = useCallback(() => save(ref.current.present), [save]);

  /**
   * Settle a conflict with another tab. The version that is not kept in place is never thrown away: when
   * it cannot be kept, nothing changes and the answer is false.
   */
  const resolveConflict = useCallback(async (choice: ConflictChoice): Promise<boolean> => {
    const c = conflictRef.current;
    const mine = ref.current.present;
    if (!c) return true;
    if (choice === 'both') {
      const copy = await keepChangesBeside(mine);
      if (!copy) return false;
      lastSaved.current = ref.current.present;
      conflictRef.current = null;
      switchTo(copy);
    } else if (choice === 'mine') {
      if (!await acceptOverwrite(mine.id)) return false;
      setConflict(null);
      setSaveState('saving');
      await save(ref.current.present, true);
    } else {
      if (!sameWork(mine, lastSaved.current) && !await addSnapshot(mine, 'From this tab, before it was replaced', 'named')) return false;
      if (c.theirs) { adopt((await readSong(mine.id)) ?? c.theirs); return true; }
      acceptRemote(mine.id);
      lastSaved.current = ref.current.present;
      conflictRef.current = null;
      switchTo(withPlayers(newProject()));
    }
    return true;
  }, [adopt, save, setConflict, switchTo]);

  return {
    project: h.present, update, switchTo, undo, redo, undoIfLatest, saveState, flush, conflict, resolveConflict,
    /** Latest state, for event handlers that outlive a render. */
    current: useCallback(() => ref.current.present, []),
    /** Every state that undo and redo can bring back, and the present one. */
    states: useCallback(() => [...ref.current.past, ref.current.present, ...ref.current.future], []),
    canUndo: h.past.length > 0, canRedo: h.future.length > 0,
  };
}

export type ProjectApi = ReturnType<typeof useProject>;
