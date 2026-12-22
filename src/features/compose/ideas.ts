// What the Compose panel writes: a request, the idea it gives, and the song with that idea in it. All
// pure, so an idea can be heard and drawn without the song being changed.
import { writeComping, type CompPattern } from '../../music/compose/comping';
import { writeChords, type CadenceChoice, type ChordDraft, type HarmonicRhythm } from '../../music/compose/harmony';
import { writeBass, writeMelody, writeSecondVoice, topLine, type BassPattern, type Contour, type Density, type Ending, type LineContext, type NoteDraft } from '../../music/compose/line';
import { ceilBar } from '../../music/compose/meter';
import { chordAt, chordSpans, comfortable, pcOf, tonesOf } from '../../music/compose/scale';
import { fitAround, isSingleLine, vary, type VaryKind } from '../../music/compose/vary';
import type { NoteEvent } from '../../music/notes';
import { barTicks } from '../../music/timing';
import { chordSymbol, noteName, prefersFlats, uid, type Chord, type Complexity } from '../../music/theory';
import { pitchName } from '../pianoroll/names';
import { LIMITS, partNotes, sectionTicks, updatePlayback, type Project, type Section, type Track } from '../../state/project';

export type WriteKind = 'chords' | 'melody' | 'harmony' | 'bass' | 'accompaniment' | 'variation';
export type Where = 'section' | 'loop' | 'selection';
export type Spread = 'narrow' | 'comfortable' | 'wide';
export interface Range { start: number; end: number }

export interface ComposeOptions {
  cadence: CadenceChoice; harmonicRhythm: HarmonicRhythm; complexity: Complexity;
  /** Track whose notes the chords should fit, or null to write them freely. */
  fit: string | null;
  contour: Contour; density: Density; spread: Spread; ending: Ending;
  side: 'below' | 'above';
  bass: BassPattern; comp: CompPattern; vary: VaryKind;
}

export interface ComposeRequest {
  kind: WriteKind;
  where: Where;
  sectionId: string;
  /** Track to write on. Not used for chords. */
  trackId: string;
  /** Set when that track is to be made: it is added in the same step as the notes. */
  newTrack?: Track;
  /** Track that holds the melody a harmony line follows. */
  sourceId: string;
  range: Range;
  /** The chosen notes, when `where` is the selection or a variation is written. */
  noteIds: string[];
  options: ComposeOptions;
}

export type Idea =
  | { chords: ChordDraft[]; fresh: boolean[]; bars: number; fit: number | null; cadence: string | null; numerals: string[] }
  | { notes: NoteDraft[]; range: Range; /** Notes these take the place of. Null means whatever starts in the range. */ removes: string[] | null };
export type Written = Idea | { reason: string };
export const isIdea = (w: Written): w is Idea => !('reason' in w);
export const isChordIdea = (w: Idea): w is Extract<Idea, { chords: ChordDraft[] }> => 'chords' in w;

export const sectionIndex = (p: Project, id: string) => p.sections.findIndex((s) => s.id === id);
const inRange = (n: NoteEvent, r: Range) => n.start >= r.start && n.start < r.end;
/** Kinds that are one line of notes, so they must not sound over themselves. */
const SINGLE: WriteKind[] = ['melody', 'harmony', 'bass'];
/** Writing on the melody's own track always adds: the harmony belongs beside it, not instead of it. */
export const alwaysAdds = (r: ComposeRequest) => r.kind === 'harmony' && r.trackId === r.sourceId;

const trackOf = (p: Project, r: ComposeRequest) => p.tracks.find((t) => t.id === r.trackId) ?? r.newTrack;
const selected = (s: Section, r: ComposeRequest, trackId = r.trackId) => { const ids = new Set(r.noteIds); return partNotes(s, trackId).filter((n) => ids.has(n.id)); };

/** The range a new line should keep to. */
export function pitchRange(r: ComposeRequest, track: Track): [number, number] {
  const [lo, hi] = r.kind === 'bass' && track.clef === 'bass' ? comfortable('bass') : comfortable(track.instrument);
  if (r.kind !== 'melody') return [lo, hi];
  const mid = (lo + hi) / 2, half = { narrow: 5, comfortable: 9, wide: 14 }[r.options.spread];
  return [Math.max(lo, Math.round(mid - half)), Math.min(hi, Math.round(mid + half))];
}

