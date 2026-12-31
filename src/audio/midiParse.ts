// Standard MIDI File reader: bytes in, plain events out. Turning them into a song is midiImport.ts.

export interface MidiNote { tick: number; dur: number; pitch: number; vel: number }

/** The notes of one channel in one track of the file. */
export interface MidiPart {
  /** Position of the track in the file. */
  track: number;
  channel: number;
  name: string;
  notes: MidiNote[];
  /** Programme changes, in time order. */
  programs: { tick: number; program: number }[];
  controls: { tick: number; controller: number; value: number }[];
  /** 0..16383, with 8192 in the middle. */
  bends: { tick: number; value: number }[];
  /** Channel pressure, 0..127. */
  pressure: { tick: number; value: number }[];
}

export interface MidiFile {
  format: 0 | 1;
  /** Ticks per quarter note. */
  ppq: number;
  /** Set when the file counts in seconds instead of beats: ppq then assumes 120 BPM. */
  smpte: boolean;
  parts: MidiPart[];
  /** Channels that a track sets up without playing any note on them. */
  setup: MidiPart[];
  /** Names of tracks that hold no notes, where files keep their title. */
  titles: string[];
  tempos: { tick: number; bpm: number }[];
  timeSigs: { tick: number; num: number; den: number }[];
  /** `sharps` is negative for flats. */
  keySigs: { tick: number; sharps: number; minor: boolean }[];
  markers: { tick: number; text: string }[];
  lyrics: { tick: number; text: string }[];
  /** Tick of the last event. */
  end: number;
  /** Notes that were never switched off; they end where their track does. */
  unclosed: number;
  /** Tracks promised by the header that are not in the file. */
  missingTracks: number;
}

const CUT_SHORT = 'This MIDI file is cut short, so it cannot be read. Try exporting or downloading it again.';
const NOT_MIDI = 'This is not a MIDI file.';

