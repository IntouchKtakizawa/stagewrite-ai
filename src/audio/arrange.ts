// Turns a song into the exact list of notes that is heard. Playback, MIDI export and audio
// export all read this list, so what is exported is what was playing.
import { bassNote, findShapes, pianoVoicing, shapeNotes } from '../music/voicings';
import { QUALITIES, type Chord } from '../music/theory';
import { tempoOf, type TempoMap } from '../music/tempo';
import { metresFrom, type Metres } from '../music/metre';
import { groupStarts, barTicks, isCompound, PPQ, STEP_TICKS, stepsPerBar, type TimeSignature } from '../music/timing';
import { BAND_CHANNELS, CONTROL, sectionSig, sectionTicks, type AudioClip, type Patch, type Project, type Section } from '../state/schema';
import { hasTouch, type NoteTouch, type Performance } from '../state/performance';
import { infoOf } from './library/catalogue';
import { soundsOf } from './library/assign';
import { arpeggiate } from './arpeggio';
import { controlLines, pedalled, type Moves } from './controls';
import { patternNotes } from './patterns';
import { DRUM_VOICES, fitDrums, INSTRUMENTS, type ChordInstrument, type DrumPattern, type DrumVoice, type InstrumentId } from './presets';

export interface RenderedNote {
  tick: number;
  /** Ticks that it sounds. */
  dur: number;
  /** Ticks that its key was down, when the pedal makes it sound for longer. */
  held?: number;
  pitch: number;
  /** 0..1 */
  vel: number;
  /** 'chords', 'bass', 'drums' or a track id. */
  channel: string;
  instrument: InstrumentId | 'drums';
  drum?: DrumVoice | 'crash';
  /** Strum spread: constant time, not musical time. */
  delay?: number;
  /** Of a step of a drum pattern: semitones above its pad, and how far to the left or right of it. */
  tune?: number;
  pan?: number;
  /** What its writer said about how it is played. */
  touch?: NoteTouch;
}

export interface Segment { sectionIndex: number; sectionId: string; pass: number; start: number; length: number }
export interface ChordSpan { sectionIndex: number; chordIndex: number; start: number; length: number; chord: Chord }

export interface Arrangement {
  /** Sorted by tick. */
  notes: RenderedNote[];
  segments: Segment[];
  chords: ChordSpan[];
  total: number;
  timeSig: TimeSignature;
  /** Where the metre changes. The first one holds from the start. */
  metres: Metres;
  /** Recordings by the place they start. Muted ones are left out. */
  clips?: readonly AudioClip[];
  /** Sounds of tracks that do not use a built-in instrument. */
  patches?: Readonly<Record<string, Patch>>;
  /** Pedals and wheels, by channel. */
  moves?: Moves;
  /** Channels that are played from a recording of themselves. */
  frozen?: readonly string[];
  /** How the notes are played: see performance/index.ts. Missing when they sound just as they are. */
  played?: { performance?: Performance; tempo: TempoMap; swing: number; /** Sections, by channel, with a sustain pedal that somebody played or drew. */ pedals: Readonly<Record<string, readonly string[]>>; /** False when the user has switched the human touch off. */ human: boolean; /** Kicks of drums that are frozen, and so no longer among the notes. */ kicks?: readonly number[] };
}

/** Last tick at which a recording or a pattern still sounds. */
export function studioEnd(p: Pick<Project, 'clips' | 'blocks' | 'bpm' | 'tempo'>): number {
  const tempo = tempoOf(p);
  let end = 0;
  for (const c of p.clips) end = Math.max(end, tempo.after(c.start, c.length));
  for (const b of p.blocks) end = Math.max(end, b.start + b.length);
  return end;
}

export function voicingFor(chord: Chord, instrument: ChordInstrument, prev?: number[]): number[] {
  const kind = INSTRUMENTS[instrument].kind;
  if (kind !== 'guitar' && kind !== 'ukulele') return pianoVoicing(chord, prev);
  const shape = findShapes(chord, kind)[0];
  return shape ? shapeNotes(shape, kind) : pianoVoicing(chord);
}