export function writeIdea(p: Project, r: ComposeRequest, seed: number): Written {
  const s = p.sections[sectionIndex(p, r.sectionId)];
  if (!s) return { reason: 'This section is no longer in the song.' };
  const { timeSig: ts, tonic, mode } = p, o = r.options, bar = barTicks(ts);
  if (r.kind === 'chords') {
    const melody = o.fit ? partNotes(s, o.fit) : undefined;
    const written = writeChords(s.chords, {
      tonic, mode, ts, genre: p.genre, complexity: o.complexity, cadence: o.cadence, rhythm: o.harmonicRhythm, seed, melody,
      range: r.where === 'section' ? { start: 0, end: Infinity } : r.range,
      until: r.where === 'section' ? r.range.end : Math.max(r.range.end, chordSpans(s.chords).at(-1)?.end ?? 0),
    });
    if (!written.fresh.some(Boolean)) return { reason: 'Every chord here is locked or crosses the edge of the range. Unlock a chord to write a new one.' };
    if (written.chords.length > LIMITS.chordsPerSection) return { reason: `A section holds up to ${LIMITS.chordsPerSection} chords. Write fewer bars, or change chords less often.` };
    const { chords, fresh, fit, cadence, numerals } = written;
    return { chords, fresh, fit, cadence, numerals, bars: Math.min(LIMITS.bars, Math.max(1, Math.ceil(r.where === 'section' ? r.range.end / bar : s.bars))) };
  }
  const track = trackOf(p, r);
  if (!track) return { reason: 'That track is no longer in the song.' };
  const [low, high] = pitchRange(r, track);
  const spans = chordSpans(s.chords);
  const picked = r.where === 'selection' || r.kind === 'variation' ? selected(s, r) : null;
  if (r.kind !== 'harmony' && picked && !picked.length) return { reason: 'The notes this was written from are no longer there.' };
  const context: LineContext = { tonic, mode, ts, spans, start: r.range.start, end: r.range.end, low, high, seed };

  if (r.kind === 'variation' && picked) {
    // A variation may go wherever the original went, even past the comfortable range.
    const lo = Math.min(low, ...picked.map((n) => n.pitch)), hi = Math.max(high, ...picked.map((n) => n.pitch));
    const out = vary(o.vary, picked, { ...context, low: lo, high: hi, contour: o.contour, length: sectionTicks(s, ts) });
    if ('reason' in out) return out;
    const ids = new Set(r.noteIds), rest = partNotes(s, r.trackId).filter((n) => !ids.has(n.id));
    if (out.range) return { notes: out.notes, range: out.range, removes: null };
    const notes = fitAround(out.notes, rest, isSingleLine(partNotes(s, r.trackId)));
    return notes.length ? { notes, range: r.range, removes: r.noteIds } : { reason: 'The notes around these leave no room for a variation.' };
  }

  let notes: NoteDraft[];
  if (r.kind === 'melody') {
    const outside = partNotes(s, r.trackId).filter((n) => (picked ? !r.noteIds.includes(n.id) : !inRange(n, r.range)));
    const before = outside.filter((n) => n.start < r.range.start).sort((a, b) => b.start - a.start)[0];
    const after = outside.filter((n) => n.start >= r.range.end).sort((a, b) => a.start - b.start)[0];
    notes = writeMelody({ ...context, density: o.density, contour: o.contour, ending: o.ending, before: before?.pitch, after: after?.pitch });
  } else if (r.kind === 'harmony') {
    const source = r.where === 'selection' ? selected(s, r, r.sourceId) : partNotes(s, r.sourceId).filter((n) => inRange(n, r.range));
    if (!source.length) return { reason: 'There are no notes here to write a harmony for.' };
    notes = writeSecondVoice(source, { ...context, side: o.side });
    if (!notes.length) return { reason: `There is no room ${o.side} the melody in the range of this instrument.` };
  } else if (r.kind === 'bass') notes = writeBass({ ...context, pattern: o.bass });
  else notes = writeComping({ ...context, pattern: o.comp });
  if (picked && r.kind !== 'harmony') {
    const part = partNotes(s, r.trackId), ids = new Set(r.noteIds);
    notes = fitAround(notes, part.filter((n) => !ids.has(n.id)), isSingleLine(part));
  }
  if (!notes.length) return { reason: 'The notes around this range leave no room.' };
  return { notes, range: r.range, removes: picked && r.kind !== 'harmony' ? r.noteIds : null };
}

