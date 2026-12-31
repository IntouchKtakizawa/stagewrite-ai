// Instruments from the user's files: a preset of a SoundFont, or several recordings at once. Everything slow
// happens before the song is touched, so the song changes once and one undo takes it back.
import type { Studio } from '../../app/studio';
import { toMono } from '../../audio/analysis';
import { importAudio, loadAsset } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import { dropSounds, holdSound, refsOf } from '../../audio/instruments/sounds';
import { cutKey, FontError, readCut, sizeOf, wav16, type FontVoice, type FontZone, type Piece16, type SoundFont } from '../../audio/soundfont/sf2';
import { detectPitch, toNote } from '../../audio/tuner';
import { audioKeys, deleteAssets, listAssets, listAudio, writeAudio, type AudioStore } from '../../state/assets';
import { parsePatch, type Patch, type SoundRef, type Zone, type ZonesPatch } from '../../state/daw';
import type { Project } from '../../state/project';
import { importSounds, refreshLibrary, type Imported } from '../sampler/library';
import { addPatchTrack } from '../sampler/make';
import { parseOwn, saveOwn } from './library';
import { commonName, loudFromName, octaveOff, partsFrom, rootFromName } from './parts';

/** Most memory the sounds of all instruments of a song may take. Playback holds a little more than this, and what is over would be silent. */
export const MOST_MEMORY = 320 * 2 ** 20;
export const megabytes = (n: number) => (n < 1e5 ? 'under 0.1 MB' : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`);
/** Loudness of the middle key, in dB below full, that brings a font to about the level of the built-in instruments. */
const LEVEL = -23;

/** The key an instrument is shown off with: middle C, or the nearest one that plays. */
export const homeOf = (zones: readonly Pick<Zone, 'low' | 'high'>[]): number => zones.map((z) => Math.min(z.high, Math.max(z.low, 60))).sort((a, b) => Math.abs(a - 60) - Math.abs(b - 60))[0] ?? 60;

/** Loudest 0.4 seconds near the beginning, in dB below full. */
function loudness({ channels, rate }: Piece16): number {
  const step = Math.max(1, Math.round(rate * 0.1)), sums: number[] = [];
  for (let from = 0; from < Math.min(channels[0].length, rate * 3); from += step) { let s = 0, n = 0; for (const c of channels) for (let i = from; i < Math.min(c.length, from + step); i++) { s += (c[i] / 32768) ** 2; n++; } sums.push(s / n); }
  const four = sums.map((_, i) => { const w = sums.slice(i, i + 4); return w.reduce((a, b) => a + b, 0) / w.length; });
  return 10 * Math.log10(Math.max(1e-9, ...four));
}

/** Memory that the recordings of the instruments in a song take. */
export async function memoryOf(p: Pick<Project, 'tracks'>): Promise<number> {
  const ids = new Set(p.tracks.flatMap((t) => (t.patch ? refsOf(t.patch) : [])).filter((r) => r.startsWith('asset:')).map((r) => r.slice(6)));
  return ids.size ? (await listAssets()).filter((a) => ids.has(a.id)).reduce((n, a) => n + a.seconds * a.channels * 48000 * 4, 0) : 0;
}
/** Why a preset cannot be used in this song, or null. */
export async function tooLarge(p: Pick<Project, 'tracks'>, voice: FontVoice): Promise<string | null> {
  const own = sizeOf(voice.zones).memory;
  if (own > MOST_MEMORY) return `This sound would need ${megabytes(own)} of memory. An instrument here can use up to ${megabytes(MOST_MEMORY)}.`;
  const used = await memoryOf(p);
  return used + own > MOST_MEMORY ? `The instruments of this song already use ${megabytes(used)} of memory, and this one needs ${megabytes(own)}. Together they can use ${megabytes(MOST_MEMORY)}.` : null;
}

/** Read every sound a preset plays, hand each on, and put the parts together with what came back. */
async function patchFrom(font: SoundFont, voice: FontVoice, name: string, keep: (p: Piece16, z: FontZone, n: number) => Promise<SoundRef>, onStep?: (share: number) => void, signal?: AbortSignal): Promise<ZonesPatch> {
  const home = homeOf(voice.zones), kinds = new Map(voice.zones.map((z) => [cutKey(z), z])), got = new Map<string, { ref: SoundRef; piece: Pick<Piece16, 'loopStart' | 'loopEnd'>; loud: number }>();
  for (const [key, z] of kinds) {
    signal?.throwIfAborted();
    const piece = await readCut(font, z);
    got.set(key, { ref: await keep(piece, z, got.size), piece: { loopStart: piece.loopStart, loopEnd: piece.loopEnd }, loud: loudness(piece) });
    onStep?.(got.size / kinds.size);
  }
  const middle = voice.zones.filter((z) => home >= z.low && home <= z.high && z.soft <= 102 && z.loud >= 102).map((z) => got.get(cutKey(z))!.loud + 20 * Math.log10(Math.max(1e-4, z.gain)));
  const lift = middle.length ? Math.min(4, Math.max(0.05, 10 ** ((LEVEL - Math.max(...middle)) / 20))) : 1;
  return {
    type: 'zones', name: name.slice(0, 60) || 'SoundFont', params: {},
    zones: voice.zones.map(({ cut, right, ...z }) => { const { ref, piece } = got.get(cutKey({ cut, right }))!; return { ...z, gain: Math.min(8, z.gain * lift), sound: ref, ...piece }; }),
  };
}

const TRY = 'try:';
/** The preset as it would sound, kept in memory only. Let go of it with `endTry`. */
export function tryFont(font: SoundFont, voice: FontVoice, name: string, signal?: AbortSignal): Promise<ZonesPatch> {
  const rate = engine.ensure().sampleRate;
  endTry();
  return patchFrom(font, voice, name, async ({ channels, rate: own }, _z, n) => {
    const b = new AudioBuffer({ numberOfChannels: channels.length, length: channels[0].length, sampleRate: Math.min(192_000, Math.max(8000, own)) });
    channels.forEach((c, i) => { const to = b.getChannelData(i); for (let k = 0; k < c.length; k++) to[k] = c[k] / 32768; });
    holdSound(`${TRY}${n}`, rate, b);
    return `${TRY}${n}`;
  }, undefined, signal);
}
export const endTry = () => dropSounds(TRY);

/** Keep an instrument with the user's own, unless the very same one is there. */
async function keepOwn(patch: ZonesPatch) {
  const as = (p: Patch | null | undefined) => JSON.stringify(p), mine = as(parsePatch(patch));
  if (!(await listAudio<unknown>('sounds', 'preset:')).some((x) => as(parseOwn(x)?.patch) === mine)) await saveOwn(patch.name, patch, homeOf(patch.zones));
}

/** Put the sounds of new recordings in a folder of the user's sounds, all at once. */
async function sortInto(folder: string, ids: readonly string[]) {
  const told = new Set(await audioKeys('sounds', 'sound:'));
  await writeAudio([...new Set(ids)].filter((id) => !told.has(`sound:${id}`)).map((id): [AudioStore, string, unknown] => ['sounds', `sound:${id}`, { id, folder: folder.slice(0, 40), category: 'Instruments' }]));
  await refreshLibrary();
}

/** Store a preset of a SoundFont and put it on a new track. False when the song was closed meanwhile or is full. What was stored is taken away again when it is given up. */
export async function importFont(studio: Studio, font: SoundFont, voice: FontVoice, name: string, onStep?: (share: number) => void, signal?: AbortSignal): Promise<boolean> {
  const large = await tooLarge(studio.api.current(), voice);
  if (large) throw new FontError(large);
  const song = studio.api.current().id, before = new Set(await audioKeys('info')), ids: string[] = [];
  let patch: ZonesPatch;
  try {
    patch = await patchFrom(font, voice, name, async (piece, z) => {
      const { info } = await importAudio(wav16(piece), `${z.cut.name}.wav`, 'audio/wav');
      ids.push(info.id);
      return `asset:${info.id}`;
    }, onStep, signal);
    await sortInto(font.name, ids.filter((id) => !before.has(id)));
    await keepOwn(patch);
  } catch (e) {
    await deleteAssets(ids.filter((id) => !before.has(id))).catch(() => { /* they stay among the user's sounds */ });
    throw e;
  }
  return place(studio, song, patch);
}

function place(studio: Studio, song: string, patch: ZonesPatch): boolean {
  if (studio.api.current().id !== song) { studio.toast(`Another song was opened, so no track was added. ${patch.name} is with your presets.`); return false; }
  return addPatchTrack(studio, patch.name, patch);
}

// ---------- several recordings ----------

/** The pitch of a recording as a key with a fraction, or null when it has none that is plain. */
export function hearPitch(b: AudioBuffer): number | null {
  const x = toMono(Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c)));
  let peak = 0, start = 0;
  for (const v of x) peak = Math.max(peak, Math.abs(v));
  if (peak < 0.003) return null;
  while (Math.abs(x[start]) < peak * 0.3) start++;
  // The beginning of a note is often noise, so it is heard at three later places, and two have to agree.
  const found = [0.08, 0.2, 0.35].flatMap((s) => { const at = start + Math.round(s * b.sampleRate), got = at + 8192 <= x.length ? detectPitch(x.subarray(at, at + 8192), b.sampleRate) : null; if (!got) return []; const n = toNote(got.freq); return [n.midi + n.cents / 100]; });
  return found.find((a, i) => found.some((c, k) => k !== i && Math.abs(a - c) < 0.3)) ?? null;
}

export interface Made { zones: Zone[]; name: string; /** How the root notes were found. */ named: number; heard: number; guessed: number; /** Octaves that all names were moved by. */ moved: number; imported: Imported }

/** Import files and work out what each one is. Parts are in no song yet. */
export async function partsOfFiles(files: readonly File[]): Promise<Made> {
  // The same file twice is one sound, and a file whose sound is known has another name now.
  const zones: { id: string; name: string; named: number | null; heard: number | null }[] = [], imported: Imported = { added: [], known: [], failed: [] }, rate = engine.ensure().sampleRate;
  for (const f of files) {
    const got = await importSounds([f]), info = got.added[0] ?? got.known[0];
    imported.added.push(...got.added); imported.known.push(...got.known); imported.failed.push(...got.failed);
    if (!info || zones.some((z) => z.id === info.id)) continue;
    const named = rootFromName(f.name), listen = named === null || zones.filter((z) => z.named !== null && z.heard !== null).length < 5;
    const b = listen ? await loadAsset(info.id, rate).catch(() => null) : null;
    zones.push({ id: info.id, name: f.name, named, heard: b && hearPitch(b) });
  }
  const moved = octaveOff(zones.flatMap((z) => (z.named !== null && z.heard !== null ? [{ named: z.named, heard: z.heard }] : [])));
  const root = (z: (typeof zones)[number]) => (z.named !== null ? Math.min(127, Math.max(0, z.named + moved * 12)) : z.heard !== null ? Math.round(z.heard) : 60);
  const name = commonName(zones.map((z) => z.name));
  const added = new Set(imported.added.map((a) => a.id));
  await sortInto(name, zones.filter((z) => added.has(z.id)).map((z) => z.id));
  return {
    zones: partsFrom(zones.map((z) => ({ sound: `asset:${z.id}`, name: z.name, root: root(z), loud: loudFromName(z.name) }))), name, imported, moved,
    named: zones.filter((z) => z.named !== null).length, heard: zones.filter((z) => z.named === null && z.heard !== null).length, guessed: zones.filter((z) => z.named === null && z.heard === null).length,
  };
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** What to tell the user about the root notes. */
export const sayRoots = (m: Made): string => [
  m.named && `${count(m.named, 'root note')} read from file names`, m.moved && `moved ${m.moved > 0 ? 'up' : 'down'} an octave to fit what is heard`,
  m.heard && `${count(m.heard, 'root note')} found by listening`, m.guessed && `${count(m.guessed, 'part')} without a clear note set to C4`,
  m.imported.failed.length && `${count(m.imported.failed.length, 'file')} could not be read`,
].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase());

/** An instrument from several files on a new track. */
export async function makeFromFiles(studio: Studio, files: readonly File[]): Promise<boolean> {
  const song = studio.api.current().id, m = await partsOfFiles(files);
  if (!m.zones.length) { studio.toast(m.imported.failed[0] ? `No instrument was made. ${m.imported.failed[0].why}` : 'No instrument was made.', undefined, true); return false; }
  const done = place(studio, song, { type: 'zones', name: m.name.slice(0, 60), zones: m.zones, params: {} });
  if (done) studio.toast(`Made ${m.name}. ${sayRoots(m)}.`);
  return done;
}