/** Where every section and chord falls on the song's timeline. Cheap; use it for drawing. */
export function layoutSong(p: Written): Pick<Arrangement, 'segments' | 'chords' | 'total' | 'timeSig' | 'metres'> {
  const segments: Segment[] = [];
  const chords: ChordSpan[] = [];
  let at = 0;
  p.sections.forEach((s, sectionIndex) => {
    const length = sectionLength(s, p.timeSig);
    for (let pass = 0; pass < s.repeat; pass++) {
      segments.push({ sectionIndex, sectionId: s.id, pass, start: at, length });
      let t = at;
      s.chords.forEach((chord, chordIndex) => {
        chords.push({ sectionIndex, chordIndex, start: t, length: chord.beats * PPQ, chord });
        t += chord.beats * PPQ;
      });
      at += length;
    }
  });
  // Recordings may go on after the last section. The song then lasts to the end of their last bar.
  const metres = metresFrom(segments.map((s) => ({ start: s.start, ts: sectionSig(p, p.sections[s.sectionIndex]) })), p.timeSig), end = p.clips?.length || p.blocks?.length ? studioEnd(p) : 0;
  const bar = barTicks(metres[metres.length - 1].ts);
  return { segments, chords, total: end > at ? at + Math.ceil((end - at) / bar - 1e-6) * bar : at, timeSig: p.timeSig, metres };
}

/** Strum hits as [step, up-stroke, velocity], repeated every bar from the start of a chord. */
function strumPattern(ts: TimeSignature): [number, boolean, number][] {
  const steps = stepsPerBar(ts);
  if (ts.num === 4 && ts.den === 4) return [[0, false, 0.8], [4, false, 0.6], [6, true, 0.45], [10, true, 0.5], [12, false, 0.6], [14, true, 0.45]];
  const pulse = isCompound(ts) ? 6 : 4;
  const out: [number, boolean, number][] = [];
  for (let s = 0; s < steps; s += 2) {
    if (s % pulse === 0) out.push([s, false, s === 0 ? 0.8 : 0.6]);
    else if (s % pulse === pulse - 2) out.push([s, true, 0.45]);
  }
  return out;
}

/** A felt beat under a chord, in steps from the start of the chord. */
interface Felt { st: number; len: number; /** Place among the beats of its bar, 0 for the first. */ nth: number; last: boolean }
/** The felt beats a chord covers, counted from the bar. A chord that starts between two of them begins with what is left of one. */
function feltUnder(ts: TimeSignature, from: number, steps: number): Felt[] {
  const starts = groupStarts(ts).map((t) => t / STEP_TICKS), bar = stepsPerBar(ts), out: Felt[] = [];
  for (let b = Math.floor(from / bar) * bar; b < from + steps; b += bar) starts.forEach((s, nth) => {
    const a = Math.max(from, b + s), z = Math.min(from + steps, b + (starts[nth + 1] ?? bar));
    if (z > a) out.push({ st: a - from, len: z - a, nth, last: nth === starts.length - 1 });
  });
  return out;
}

// ---------- rendering, one section pass at a time ----------
//
// Songs are immutable, so a section object that has not been replaced has not changed. Each pass of a
// section is rendered to its own list and kept as long as everything that shapes it is the same. The
// band is not quite independent from one section to the next, so `Carry` is part of that test.

/** What one pass hands to the next. */
interface Carry { voicing: number[] | undefined; arp: number }

interface Pass { key: string; drums: DrumPattern; notes: RenderedNote[]; out: Carry }

/** Passes used by the latest render. Only the latest: undo history must not keep old renders alive. */
let cache = new Map<Section, Pass[]>();