export type Placing = 'replace' | 'add';

/** The notes of a part before and after an idea goes in. */
export function place(p: Project, r: ComposeRequest, idea: Extract<Idea, { notes: NoteDraft[] }>, how: Placing): { stay: NoteEvent[]; add: NoteDraft[] } {
  const part = partNotes(p.sections[sectionIndex(p, r.sectionId)], r.trackId);
  const ids = idea.removes && new Set(idea.removes);
  const replace = how === 'replace' && !alwaysAdds(r);
  const stay = replace || ids ? part.filter((n) => (ids ? !ids.has(n.id) : !inRange(n, idea.range))) : part;
  return { stay, add: ids ? idea.notes : fitAround(idea.notes, stay, replace && SINGLE.includes(r.kind)) };
}

export interface Applied { project: Project; noteIds: string[]; chordId: string | null }

/** The song with the idea in it, or a reason it does not fit. Nothing outside the target changes. */
export function applyIdea(p: Project, r: ComposeRequest, idea: Idea, how: Placing, muteBand = false): Applied | { reason: string } {
  const at = sectionIndex(p, r.sectionId);
  if (at < 0) return { reason: 'This section is no longer in the song.' };
  const into = (fn: (s: Section) => Section): Project => ({ ...p, sections: p.sections.map((s, i) => (i === at ? fn(s) : s)) });
  if (isChordIdea(idea)) {
    const chords = idea.chords.map((c): Chord => (c.id ? (c as Chord) : { ...c, id: uid() }));
    return { project: into((s) => ({ ...s, chords, bars: idea.bars })), noteIds: [], chordId: chords[idea.fresh.indexOf(true)]?.id ?? null };
  }
  const known = p.tracks.some((t) => t.id === r.trackId);
  if (!known && !r.newTrack) return { reason: 'That track is no longer in the song.' };
  if (!known && p.tracks.length >= LIMITS.tracks) return { reason: `A song holds up to ${LIMITS.tracks} tracks. Write on a track you already have.` };
  const { stay, add } = place(p, r, idea, how);
  if (!add.length) return { reason: 'The notes already there leave no room. Choose Replace, or write on another track.' };
  if (stay.length + add.length > LIMITS.notesPerPart) return { reason: `One section of a track holds up to ${LIMITS.notesPerPart.toLocaleString('en-GB')} notes.` };
  const fresh = add.map((n) => ({ ...n, id: uid() }));
  let project = into((s) => ({ ...s, notes: { ...s.notes, [r.trackId]: [...stay, ...fresh].sort((a, b) => a.start - b.start || a.pitch - b.pitch) } }));
  if (!known && r.newTrack) project = { ...project, tracks: [...project.tracks, r.newTrack] };
  const channel = bandTwin(r.kind);
  if (muteBand && channel) project = updatePlayback(project, { mute: { ...project.playback.mute, [channel]: true } });
  return { project, noteIds: fresh.map((n) => n.id), chordId: null };
}

/** The band part that plays the same role, which would double what is written. */
export const bandTwin = (kind: WriteKind): 'bass' | 'chords' | null => (kind === 'bass' ? 'bass' : kind === 'accompaniment' ? 'chords' : null);
export const bandIsPlaying = (p: Project, kind: WriteKind): boolean => {
  const c = bandTwin(kind);
  return !!c && !p.playback.mute[c] && p.playback.mix[c] > 0 && (c !== 'bass' || p.playback.bass !== 'off');
};

/**
 * Everything an idea was worked out from, as text. When this changes, the idea no longer fits the song.
 * Volume, lyrics, other tracks and the notes being replaced are left out, because they do not matter to it.
 */
