// What the user knows about their sounds, beside the sounds themselves: category, folder, tags, tempo and key, and saved
// instruments. Kept in the asset database: `sound:<asset id>`, `preset:<id>` and one record of folder names.
import { useSyncExternalStore } from 'react';
import { analyse } from '../../audio/analysis/run';
import type { Analysis } from '../../audio/analysis';
import { engine } from '../../audio/engine';
import { readWavInfo, type WavInfo } from '../../audio/loops/wavInfo';
import { forgetAsset, importAudio, loadAsset } from '../../audio/clips/buffers';
import { uid } from '../../music/theory';
import { assetBytes, deleteAssets, dropAudio, getAsset, listAssets, listAudio, onAssets, readAudio, writeAudio, type AssetInfo } from '../../state/assets';
import { parsePatch, type Patch } from '../../state/daw';
import { otherTabsOpen } from '../../state/library';
import type { Project } from '../../state/project';
import { findUsage, type Use } from '../../state/usage';

export const CATEGORIES = ['Beats', 'Loops', 'Vocals', 'Drums', 'Instruments', 'Sound Effects', 'Atmospheres', 'One-Shots', 'User Recordings'] as const;
export type Category = (typeof CATEGORIES)[number];
export interface MusicalKey { tonic: number; mode: 'major' | 'minor' }

export interface SoundMeta {
  id: string;
  /** Empty when it has not been sorted. */
  category: Category | '';
  folder: string;
  tags: string[];
  favourite: boolean;
  /** When it was last put into a song or played, or 0. */
  used: number;
  /** What the user says. It always wins over what was heard. */
  bpm: number | null;
  key: MusicalKey | null;
  /** What was found by listening. Null when that has not been done. */
  heard: Analysis | null;
  /** What the file itself says, and whether anyone has looked. */
  said: WavInfo | null;
  read: boolean;
  /** The user does not want what the file says. */
  ignored: boolean;
}
export interface Sound { info: AssetInfo; meta: SoundMeta }

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const text = (x: unknown, max: number) => (typeof x === 'string' ? x.trim().slice(0, max) : '');
const number = (x: unknown, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : null);
const keyFrom = (x: unknown): MusicalKey | null => (isObj(x) && Number.isInteger(x.tonic) && number(x.tonic, 0, 11) !== null && (x.mode === 'major' || x.mode === 'minor') ? { tonic: x.tonic as number, mode: x.mode } : null);

function saidFrom(x: unknown): WavInfo | null {
  if (!isObj(x)) return null;
  const root = number(x.root, 0, 127), bpm = number(x.bpm, 20, 400), a = isObj(x.loop) ? number(x.loop.start, 0, 1) : null, b = isObj(x.loop) ? number(x.loop.end, 0, 1) : null, cues = Array.isArray(x.cues) ? x.cues.filter((c): c is number => number(c, 0, 1) !== null) : [];
  return { ...(root !== null ? { root } : {}), ...(bpm !== null ? { bpm } : {}), ...(a !== null && b !== null && a < b ? { loop: { start: a, end: b } } : {}), ...(cues.length ? { cues } : {}) };
}

/** Words in a file name that say what it is. Only a first guess, which the user can change. */
export function guessCategory(info: Pick<AssetInfo, 'name' | 'seconds' | 'source'>): Category | '' {
  if (info.source === 'recording') return 'User Recordings';
  const words: [RegExp, Category][] = [
    [/\b(vox|vocals?|acap+ella|choir|adlibs?|voice)\b/, 'Vocals'], [/\b(fx|sfx|riser|impact|sweep|whoosh|foley)\b/, 'Sound Effects'], [/\b(atmos\w*|ambien\w*|drone|texture|field)\b/, 'Atmospheres'],
    [/\bbeats?\b/, 'Beats'], [/\bloops?\b/, 'Loops'], [/\b(kicks?|snares?|hats?|hihats?|claps?|toms?|cymbals?|crash|ride|rim|perc\w*|drums?|breaks?|808)\b/, 'Drums'],
    [/\b(piano|guitar|bass|synth|pad|strings?|organ|brass|horns?|flute|keys|lead|pluck|sax)\b/, 'Instruments'],
  ];
  const name = info.name.toLowerCase().replace(/[_\-.\d]+/g, ' ');
  return words.find(([re]) => re.test(name))?.[1] ?? (info.seconds < 1.5 ? 'One-Shots' : '');
}

