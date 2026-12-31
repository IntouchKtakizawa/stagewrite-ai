// Standard MIDI File (format 1) writer. Reading is in midiParse.ts.
import { tempoOf } from '../music/tempo';
import type { ModeId } from '../music/theory';
import { writtenSignatures } from '../music/metre';
import { PPQ, pulseTicks } from '../music/timing';
import { CONTROL, noteTracks, type Project, type Section } from '../state/schema';
import type { Arrangement, RenderedNote } from './arrange';
import { BEND_RANGE, type ControlLine } from './controls';
import { mixLevels } from './mix';
import { soundOf } from './instruments/programs';
import { INSTRUMENT_INFO, instrumentLabel, type DrumVoice } from './presets';

const DRUM_NOTES: Record<DrumVoice | 'crash', number> = { kick: 36, snare: 38, hat: 42, open: 46, ride: 51, tom: 45, crash: 49 };
/** The key that stands for a drum in a MIDI file and in the kits. */
export const hitKeyOf = (drum: DrumVoice | 'crash'): number => DRUM_NOTES[drum];
const DRUM_CHANNEL = 9;

/** A growing byte list. Plain arrays with spread overflow the stack on long songs. */
class Bytes {
  private buf = new Uint8Array(4096);
  length = 0;
  push(...bytes: number[]) { this.append(bytes); }
  append(bytes: ArrayLike<number>) {
    if (this.length + bytes.length > this.buf.length) {
      const bigger = new Uint8Array(Math.max(this.buf.length * 2, this.length + bytes.length));
      bigger.set(this.buf.subarray(0, this.length));
      this.buf = bigger;
    }
    this.buf.set(bytes, this.length);
    this.length += bytes.length;
  }
  /** Variable-length quantity: seven bits per byte, highest first. */
  vlq(n: number) {
    const out = [n & 0x7f];
    for (let v = Math.floor(n / 128); v > 0; v = Math.floor(v / 128)) out.unshift((v & 0x7f) | 0x80);
    this.append(out);
  }
  u32(n: number) { this.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255); }
  done() { return this.buf.slice(0, this.length); }
}

interface Ev { tick: number; /** Order among events at the same tick. */ rank: number; data: number[] }

const RANK = { meta: 0, setup: 1, off: 2, on: 3 };
const text = (type: number, s: string): number[] => {
  const b = new Bytes();
  const bytes = new TextEncoder().encode(s);
  b.push(0xff, type);
  b.vlq(bytes.length);
  b.append(bytes);
  return [...b.done()];
};

function writeTrack(out: Bytes, events: Ev[], end: number) {
  events.sort((a, b) => a.tick - b.tick || a.rank - b.rank);
  const t = new Bytes();
  let last = 0;
  for (const e of events) {
    t.vlq(e.tick - last);
    t.append(e.data);
    last = e.tick;
  }
  t.vlq(Math.max(0, end - last));
  t.push(0xff, 0x2f, 0x00);
  out.push(0x4d, 0x54, 0x72, 0x6b);
  out.u32(t.length);
  out.append(t.done());
}

/**
 * MIDI cannot hold the same key down twice on one channel: the first note-off would end both notes.
 * A repeated note therefore ends the one before it, and exact doubles become one note.
 */
function untangle(notes: readonly RenderedNote[]): { start: number; end: number; pitch: number; vel: number }[] {
  const out: { start: number; end: number; pitch: number; vel: number }[] = [];
  const held = new Map<number, (typeof out)[number]>();
  for (const n of notes) {
    const pitch = n.drum ? DRUM_NOTES[n.drum] : n.pitch;
    const start = Math.max(0, Math.round(n.tick));
    const end = Math.max(start + 1, Math.round(n.tick + (n.held ?? n.dur)));
    const vel = Math.min(127, Math.max(1, Math.round(n.vel * 127)));
    const before = held.get(pitch);
    if (before && before.start === start) { before.end = Math.max(before.end, end); before.vel = Math.max(before.vel, vel); continue; }
    if (before && before.end > start) before.end = start;
    const x = { start, end, pitch, vel };
    held.set(pitch, x);
    out.push(x);
  }
  return out;
}

/** The events of pedals and wheels. How far the pitch wheel goes comes first, for those that it is not usual for. */
function writeMoves(ch: number, lines: readonly ControlLine[], bend: number): Ev[] {
  const ev: Ev[] = [], cc = (tick: number, control: number, value: number) => ev.push({ tick, rank: RANK.setup, data: [0xb0 | ch, control, value] });
  if (bend !== BEND_RANGE && lines.some((l) => l.control === CONTROL.bend)) for (const [control, value] of [[101, 0], [100, 0], [6, bend], [38, 0], [101, 127], [100, 127]]) cc(0, control, value);
  for (const { control, points } of lines) {
    let last = -1;
    for (const p of points) {
      const tick = Math.round(p.tick), value = control === CONTROL.bend ? Math.min(16383, Math.round(p.value * 16384)) : Math.round(p.value * 127);
      if (value === last) continue;
      last = value;
      if (control === CONTROL.bend) ev.push({ tick, rank: RANK.setup, data: [0xe0 | ch, value & 127, value >> 7] });
      else if (control === CONTROL.pressure) ev.push({ tick, rank: RANK.setup, data: [0xd0 | ch, value] });
      else cc(tick, control, value);
    }
  }
  return ev;
}

const RELATIVE_MAJOR: Record<ModeId, number> = { major: 0, lydian: 7, mixolydian: 5, minor: 3, dorian: 10, phrygian: 8, harmonic: 3 };
/** Sharps (positive) or flats (negative) in a key's signature. */
export function keySignature(tonic: number, mode: ModeId): number {
  const fifths = (((tonic + RELATIVE_MAJOR[mode]) * 7) % 12 + 12) % 12;
  return fifths > 5 ? fifths - 12 : fifths;
}