const lengths = new WeakMap<Section, { bar: number; ticks: number }>();
function sectionLength(s: Section, ts: TimeSignature): number {
  const bar = barTicks(sectionSig({ timeSig: ts }, s));
  const hit = lengths.get(s);
  if (hit?.bar === bar) return hit.ticks;
  const ticks = sectionTicks(s, ts);
  lengths.set(s, { bar, ticks });
  return ticks;
}

/** Swing bends time inside each eighth note, so band, drums, written notes and pedals all lean together. */
function swung(t: number, start: number, bar: number, swing: number): number {
  const late = swing * STEP_TICKS * 0.66;
  if (!late) return t;
  const cell = STEP_TICKS * 2;
  // Counted from the bar, because a bar of 7/16 is not a whole number of eighths. The odd sixteenth at its end stays straight.
  const inBar = (t - start) % bar, x = inBar % cell;
  if (inBar - x + cell > bar) return t;
  return Math.round(t - x + (x <= STEP_TICKS ? (x * (STEP_TICKS + late)) / STEP_TICKS : STEP_TICKS + late + ((x - STEP_TICKS) * (STEP_TICKS - late)) / STEP_TICKS));
}

const touchOf = ({ art, string, stroke, human }: NoteTouch): NoteTouch => ({ art, string, stroke, human });

type Band = Pick<Project, 'tracks' | 'playback' | 'timeSig' | 'band'>;