export function parseMeta(x: unknown, info: Pick<AssetInfo, 'id' | 'name' | 'seconds' | 'source'>): SoundMeta {
  const r = isObj(x) ? x : {};
  const heard = isObj(r.heard) && isObj(r.heard.levels) ? r.heard as unknown as Analysis : null;
  return {
    id: info.id,
    category: r.category === '' || CATEGORIES.includes(r.category as Category) ? r.category as Category | '' : guessCategory(info),
    folder: text(r.folder, 40), tags: Array.isArray(r.tags) ? [...new Set(r.tags.map((t) => text(t, 24)).filter(Boolean))].slice(0, 20) : [],
    favourite: r.favourite === true, used: number(r.used, 0, Infinity) ?? 0, bpm: number(r.bpm, 20, 400), key: keyFrom(r.key), heard,
    said: saidFrom(r.said), read: r.read === true, ignored: r.ignored === true,
  };
}

/** What the file says, unless the user does not want it. */
export const saidOf = (m: SoundMeta): WavInfo => (m.ignored ? {} : m.said ?? {});
/** Tempo and key as they are shown: the user's word, what the file says, or an estimate that says it is one. */
export const tempoOfSound = (m: SoundMeta) => (m.bpm !== null ? { bpm: m.bpm, estimated: false } : saidOf(m).bpm ? { bpm: saidOf(m).bpm!, estimated: false } : m.heard?.tempo ? { bpm: m.heard.tempo.bpm, estimated: true } : null);
export const keyOfSound = (m: SoundMeta) => (m.key ? { ...m.key, estimated: false } : m.heard?.key ? { tonic: m.heard.key.tonic, mode: m.heard.key.mode, estimated: true } : null);

// ---------- the list on screen ----------

export interface Library { state: 'loading' | 'ready' | 'failed'; sounds: Sound[]; folders: string[]; presets: Preset[] }
let now: Library = { state: 'loading', sounds: [], folders: [], presets: [] };
const listeners = new Set<() => void>();
const FOLDERS = 'folders';

let reading: Promise<void> | null = null, again = false;
export function refreshLibrary(): Promise<void> {
  if (reading) { again = true; return reading; }
  reading = (async () => {
    do {
      again = false;
      try {
        const [infos, metas, folders, presets] = await Promise.all([listAssets().then((l) => l.filter((a) => a.source !== 'freeze')), listAudio<{ id?: string }>('sounds', 'sound:'), readAudio<{ names?: unknown }>('sounds', FOLDERS), listAudio<unknown>('sounds', 'preset:')]);
        const byId = new Map(metas.map((m) => [m?.id, m]));
        const sounds = infos.map((info) => ({ info, meta: parseMeta(byId.get(info.id), info) })).sort((a, b) => b.info.created - a.info.created);
        const names = Array.isArray(folders?.names) ? folders.names.map((n) => text(n, 40)).filter(Boolean) : [];
        now = { state: 'ready', sounds, folders: [...new Set([...names, ...sounds.map((s) => s.meta.folder).filter(Boolean)])].sort((a, b) => a.localeCompare(b)), presets: presets.flatMap((p) => parsePreset(p) ?? []).sort((a, b) => a.name.localeCompare(b.name)) };
      } catch { now = { ...now, state: 'failed' }; }
      listeners.forEach((l) => l());
    } while (again);
  })().finally(() => { reading = null; });
  return reading;
}
let watching: (() => void) | null = null;
function subscribe(l: () => void) {
  listeners.add(l);
  if (!watching) { watching = onAssets(() => { void refreshLibrary(); }); void refreshLibrary(); }
  return () => { listeners.delete(l); if (!listeners.size) { watching?.(); watching = null; } };
}
export const useLibrary = (): Library => useSyncExternalStore(subscribe, () => now);

// ---------- changes ----------

/** One change at a time, so two that arrive together do not undo each other. */
let queue: Promise<unknown> = Promise.resolve();
const inTurn = <T,>(work: () => Promise<T>): Promise<T> => { const p = queue.then(work, work); queue = p.catch(() => {}); return p; };

export const changeSound = (id: string, change: (m: SoundMeta) => Partial<SoundMeta>): Promise<void> => inTurn(async () => {
  const info = await getAsset(id);
  if (!info) return;
  const m = parseMeta(await readAudio('sounds', `sound:${id}`), info);
  await writeAudio([['sounds', `sound:${id}`, { ...m, ...change(m), id }]]);
  await refreshLibrary();
});
export const touchSound = (id: string) => changeSound(id, () => ({ used: Date.now() })).catch(() => { /* only the order of a list */ });

const saveFolders = (names: string[]) => writeAudio([['sounds', FOLDERS, { names }]]);
export const addFolder = (name: string) => inTurn(async () => { await saveFolders([...new Set([...now.folders, text(name, 40)])]); await refreshLibrary(); });
/** An empty new name takes the folder away. Its sounds stay. */
export const renameFolder = (from: string, to: string) => inTurn(async () => {
  const next = text(to, 40), rows = await listAudio<SoundMeta>('sounds', 'sound:');
  await writeAudio([
    ['sounds', FOLDERS, { names: [...new Set([...now.folders.filter((f) => f !== from), ...(next ? [next] : [])])] }],
    ...rows.filter((m) => m.folder === from).map((m): ['sounds', string, unknown] => ['sounds', `sound:${m.id}`, { ...m, folder: next }]),
  ]);
  await refreshLibrary();
});