const decodeText = (b: Uint8Array): string => {
  let s: string;
  try { s = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { s = new TextDecoder('windows-1252').decode(b); }
  // eslint-disable-next-line no-control-regex
  return s.replace(/\0/g, '');
};
const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

class Reader {
  at: number; end: number;
  b: Uint8Array;
  constructor(b: Uint8Array, at: number, end: number) { this.b = b; this.at = at; this.end = end; }
  get done() { return this.at >= this.end; }
  u8() { if (this.at >= this.end) throw new Error(CUT_SHORT); return this.b[this.at++]; }
  u16() { return (this.u8() << 8) | this.u8(); }
  u32() { return this.u16() * 65536 + this.u16(); }
  id() { return String.fromCharCode(this.u8(), this.u8(), this.u8(), this.u8()); }
  bytes(n: number) { if (this.at + n > this.end) throw new Error(CUT_SHORT); return this.b.subarray(this.at, (this.at += n)); }
  vlq() {
    let v = 0;
    for (let i = 0; i < 4; i++) { const x = this.u8(); v = v * 128 + (x & 0x7f); if (x < 0x80) return v; }
    throw new Error('This MIDI file is damaged: a time value in it makes no sense.');
  }
}

/** Some players save a .mid wrapped in a RIFF container (.rmi). Find the MIDI data inside. */
function unwrap(b: Uint8Array): Reader {
  const r = new Reader(b, 0, b.length);
  if (b.length < 14) throw new Error(b.length && String.fromCharCode(...b.subarray(0, 4)).startsWith('MThd') ? CUT_SHORT : NOT_MIDI);
  if (r.id() !== 'RIFF') return new Reader(b, 0, b.length);
  r.at = 8;
  if (r.id() !== 'RMID') throw new Error(NOT_MIDI);
  while (!r.done) {
    const id = r.id();
    const size = r.u8() + r.u8() * 256 + r.u8() * 65536 + r.u8() * 16777216;
    if (id === 'data') return new Reader(b, r.at, Math.min(b.length, r.at + size));
    r.bytes(size + (size % 2));
  }
  throw new Error(NOT_MIDI);
}

export function parseMidi(bytes: Uint8Array): MidiFile {
  const r = unwrap(bytes);
  if (r.id() !== 'MThd') throw new Error(NOT_MIDI);
  const headerSize = r.u32();
  if (headerSize < 6) throw new Error('This MIDI file is damaged: its header is too small.');
  const header = new Reader(r.b, r.at, r.at + 6);
  if (r.at + 6 > r.end) throw new Error(CUT_SHORT);
  r.bytes(headerSize);
  const format = header.u16();
  const declared = header.u16();
  const division = header.u16();
  if (format === 2) throw new Error('This MIDI file holds several separate patterns (format 2), which StageWrite cannot read. Export it as format 0 or 1.');
  if (format > 2) throw new Error('This MIDI file uses an unknown format.');
  if (division === 0) throw new Error('This MIDI file is damaged: it has no tempo resolution.');
  const smpte = division >= 0x8000;
  // Frames per second (as a negative byte) times ticks per frame; at 120 BPM a quarter is half a second.
  const ppq = smpte ? ((256 - (division >> 8)) * (division & 255)) / 2 : division;
  if (!ppq) throw new Error('This MIDI file is damaged: it has no tempo resolution.');

  const file: MidiFile = { format: format as 0 | 1, ppq, smpte, parts: [], setup: [], titles: [], tempos: [], timeSigs: [], keySigs: [], markers: [], lyrics: [], end: 0, unclosed: 0, missingTracks: 0 };
  let track = 0;
  while (r.end - r.at >= 8) {
    const id = r.id();
    const size = r.u32();
    if (id !== 'MTrk') {
      // Unknown chunks are allowed. Bytes that are not a chunk at all are padding after the music.
      if (!/^[\x20-\x7e]{4}$/.test(id) || r.at + size > r.end) break;
      r.bytes(size);
      continue;
    }
    if (r.at + size > r.end) throw new Error(CUT_SHORT);
    readTrack(new Reader(r.b, r.at, r.at + size), track++, file);
    r.bytes(size);
  }
  if (!track) throw new Error(declared ? CUT_SHORT : 'This MIDI file has no tracks.');
  file.missingTracks = Math.max(0, declared - track);
  const byTick = (a: { tick: number }, b: { tick: number }) => a.tick - b.tick;
  for (const l of [file.tempos, file.timeSigs, file.keySigs, file.markers, file.lyrics]) (l as { tick: number }[]).sort(byTick);
  return file;
}

function readTrack(r: Reader, index: number, file: MidiFile) {
  const parts = new Map<number, MidiPart>();
  const held = new Map<number, { next: number; notes: { tick: number; vel: number }[] }>();
  let tick = 0, status = 0, name = '';
  const part = (channel: number) => {
    let p = parts.get(channel);
    if (!p) parts.set(channel, (p = { track: index, channel, name: '', notes: [], programs: [], controls: [], bends: [], pressure: [] }));
    return p;
  };
  const close = (channel: number, pitch: number, end: number) => {
    // Overlapping notes of one pitch end in the order they began.
    const key = channel * 128 + pitch, line = held.get(key), open = line?.notes[line.next++];
    if (line && line.next >= line.notes.length) held.delete(key);
    if (open) part(channel).notes.push({ tick: open.tick, dur: Math.max(0, end - open.tick), pitch, vel: open.vel });
    return !!open;
  };

  while (!r.done) {
    tick += r.vlq();
    let b = r.u8();
    if (b === 0xff) {
      const type = r.u8();
      const data = r.bytes(r.vlq());
      if (type === 0x2f) break;
      if (type === 0x03 && !name) name = clean(decodeText(data));
      else if (type === 0x51 && data.length >= 3) { const us = data[0] * 65536 + data[1] * 256 + data[2]; if (us) file.tempos.push({ tick, bpm: 60_000_000 / us }); }
      else if (type === 0x58 && data.length >= 2 && data[0]) file.timeSigs.push({ tick, num: data[0], den: 2 ** data[1] });
      else if (type === 0x59 && data.length >= 2) file.keySigs.push({ tick, sharps: data[0] > 127 ? data[0] - 256 : data[0], minor: data[1] === 1 });
      else if (type === 0x06) { const text = clean(decodeText(data)); if (text) file.markers.push({ tick, text }); }
      else if (type === 0x05) file.lyrics.push({ tick, text: decodeText(data) });
      continue;
    }
    if (b === 0xf0 || b === 0xf7) { r.bytes(r.vlq()); continue; }
    if (b >= 0xf0) throw new Error('This MIDI file is damaged: it holds an event that does not belong in a file.');
    let first: number;
    if (b & 0x80) { status = b; first = r.u8(); }
    else {
      // Running status: the last status byte still applies.
      if (!status) throw new Error('This MIDI file is damaged: a track starts in the middle of an event.');
      first = b; b = status;
    }
    const channel = status & 15;
    first &= 127;
    switch (status & 0xf0) {
      case 0x80: r.u8(); close(channel, first, tick); break;
      case 0x90: {
        const vel = r.u8() & 127;
        if (!vel) { close(channel, first, tick); break; }
        const key = channel * 128 + first;
        const open = held.get(key);
        if (open) open.notes.push({ tick, vel }); else held.set(key, { next: 0, notes: [{ tick, vel }] });
        part(channel);
        break;
      }
      case 0xa0: r.u8(); break;
      case 0xb0: part(channel).controls.push({ tick, controller: first, value: r.u8() & 127 }); break;
      case 0xc0: part(channel).programs.push({ tick, program: first }); break;
      case 0xd0: part(channel).pressure.push({ tick, value: first }); break;
      case 0xe0: part(channel).bends.push({ tick, value: (r.u8() & 127) * 128 + first }); break;
    }
  }
  for (const key of [...held.keys()]) while (close(key >> 7, key & 127, Math.max(tick, 1))) file.unclosed++;
  file.end = Math.max(file.end, tick);
  let sounding = false;
  for (const p of [...parts.values()].sort((a, b) => a.channel - b.channel)) {
    p.name = name;
    if (!p.notes.length) { file.setup.push(p); continue; }
    sounding = true;
    p.notes.sort((a, b) => a.tick - b.tick || a.pitch - b.pitch);
    file.parts.push(p);
  }
  if (!sounding && name) file.titles.push(name);
}