function renderPass(p: Band, s: Section, seg: Segment, nextChord: Chord | undefined, carry: Carry): { notes: RenderedNote[]; out: Carry } {
  const ts = sectionSig(p, s);
  const pb = p.playback;
  const bar = barTicks(ts);
  const steps = stepsPerBar(ts);
  const pulse = isCompound(ts) ? 6 : 4;
  const notes: RenderedNote[] = [];

  const warp = (t: number) => swung(t, seg.start, bar, pb.swing);
  // The band goes on counting where a channel of it was deleted, so that the others stay as they are.
  const gone = new Set<string>(BAND_CHANNELS.filter((c) => !p.band.includes(c)));
  const push = (n: RenderedNote) => { if (gone.has(n.channel)) return; n.tick = warp(n.tick); notes.push(n); };

  const { kind } = INSTRUMENTS[pb.instrument];
  const keys = kind !== 'guitar' && kind !== 'ukulele';
  const gap = keys ? 0.003 : 0.016;
  const strum = strumPattern(ts);
  let { voicing: prev, arp } = carry;
  // A metre that says how its beats are grouped is played by them. One from an older song is played as it always was.
  const felt = ts.groups && ts.groups.length > 1 ? groupStarts(ts).map((t) => t / STEP_TICKS) : null;

  let start = seg.start;
  s.chords.forEach((chord, i) => {
    const length = chord.beats * PPQ;
    const voicing = (prev = voicingFor(chord, pb.instrument, prev));
    const hit = (at: number, dur: number, vel: number, up = false) => {
      (up ? [...voicing].reverse() : voicing).forEach((pitch, k) => push({ tick: start + at, dur, pitch, vel, channel: 'chords', instrument: pb.instrument, delay: k * gap }));
    };
    const chordSteps = length / STEP_TICKS, beats = felt && feltUnder(ts, (start - seg.start) / STEP_TICKS, chordSteps);
    if (beats) switch (pb.comp) {
      case 'sustain':
        for (const [k, b] of beats.entries()) if (!k || !b.nth) hit(b.st * STEP_TICKS, (beats.slice(k + 1).find((x) => !x.nth)?.st ?? chordSteps) * STEP_TICKS * 0.98 - b.st * STEP_TICKS * 0.98, k ? 0.6 : 0.7);
        break;
      case 'pulse':
        for (const b of beats) {
          hit(b.st * STEP_TICKS, Math.min(b.len, 4) * STEP_TICKS * 0.75, b.nth ? 0.6 : 0.75);
          if (keys) for (let st = 2; st < b.len; st += 2) hit((b.st + st) * STEP_TICKS, STEP_TICKS * 1.5, 0.45);
        }
        break;
      case 'strum':
        for (const b of beats) {
          hit(b.st * STEP_TICKS, STEP_TICKS * Math.min(4, b.len), b.nth ? 0.6 : 0.8);
          if (b.len >= 4) hit((b.st + b.len - 2) * STEP_TICKS, STEP_TICKS * 2, 0.45, true);
        }
        break;
      case 'offbeat':
        for (const b of beats) if (b.nth % 2) hit(b.st * STEP_TICKS, STEP_TICKS * 1.6, 0.6);
        break;
    }
    if (!beats || pb.comp === 'arp') switch (pb.comp) {
      case 'sustain':
        for (let at = 0; at < length; at += bar) hit(at, Math.min(bar, length - at) * 0.98, at ? 0.6 : 0.7);
        break;
      case 'pulse':
        for (let st = 0; st < chordSteps; st += 2) {
          if (st % 4 === 0) hit(st * STEP_TICKS, STEP_TICKS * 3, st % 8 === 0 ? 0.75 : 0.6);
          else if (keys) hit(st * STEP_TICKS, STEP_TICKS * 1.5, 0.45);
        }
        break;
      case 'strum':
        for (let b = 0; b < chordSteps; b += steps) for (const [st, up, vel] of strum) if (b + st < chordSteps) hit((b + st) * STEP_TICKS, STEP_TICKS * 4, vel, up);
        break;
      case 'arp': {
        const seq = [...voicing, ...voicing.slice(1, -1).reverse()];
        for (let st = 0; st < chordSteps; st += 2) push({ tick: start + st * STEP_TICKS, dur: STEP_TICKS * 3, pitch: seq[arp++ % seq.length], vel: 0.6, channel: 'chords', instrument: pb.instrument });
        break;
      }
      case 'offbeat':
        for (let st = pulse; st < chordSteps; st += pulse * 2) hit(st * STEP_TICKS, STEP_TICKS * 1.6, 0.6);
        break;
    }

    const root = bassNote(chord);
    const bass = (st: number, len: number, vel: number, pitch = root) => push({ tick: start + st * STEP_TICKS, dur: len * STEP_TICKS, pitch, vel, channel: 'bass', instrument: 'bass' });
    const target = bassNote(s.chords[i + 1] ?? nextChord ?? chord);
    const tones = QUALITIES[chord.quality].intervals;
    const third = tones.find((n) => n === 3 || n === 4) ?? 4, fifth = tones.find((n) => n >= 6 && n <= 8) ?? 7;
    const line = [root, root + third, root + fifth, root + 12];
    if (beats) switch (pb.bass) {
      case 'root':
        // Held through the bar, and struck again on its last beat.
        for (const [k, b] of beats.entries()) if (!k || !b.nth || b.last) bass(b.st, ((beats.slice(k + 1).find((x) => !x.nth || x.last)?.st ?? chordSteps) - b.st) * 0.9, !k || !b.nth ? 0.8 : 0.65);
        break;
      case 'eighths':
        for (const b of beats) for (let st = 0; st < b.len; st += 2) bass(b.st + st, Math.min(2, b.len - st) * 0.85, st ? 0.6 : 0.8);
        break;
      case 'fifths':
        for (const b of beats) bass(b.st, b.len * 0.88, b.nth ? 0.65 : 0.8, b.nth % 2 ? root + fifth : root);
        break;
      case 'walk':
        beats.forEach((b, q) => bass(b.st, b.len * 0.9, 0.75, q === beats.length - 1 && q ? target + (target > root ? -1 : 1) : line[q % 4]));
        break;
    } else switch (pb.bass) {
      case 'root':
        bass(0, Math.min(8, chordSteps) * 0.9, 0.8);
        for (let st = 8; st < chordSteps; st += 16) bass(st, Math.min(7, chordSteps - st), 0.65);
        break;
      case 'eighths':
        for (let st = 0; st < chordSteps; st += 2) bass(st, 1.7, st % 4 === 0 ? 0.8 : 0.6);
        break;
      case 'fifths':
        for (let st = 0; st < chordSteps; st += 4) bass(st, 3.5, st % 8 === 0 ? 0.8 : 0.65, st % 8 === 0 ? root : root + 7);
        break;
      case 'walk': {
        for (let st = 0, q = 0; st < chordSteps; st += 4, q++) bass(st, 3.6, 0.75, st + 4 >= chordSteps ? target + (target > root ? -1 : 1) : line[q % 4]);
        break;
      }
    }
    start += length;
  });

  for (const t of p.tracks) {
    if (t.kind === 'audio') continue;
    const list = t.arp ? arpeggiate(s.notes[t.id] ?? [], t.arp, seg.length) : s.notes[t.id] ?? [], long = pedalled(list, s.controls?.[t.id], seg.length);
    for (const n of list) {
      const dur = Math.min(n.dur, seg.length - n.start), ring = long.get(n);
      if (n.start < seg.length) push({ tick: seg.start + n.start, dur: ring ?? dur, ...(ring ? { held: dur } : {}), pitch: n.pitch, vel: n.vel / 127, channel: t.id, instrument: t.instrument, ...(hasTouch(n) ? { touch: touchOf(n) } : {}) });
    }
  }

  if (pb.drumsOn) {
    const drum = (at: number, voice: DrumVoice | 'crash', vel: number) => push({ tick: seg.start + at, dur: STEP_TICKS / 2, pitch: 0, vel, channel: 'drums', instrument: 'drums', drum: voice });
    const segSteps = seg.length / STEP_TICKS;
    // A section without a beat of its own plays that of the song, which is in the metre of the song. In another metre it plays as much of it as fits, or goes round it again.
    const beat = s.drums ?? pb.drums, kit = beat.kick.length === steps ? beat : fitDrums(beat, steps);
    drum(0, 'crash', 0.8);
    const strong = (step: number) => (felt ? felt.includes(step) : step % 4 === 0), fill = felt && segSteps % steps === 0 ? steps - felt[felt.length - 1] : pulse;
    for (let at = 0; at < segSteps; at++) {
      const step = at % steps;
      // A fill on the last beat of a section, when the section is long enough to have one.
      if (at >= segSteps - fill && segSteps > steps) { drum(at * STEP_TICKS, at % 2 === 0 ? 'tom' : 'snare', 0.75); continue; }
      for (const v of DRUM_VOICES) {
        if (!kit[v][step] || (at === 0 && (v === 'hat' || v === 'ride'))) continue;
        drum(at * STEP_TICKS, v, strong(step) ? 1 : 0.78);
      }
    }
  }

  notes.sort((a, b) => a.tick - b.tick);
  return { notes, out: { voicing: prev, arp } };
}