export function basis(p: Project, r: ComposeRequest): string {
  const s = p.sections[sectionIndex(p, r.sectionId)];
  if (!s) return 'gone';
  const { tonic, mode, timeSig } = p;
  const slim = (n: NoteEvent) => [n.start, n.dur, n.pitch];
  const harmony = s.chords.map((c) => [c.root, c.quality, c.bass ?? null, c.beats]);
  const base = [tonic, mode, timeSig.num, timeSig.den];
  if (r.kind === 'chords') {
    const spans = chordSpans(s.chords);
    const stays = s.chords.flatMap((c, i) => (c.locked || (r.where !== 'section' && (spans[i].start < r.range.start || spans[i].end > r.range.end)) ? [[c.id, spans[i].start, ...harmony[i]]] : []));
    return JSON.stringify([base, p.genre, stays, r.options.fit ? partNotes(s, r.options.fit).map(slim) : null]);
  }
  const track = trackOf(p, r);
  const part = partNotes(s, r.trackId), ids = new Set(r.noteIds);
  const outside = part.filter((n) => !inRange(n, r.range)).map(slim);
  const lean = [base, harmony, track ? [track.instrument, track.clef] : 'gone', sectionTicks(s, timeSig) >= r.range.end];
  if (r.kind === 'variation' || (r.where === 'selection' && r.kind !== 'harmony')) return JSON.stringify([lean, sectionTicks(s, timeSig), part.map((n) => [...slim(n), ids.has(n.id)])]);
  if (r.kind === 'harmony') return JSON.stringify([lean, topLine(r.where === 'selection' ? selected(s, r, r.sourceId) : partNotes(s, r.sourceId).filter((n) => inRange(n, r.range))).map(slim)]);
  return JSON.stringify([lean, r.kind === 'melody' ? outside : null]);
}

// ---------- plain facts about an idea ----------

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What an idea holds, in words that can be checked against the notes. */
export function describe(p: Project, r: ComposeRequest, idea: Idea): string {
  const key = { tonic: p.tonic, mode: p.mode }, flats = prefersFlats(p.tonic, p.mode);
  if (isChordIdea(idea)) {
    const fit = idea.fit === null ? '' : `${Math.round(idea.fit * 100)}% of the melody is on chord notes. `;
    const kept = idea.fresh.filter((f) => !f).length;
    return `${fit}${idea.cadence ? `${idea.cadence}.` : ''}${kept ? ` ${plural(kept, 'chord')} kept.` : ''}`.trim();
  }
  const { notes } = idea, pitches = notes.map((n) => n.pitch);
  const lo = Math.min(...pitches), hi = Math.max(...pitches);
  const s = p.sections[sectionIndex(p, r.sectionId)], spans = chordSpans(s?.chords ?? []);
  const compass = lo === hi ? `all on ${pitchName(lo, flats)}` : `${pitchName(lo, flats)} to ${pitchName(hi, flats)}`;
  const onChord = notes.filter((n) => tonesOf(chordAt(spans, n.start), key).has(pcOf(n.pitch))).length;
  const last = [...notes].sort((a, b) => a.start - b.start || a.pitch - b.pitch).at(-1)!;
  const tail = r.kind === 'melody' || (r.kind === 'variation' && idea.removes === null) ? ` Ends on ${noteName(pcOf(last.pitch), flats)}.` : '';
  return `${plural(notes.length, 'note')}, ${compass}. ${onChord === notes.length ? 'All chord notes.' : `${plural(onChord, 'chord note')}, ${notes.length - onChord} between.`}${tail}`;
}

export const chordNames = (p: Project, idea: Extract<Idea, { chords: ChordDraft[] }>) => idea.chords.map((c) => chordSymbol(c, prefersFlats(p.tonic, p.mode), { tonic: p.tonic, mode: p.mode }));

// ---------- where to write ----------

/** The whole bars of the open section that a loop over song ticks covers, or why there are none. */
export function loopRange(loop: Range | null, segment: { start: number; length: number } | undefined, p: Project): Range | { reason: string } {
  if (!loop) return { reason: 'Set a loop range on the arrangement ruler to use it here.' };
  if (!segment) return { reason: 'The loop range does not cover this section.' };
  const start = Math.max(0, loop.start - segment.start), end = Math.min(segment.length, loop.end - segment.start);
  if (end <= start) return { reason: 'The loop range does not cover this section.' };
  const bar = barTicks(p.timeSig);
  return { start: Math.floor(start / bar) * bar, end: Math.min(Math.max(segment.length, bar), ceilBar(end, p.timeSig)) };
}
/** From the first chosen note to the end of the last one. */
export function selectionRange(notes: readonly NoteEvent[]): Range | null {
  if (!notes.length) return null;
  return { start: Math.min(...notes.map((n) => n.start)), end: Math.max(...notes.map((n) => n.start + n.dur)) };
}
