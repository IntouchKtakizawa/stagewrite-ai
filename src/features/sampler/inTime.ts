// A sound of the user in the tempo and key of the song: for listening, and for the timeline.
import { layoutSong } from '../../audio/arrange';
import { importAudio, loadAsset } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import { fitTo, type Fit, type Key } from '../../audio/loops/fit';
import { cut, stretchWhole } from '../../audio/loops/stretchWhole';
import { encodeWav } from '../../audio/wav';
import { tempoOf } from '../../music/tempo';
import { getAsset, readAudio, type AssetInfo } from '../../state/assets';
import { plainName } from '../../state/clips';
import { sectionKey, type Project } from '../../state/project';
import { changeSound, keyOfSound, listenTo, parseMeta, tempoOfSound, type SoundMeta } from './library';
import { claim, getPreview, playInTime, playPreview, type SongTime } from './preview';

/** Longer than this, a sound is a song and not a part for one. */
const LONGEST = 90;
/** An estimate has to be this sure before a sound is changed by it. */
const SURE = 0.5;

/** The key that holds at a place in the song. */
export function keyAt(p: Project, tick: number): Key {
  const { segments } = layoutSong(p), at = segments.findLast((s) => s.start <= tick);
  return sectionKey(p, at && p.sections[at.sectionIndex]);
}

/** Null when the sound is better played as it is: its tempo is not known, or only guessed for something that is no loop. */
export function fitSound(info: Pick<AssetInfo, 'seconds' | 'source'>, meta: SoundMeta, song: { bpm: number; key: Key }): Fit | null {
  const tempo = tempoOfSound(meta), key = keyOfSound(meta), drums = meta.category === 'Beats' || meta.category === 'Drums';
  if (!tempo || info.seconds > LONGEST) return null;
  const sureKey = key && !drums && (!key.estimated || (meta.heard?.key?.confidence ?? 0) >= SURE) ? key : null;
  const fit = fitTo({ seconds: info.seconds, bpm: tempo.bpm, key: sureKey }, song);
  // A guess counts only when the sound is a whole number of beats long, as loops are and recordings are not.
  return tempo.estimated && (!fit?.beats || (meta.heard?.tempo?.confidence ?? 0) < SURE || info.source === 'recording') ? null : fit;
}

async function known(id: string): Promise<{ info: AssetInfo; meta: SoundMeta } | null> {
  const info = await getAsset(id);
  if (!info) return null;
  if (info.seconds <= LONGEST) await listenTo(id).catch(() => null);
  return { info, meta: parseMeta(await readAudio('sounds', `sound:${id}`), info) };
}
export const songTime = (current: () => Project): SongTime => () => { const p = current(); return { metres: layoutSong(p).metres, tempo: tempoOf(p) }; };

/** The last few that were made, so that hearing one again does not take time. */
const made = new Map<string, Promise<AudioBuffer | null>>();
export function remembered(key: string, make: () => Promise<AudioBuffer | null>): Promise<AudioBuffer | null> {
  const p = made.get(key) ?? make();
  made.delete(key); made.set(key, p);
  p.catch(() => made.delete(key));
  if (made.size > 8) made.delete(made.keys().next().value!);
  return p;
}

/** Listen to a sound: in time with the song when that is chosen and possible, or as it is. */
export async function hearSound(id: string, current: () => Project): Promise<boolean> {
  if (!getPreview().inTime) return playPreview(id);
  const p = current(), tick = engine.tick, song = { bpm: tempoOf(p).bpmAt(tick), key: keyAt(p, tick) };
  // Listening to it for the first time takes a while, and it can be stopped until then.
  const wanted = claim(id), got = await known(id).catch(() => null), fit = got && fitSound(got.info, got.meta, song);
  if (!wanted()) return true;
  if (!fit) return playPreview(id);
  return playInTime(id, {
    beats: fit.beats,
    make: (bpm, rate) => remembered(`${id}|${fit.from}|${bpm}|${fit.pitch}|${rate}`, async () => { const b = await loadAsset(id, rate); return b && stretchWhole(b, fit.from / bpm, fit.pitch, fit.beats !== null); }),
  }, songTime(current));
}

/** How a sound would lie at a place in the song, or null when it stays as it is. */
export async function fitAt(id: string, p: Project, tick: number): Promise<Fit | null> {
  if (!getPreview().inTime) return null;
  const got = await known(id).catch(() => null);
  return got && fitSound(got.info, got.meta, { bpm: tempoOf(p).bpmAt(tick), key: keyAt(p, tick) });
}
const nativeOr = (rate: number) => (rate >= 8000 && rate <= 96000 ? rate : 48000);
/**
 * A copy of a sound at another tempo, and moved by some semitones, as a sound of its own. The first one stays. Null when
 * its file is not here. The same copy is never stored twice.
 */
export async function copyAt(id: string, fit: Pick<Fit, 'from' | 'pitch' | 'beats'>, bpm: number): Promise<AssetInfo | null> {
  const got = await known(id), file = got && await loadAsset(id, nativeOr(got.info.sampleRate));
  if (!got || !file) return null;
  const { info, meta } = got, b = await stretchWhole(file, fit.from / bpm, fit.pitch, fit.beats !== null), whole = fit.beats === null ? b : cut(b, 0, Math.round(((fit.beats * 60) / bpm) * b.sampleRate));
  const tempo = Math.round(bpm * 100) / 100, name = `${plainName(info.name).replace(/ \(\d[^()]* BPM[^()]*\)$/, '')} (${tempo} BPM${fit.pitch ? `, ${fit.pitch > 0 ? '+' : '−'}${Math.abs(fit.pitch)}` : ''}).wav`;
  const made = await importAudio(await (await encodeWav(Array.from({ length: whole.numberOfChannels }, (_, c) => whole.getChannelData(c)), whole.sampleRate, 24)).arrayBuffer(), name, 'audio/wav', info.source === 'starter' ? 'starter' : 'import');
  const key = meta.key ?? (meta.heard?.key ? { tonic: meta.heard.key.tonic, mode: meta.heard.key.mode } : null);
  await changeSound(made.info.id, () => ({ category: meta.category, folder: meta.folder, tags: meta.tags, bpm: tempo, ...(key && (meta.key || fit.pitch) ? { key: { ...key, tonic: (((key.tonic + fit.pitch) % 12) + 12) % 12 } } : {}) }));
  return made.info;
}
/** The sound to put at a place in the song: a copy in its tempo and key, or the sound itself. */
export async function soundFor(info: AssetInfo, p: Project, tick: number): Promise<{ info: AssetInfo; says: string }> {
  const fit = await fitAt(info.id, p, tick), bpm = tempoOf(p).bpmAt(tick), says = sayFit(fit, bpm);
  return says ? { info: await copyAt(info.id, fit!, bpm) ?? info, says } : { info, says };
}
/** What was done to it, in words, or an empty text. */
export function sayFit(fit: Fit | null, bpm: number): string {
  if (!fit || (fit.stretch === 1 && !fit.pitch)) return '';
  const tempo = fit.stretch === 1 ? '' : `from ${+fit.from.toFixed(1)} to ${+bpm.toFixed(1)} BPM`, key = fit.pitch ? `${Math.abs(fit.pitch)} ${Math.abs(fit.pitch) === 1 ? 'semitone' : 'semitones'} ${fit.pitch > 0 ? 'up' : 'down'}` : '';
  return `, ${[tempo, key].filter(Boolean).join(' and ')}`;
}