/** The parts of a song that decide its notes. A caller that keeps a memo gives exactly these, so that a new one cannot be forgotten. */
export type Written = Pick<Project, 'sections' | 'tracks' | 'playback' | 'timeSig' | 'bpm' | 'tempo' | 'clips' | 'blocks' | 'patterns' | 'band' | 'tonic' | 'mode' | 'performance'>;

/**
 * Every note of the song. Passes that have not changed since the last call are reused, so an edit
 * costs about as much as the section it is in.
 */
export function renderArrangement(p: Written): Arrangement {
  const layout = layoutSong(p);
  const pb = p.playback;
  // Everything outside the section that shapes its sound. Levels, pan, names and mutes are mixing, not notes.
  const shared = JSON.stringify([
    p.timeSig.num, p.timeSig.den, p.timeSig.groups, pb.instrument, pb.comp, pb.bass, pb.swing, pb.drumsOn, p.band, p.tracks.map((t) => [t.id, t.instrument, t.arp]),
  ]);
  const next = new Map<Section, Pass[]>();
  const nextRoots = followingChords(p.sections, layout.segments);
  const lists: RenderedNote[][] = [];
  const patterns = p.blocks?.length ? patternNotes(p) : [];
  let carry: Carry = { voicing: undefined, arp: 0 };
  let size = 0;

  layout.segments.forEach((seg, i) => {
    const s = p.sections[seg.sectionIndex];
    const following = nextRoots[i];
    const key = `${shared}|${seg.start}|${carry.voicing ?? ''}|${carry.arp}|${following ? bassNote(following) : ''}`;
    const fits = (x: Pass) => x.key === key && x.drums === pb.drums;
    let pass = cache.get(s)?.find(fits) ?? next.get(s)?.find(fits);
    if (!pass) pass = { key, drums: pb.drums, ...renderPass(p, s, seg, following, carry) };
    const used = next.get(s);
    if (used) used.push(pass); else next.set(s, [pass]);
    lists.push(pass.notes);
    size += pass.notes.length;
    carry = pass.out;
  });
  cache = next;

  const notes = new Array<RenderedNote>(size + patterns.length);
  let at = 0;
  for (const list of lists) for (const n of list) notes[at++] = n;
  if (patterns.length) { for (const n of patterns) notes[at++] = n; notes.sort((a, b) => a.tick - b.tick); }
  const patches = soundsOf(p), moves = controlLines(p.sections, layout.segments, p.tracks, [pb.swing, ...p.sections.map((s) => barTicks(sectionSig(p, s)))], (s, seg, t) => swung(t, seg.start, barTicks(sectionSig(p, s)), pb.swing));
  return {
    ...layout, notes,
    clips: (p.clips ?? []).filter((c) => !c.mute).sort((a, b) => a.start - b.start),
    patches: Object.keys(patches).length ? patches : NO_PATCHES,
    ...(p.performance || Object.values(patches).some((x) => x.type === 'samples' && infoOf(x.set)) ? { played: { performance: p.performance, tempo: tempoOf(p), swing: pb.swing, pedals: Object.fromEntries(p.tracks.map((t) => [t.id, p.sections.filter((s) => s.controls?.[t.id]?.some((x) => x.control === CONTROL.sustain)).map((s) => s.id)])), human: pb.humanize } } : {}),
    ...(moves ? { moves } : {}),
  };
}

