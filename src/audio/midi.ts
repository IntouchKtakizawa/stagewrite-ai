// Minimal Standard MIDI File (format 1) writer.
import { PPQ } from '../music/timing';
import type { Project } from '../state/schema';
import type { Arrangement } from './arrange';
import type { InstrumentId } from './presets';

const DRUM_NOTES: Record<string, number> = { kick: 36, snare: 38, hat: 42, open: 46, ride: 51, tom: 45, crash: 49 };

function vlq(n: number): number[] {
  const bytes = [n & 0x7f];
  while ((n >>= 7)) bytes.unshift((n & 0x7f) | 0x80);
  return bytes;
}

function track(events: { tick: number; data: number[] }[], name: string): number[] {
  const sorted = events.sort((a, b) => a.tick - b.tick || (a.data[0] & 0xf0) - (b.data[0] & 0xf0));
  const nameBytes = [...new TextEncoder().encode(name)];
  const out: number[] = [0x00, 0xff, 0x03, ...vlq(nameBytes.length), ...nameBytes];
  let last = 0;
  for (const e of sorted) {
    out.push(...vlq(e.tick - last), ...e.data);
    last = e.tick;
  }
  out.push(0x00, 0xff, 0x2f, 0x00);
  const len = out.length;
  return [0x4d, 0x54, 0x72, 0x6b, (len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...out];
}

/** General MIDI programs, counted from 0. */
const PROGRAMS: Record<InstrumentId, number> = {
  piano: 0, 'guitar-nylon': 24, 'guitar-jazz': 26, 'guitar-clean': 27, 'guitar-overdrive': 29, 'guitar-distortion': 30, bass: 33, ukulele: 24,
};

type Ev = { tick: number; data: number[] };

/** Write exactly what is played: the band parts and every written track. */
export function buildMidi(arr: Arrangement, song: Pick<Project, 'bpm' | 'timeSig' | 'tracks' | 'playback' | 'name'>): Uint8Array {
  const tempo = Math.round(60_000_000 / song.bpm);
  const chunks = [track([
    { tick: 0, data: [0xff, 0x51, 0x03, (tempo >> 16) & 255, (tempo >> 8) & 255, tempo & 255] },
    { tick: 0, data: [0xff, 0x58, 0x04, song.timeSig.num, Math.log2(song.timeSig.den), 24, 8] },
  ], song.name)];
  const parts = [
    { id: 'chords', name: 'Chords', instrument: song.playback.instrument as InstrumentId },
    { id: 'bass', name: 'Bass', instrument: 'bass' as InstrumentId },
    { id: 'drums', name: 'Drums', instrument: null },
    ...song.tracks,
  ];
  let next = 0;
  for (const part of parts) {
    const notes = arr.notes.filter((n) => n.channel === part.id);
    if (!notes.length) continue;
    // Channel 10 (9 from zero) is always drums.
    const ch = part.instrument === null ? 9 : (next === 9 ? ++next : next) % 16;
    if (part.instrument !== null) next++;
    const ev: Ev[] = part.instrument === null ? [] : [{ tick: 0, data: [0xc0 | ch, PROGRAMS[part.instrument]] }];
    for (const n of notes) {
      const pitch = n.drum ? DRUM_NOTES[n.drum] : n.pitch;
      const start = Math.round(n.tick), end = Math.max(start + 1, Math.round(n.tick + n.dur));
      ev.push({ tick: start, data: [0x90 | ch, pitch, Math.max(1, Math.round(n.vel * 127))] }, { tick: end, data: [0x80 | ch, pitch, 0] });
    }
    chunks.push(track(ev, part.name));
  }
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, chunks.length, (PPQ >> 8) & 255, PPQ & 255];
  return new Uint8Array([...header, ...chunks.flat()]);
}

export function download(data: BlobPart, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