export const AUDIO_ACCEPT = 'audio/*,.wav,.mp3,.m4a,.aac,.flac,.ogg,.opus,.aif,.aiff,.caf';
/** What My Sounds puts on a drag: the asset id. */
export const SOUND_DRAG = 'application/x-stagewrite-sound';
export interface Imported { added: AssetInfo[]; /** Files whose contents were here already, with the sound they are. */ known: AssetInfo[]; failed: { name: string; why: string }[] }

export async function importSounds(files: readonly File[], meta: Partial<SoundMeta> = {}, onStep?: (done: number) => void): Promise<Imported> {
  const out: Imported = { added: [], known: [], failed: [] };
  let here = new Set<string>();
  try { here = new Set((await listAssets()).map((a) => a.id)); } catch { /* the import itself will say what is wrong */ }
  for (const [i, f] of files.entries()) {
    try {
      const { info } = await importAudio(await f.arrayBuffer(), f.name, f.type);
      if (here.has(info.id)) out.known.push(info);
      else { out.added.push(info); here.add(info.id); if (Object.keys(meta).length) await changeSound(info.id, () => meta); }
    } catch (e) {
      const full = (e as { problem?: string }).problem === 'full';
      out.failed.push({ name: f.name, why: full ? 'There is no room left on this device.' : e instanceof Error && /[.!]$/.test(e.message) ? e.message : 'This browser cannot read the file as audio.' });
    }
    onStep?.(i + 1);
  }
  return out;
}

export type Deletion = { done: true } | { done: false; uses: Map<string, Use[]>; complete: boolean };
/** Looks once more for uses at the last moment, and deletes nothing when there are any or when it cannot be sure. */
export async function deleteSound(id: string, open: Project, undo: readonly Project[]): Promise<Deletion> {
  const { uses, complete } = await findUsage([id], [open], undo);
  // Another tab may have taken the sound out of a song and can still bring it back with Undo.
  if (await otherTabsOpen()) throw new Error('StageWrite is open in another tab, which may need this sound. Close it first.');
  if (uses.size || !complete) return { done: false, uses, complete };
  await inTurn(async () => { await dropAudio([['sounds', `sound:${id}`]]); await deleteAssets([id]); });
  forgetAsset(id);
  return { done: true };
}

// ---------- listening ----------

/** What the file says about itself. Looked up once for each sound, also for those that were here before the app could read it. */
export async function fileSays(id: string): Promise<WavInfo> {
  const info = await getAsset(id);
  if (!info) return {};
  const kept = parseMeta(await readAudio('sounds', `sound:${id}`), info);
  if (kept.read) return saidOf(kept);
  const bytes = await assetBytes(id), said = bytes ? readWavInfo(bytes) : null;
  await changeSound(id, () => ({ said, read: true })).catch(() => { /* looked up again next time */ });
  return said ?? {};
}

const listening = new Map<string, Promise<Analysis | null>>();
/** What can be heard in a sound. Done once for each sound and then remembered with it. Null when the sound is not here. */
export function listenTo(id: string): Promise<Analysis | null> {
  let p = listening.get(id);
  if (!p) {
    p = (async () => {
      const info = await getAsset(id);
      if (!info) return null;
      await fileSays(id);
      const kept = parseMeta(await readAudio('sounds', `sound:${id}`), info).heard;
      if (kept) return kept;
      const buffer = await loadAsset(id, engine.ensure().sampleRate);
      if (!buffer) return null;
      const heard = await analyse(buffer, { kind: 'describe' });
      await changeSound(id, () => ({ heard })).catch(() => { /* heard again next time */ });
      return heard;
    })().finally(() => listening.delete(id));
    listening.set(id, p);
  }
  return p;
}

// ---------- the user's instruments ----------

export interface Preset { id: string; name: string; category: string; patch: Patch; created: number }
export function parsePreset(x: unknown): Preset | null {
  if (!isObj(x) || typeof x.id !== 'string') return null;
  const patch = parsePatch(x.patch);
  return patch && { id: x.id, name: text(x.name, 60) || patch.name || 'Instrument', category: text(x.category, 40) || 'User', patch, created: number(x.created, 0, Infinity) ?? 0 };
}
export async function savePreset(name: string, patch: Patch, category = 'User'): Promise<Preset> {
  const p: Preset = { id: uid() + uid(), name: text(name, 60) || 'Instrument', category, patch: { ...patch, name: text(name, 60) || 'Instrument' }, created: Date.now() };
  await writeAudio([['sounds', `preset:${p.id}`, p]]);
  await refreshLibrary();
  return p;
}
export async function deletePreset(id: string) { await dropAudio([['sounds', `preset:${id}`]]); await refreshLibrary(); }