export type MidiSong = Pick<Project, 'bpm' | 'timeSig' | 'tracks' | 'playback' | 'name'> & Partial<Pick<Project, 'tonic' | 'mode' | 'markers'>> & { sections?: readonly Pick<Section, 'name' | 'key'>[] };

export interface MidiOptions {
  /** Include the chords, bass and drums the band plays. On unless switched off. */
  band?: boolean;
}

/** Write what is played: the band parts and every written track, muted or not. */
export function buildMidi(arr: Arrangement, song: MidiSong, { band = true }: MidiOptions = {}): Uint8Array<ArrayBuffer> {
  const total = Math.round(arr.total);
  const byChannel = new Map<string, RenderedNote[]>();
  for (const n of arr.notes) { const l = byChannel.get(n.channel); if (l) l.push(n); else byChannel.set(n.channel, [n]); }

  /** `program` is null for drums. */
  const parts: { id: string; name: string; program: number | null }[] = [
    ...(band ? [
      { id: 'chords', name: `Chords (${instrumentLabel(song.playback.instrument)})`, program: INSTRUMENT_INFO[song.playback.instrument].gm },
      { id: 'bass', name: 'Bass', program: INSTRUMENT_INFO.bass.gm },
      { id: 'drums', name: 'Drums', program: null },
    ] : []),
    ...noteTracks(song).map((t) => ({ id: t.id, name: t.name, program: soundOf(t).program })),
  ].filter((p) => byChannel.has(p.id));

  const conductor: Ev[] = [
    { tick: 0, rank: RANK.meta, data: text(0x03, song.name) },
    ...tempoOf(song).steps.map(({ tick, bpm }): Ev => { const t = Math.round(60_000_000 / bpm); return { tick: Math.round(tick), rank: RANK.meta, data: [0xff, 0x51, 0x03, (t >> 16) & 255, (t >> 8) & 255, t & 255] }; }),
    ...writtenSignatures(arr.metres).map(({ tick, ts }): Ev => ({ tick: Math.round(tick), rank: RANK.meta, data: [0xff, 0x58, 0x04, ts.num, Math.log2(ts.den), Math.min(255, (pulseTicks(ts) / PPQ) * 24), 8] })),
  ];
  if (song.tonic !== undefined && song.mode) {
    const own = { tonic: song.tonic, mode: song.mode };
    let last = '';
    for (const { start, key } of [{ start: 0, key: song.sections?.[arr.segments[0]?.sectionIndex]?.key ?? own }, ...arr.segments.map((s) => ({ start: s.start, key: song.sections?.[s.sectionIndex]?.key ?? own }))]) {
      const data = [keySignature(key.tonic, key.mode) & 255, key.mode === 'minor' || key.mode === 'harmonic' ? 1 : 0];
      if (data.join() !== last) conductor.push({ tick: Math.round(start), rank: RANK.meta, data: [0xff, 0x59, 0x02, ...data] });
      last = data.join();
    }
  }
  for (const seg of arr.segments) {
    const name = song.sections?.[seg.sectionIndex]?.name;
    if (name) conductor.push({ tick: Math.round(seg.start), rank: RANK.meta, data: text(0x06, name) });
  }
  for (const m of song.markers ?? []) conductor.push({ tick: Math.round(m.tick), rank: RANK.meta, data: text(0x06, m.name) });

  const out = new Bytes();
  out.push(0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, (parts.length + 1) >> 8, (parts.length + 1) & 255, (PPQ >> 8) & 255, PPQ & 255);
  writeTrack(out, conductor, total);

  const mix = mixLevels({ tracks: song.tracks.map((t) => ({ ...t, mute: false, solo: false })), playback: { ...song.playback, mute: { chords: false, bass: false, drums: false }, solo: { chords: false, bass: false, drums: false } } });
  const melodic = parts.filter((p) => p.program !== null).length;
  let next = 0;
  for (const part of parts) {
    const drums = part.program === null;
    // Fifteen channels are left beside the drums. Further parts go to another port, where the count starts again.
    const slot = drums ? 0 : next++;
    const port = drums ? 0 : Math.floor(slot / 15);
    const ch = drums ? DRUM_CHANNEL : slot % 15 + (slot % 15 >= DRUM_CHANNEL ? 1 : 0);
    const { gain, pan } = mix[part.id];
    const ev: Ev[] = [{ tick: 0, rank: RANK.meta, data: text(0x03, part.name) }];
    if (melodic > 15) ev.push({ tick: 0, rank: RANK.meta, data: [0xff, 0x21, 0x01, port] });
    if (part.program !== null) ev.push({ tick: 0, rank: RANK.setup, data: [0xc0 | ch, part.program] });
    ev.push(
      { tick: 0, rank: RANK.setup, data: [0xb0 | ch, 7, Math.round(gain * 127)] },
      { tick: 0, rank: RANK.setup, data: [0xb0 | ch, 10, Math.min(127, Math.round(64 + pan * 64))] },
    );
    const lines = arr.moves?.controls[part.id];
    if (lines) ev.push(...writeMoves(ch, lines, arr.moves!.bends[part.id] ?? BEND_RANGE));
    for (const n of untangle(byChannel.get(part.id)!)) {
      ev.push({ tick: n.start, rank: RANK.on, data: [0x90 | ch, n.pitch, n.vel] }, { tick: n.end, rank: RANK.off, data: [0x80 | ch, n.pitch, 64] });
    }
    writeTrack(out, ev, total);
  }
  return out.done();
}

export function download(data: BlobPart, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
