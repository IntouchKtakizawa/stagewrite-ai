// A song from another program: its stems as sound files or a ZIP of them, with its notes as MIDI files.
import { analyse } from '../../audio/analysis/run';
import { soundingRegions, toMono } from '../../audio/analysis';
import { BPM_MAX, BPM_MIN } from '../../music/theory';
import { openArchive, readEntry, type ArchiveEntry } from './archive';
import { AUDIO_FILE_MAX, isAudioFile } from './importAudioFiles';

/** A sound that may still be packed. It is unpacked when its turn comes, so they are never all in memory. */
export interface Sound { name: string; size: number; open: (signal?: AbortSignal) => Promise<File> }
export interface Bundle { sounds: Sound[]; midi: File[]; /** Names of what is neither. */ others: string[] }

const isMidi = (name: string) => /\.(mid|midi|kar|rmi)$/i.test(name);
export const isMidiFile = (f: File) => isMidi(f.name) || /midi/.test(f.type);
const MIDI_MAX = 20 * 2 ** 20;
/** What programs and systems put into archives for themselves. */
const isLitter = (path: string) => /(^|\/)(__MACOSX\/|\._|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/i.test(path);
const LIMITS = { entries: 2000, total: 8 * 2 ** 30 };

export const plainSound = (file: File): Sound => ({ name: file.name, size: file.size, open: () => Promise.resolve(file) });

/** What is in a ZIP file, or null when it is a compressed score. Refuses one that is damaged or cannot be trusted. */
export async function openZip(file: File): Promise<Bundle | null> {
  if (/\.mxl$/i.test(file.name)) return null;
  const all = [...(await openArchive(file, LIMITS)).values()];
  if (all.some((e) => e.name === 'META-INF/container.xml')) return null;
  const out: Bundle = { sounds: [], midi: [], others: [] };
  const unpack = async (e: ArchiveEntry, limit: number, signal?: AbortSignal) => {
    const bytes = await readEntry(file, e, limit, signal), name = e.name.split('/').pop()!;
    if (!bytes) throw new Error('It is damaged in the ZIP file.');
    return new File([bytes], name);
  };
  for (const e of all) {
    if (isLitter(e.name)) continue;
    const name = e.name.split('/').pop()!;
    if (isAudioFile({ name, type: '' })) out.sounds.push({ name, size: e.size, open: (signal) => unpack(e, AUDIO_FILE_MAX, signal) });
    else if (isMidi(name)) out.midi.push(await unpack(e, MIDI_MAX));
    else out.others.push(name);
  }
  if (!out.sounds.length && !out.midi.length) throw new Error('There are no sound or MIDI files in this ZIP file.');
  const inOrder = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'en', { numeric: true });
  out.sounds.sort(inOrder); out.midi.sort(inOrder);
  return out;
}

/** The tempo that most of the names give, as in "Drums 92bpm.wav". Null when none does. */
export function tempoInNames(names: readonly string[]): number | null {
  const votes = new Map<number, number>();
  for (const name of names) {
    const m = /(?:^|[^\d.,])(\d{2,3}(?:[.,]\d{1,3})?)[\s_-]*bpm(?![a-z])/i.exec(name) ?? /(?:^|[^a-z])bpm[\s_=-]*(\d{2,3}(?:[.,]\d{1,3})?)(?!\d)/i.exec(name);
    const bpm = m && Number(m[1].replace(',', '.'));
    if (bpm && bpm >= BPM_MIN && bpm <= BPM_MAX) votes.set(bpm, (votes.get(bpm) ?? 0) + 1);
  }
  return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

const LISTEN_MAX = 200 * 2 ** 20, LISTEN_SECONDS = 60;
/** The tempo heard in the sound that shows it best, the drums where there are any. Null when it cannot be told. */
export async function tempoInSounds(sounds: readonly Sound[], signal?: AbortSignal): Promise<number | null> {
  const rank = (s: Sound) => [/drum|beat|kit|perc|loop/i, /kick|snare|hat|clap/i, /bass|guitar|piano|keys|mix|master/i].findIndex((r) => r.test(s.name)) + 1 || 9;
  for (const s of [...sounds].filter((x) => x.size <= LISTEN_MAX).sort((a, b) => rank(a) - rank(b)).slice(0, 2)) {
    try {
      const bytes = await (await s.open(signal)).arrayBuffer();
      if (signal?.aborted) return null;
      const b = await new OfflineAudioContext(1, 1, 22050).decodeAudioData(bytes), x = toMono(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)));
      // A stem may be silent until its part begins.
      const from = soundingRegions(x, b.sampleRate)[0]?.start ?? 0;
      const { tempo } = await analyse({ channels: [x.slice(from, from + LISTEN_SECONDS * b.sampleRate)], rate: b.sampleRate }, { kind: 'describe' });
      if (tempo && tempo.confidence >= 0.4) return Math.round(tempo.bpm);
    } catch { /* the import itself will say what is wrong with it */ }
    if (signal?.aborted) return null;
  }
  return null;
}

/**
 * Several MIDI files of one song as one file, because some programs write a file for each track. A track
 * without a name gets that of its file. Null when they do not count time the same way.
 */
export async function joinMidi(files: readonly File[]): Promise<File | null> {
  if (files.length < 2) return files[0] ?? null;
  const tracks: Uint8Array<ArrayBuffer>[] = [];
  let division: number | null = null;
  for (const f of files) {
    const bytes = new Uint8Array(await f.arrayBuffer()), d = new DataView(bytes.buffer), id = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
    if (bytes.length < 14 || id(0) !== 'MThd' || d.getUint16(8) > 1) return null;
    if (division !== null && division !== d.getUint16(12)) return null;
    division = d.getUint16(12);
    for (let at = 8 + d.getUint32(4); at + 8 <= bytes.length; at += 8 + d.getUint32(at + 4)) {
      if (id(at) !== 'MTrk') continue;
      const body = bytes.slice(at + 8, at + 8 + d.getUint32(at + 4));
      const named = body.some((b, i) => b === 0xff && body[i + 1] === 0x03);
      const name = new TextEncoder().encode(f.name.replace(/\.[^.]+$/, '')).slice(0, 100);
      const size = body.length + (named ? 0 : 4 + name.length), chunk = new Uint8Array(8 + size);
      chunk.set([0x4d, 0x54, 0x72, 0x6b]);
      new DataView(chunk.buffer).setUint32(4, size);
      if (!named) { chunk.set([0, 0xff, 0x03, name.length], 8); chunk.set(name, 12); }
      chunk.set(body, 8 + size - body.length);
      tracks.push(chunk);
    }
  }
  const head = new Uint8Array(14), h = new DataView(head.buffer);
  head.set([0x4d, 0x54, 0x68, 0x64]);
  h.setUint32(4, 6); h.setUint16(8, 1); h.setUint16(10, tracks.length); h.setUint16(12, division!);
  return new File([head, ...tracks], files[0].name);
}