const NO_PATCHES: Readonly<Record<string, Patch>> = {};

/** For each pass, the first chord heard after it. The last pass looks round to the start of the song. */
function followingChords(sections: Section[], segments: Segment[]): (Chord | undefined)[] {
  const out = new Array<Chord | undefined>(segments.length);
  let ahead = sections.find((s) => s.chords.length && s.repeat > 0)?.chords[0];
  for (let i = segments.length - 1; i >= 0; i--) {
    out[i] = ahead;
    ahead = sections[segments[i].sectionIndex].chords[0] ?? ahead;
  }
  return out;
}

/** The chord span that has started most recently at `tick`. */
export function chordSpanAt(a: Pick<Arrangement, 'chords'>, tick: number): ChordSpan | undefined {
  let lo = 0, hi = a.chords.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (a.chords[mid].start <= tick) lo = mid + 1; else hi = mid; }
  return a.chords[lo - 1];
}

/** Index of the first item at or after `tick`. */
export function firstAt(notes: readonly { tick: number }[], tick: number): number {
  let lo = 0, hi = notes.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (notes[mid].tick < tick) lo = mid + 1; else hi = mid; }
  return lo;
}

export const segmentAt = (a: Pick<Arrangement, 'segments'>, tick: number): Segment | undefined => {
  let lo = 0, hi = a.segments.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (a.segments[mid].start <= tick) lo = mid; else hi = mid - 1; }
  return a.segments[lo];
};
