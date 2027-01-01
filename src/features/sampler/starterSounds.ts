// The sounds that come with StageWrite, in the browser: heard, marked, and put into a song or on a pad.
import { useSyncExternalStore } from 'react';
import { setUi } from '../../app/studio';
import { layoutSong } from '../../audio/arrange';
import { engine } from '../../audio/engine';
import { importAudio } from '../../audio/clips/buffers';
import type { Key } from '../../audio/loops/fit';
import { renderStarter } from '../../audio/loops/render';
import { isDrumLoop, isNoteLoop, isShot, LOOP_DRAG, type StarterSound } from '../../audio/loops/starter';
import { layLoop } from '../../audio/loops/write';
import { encodeWav } from '../../audio/wav';
import { barAt } from '../../music/metre';
import { tempoOf } from '../../music/tempo';
import { noteName } from '../../music/theory';
import { barTicks, COMMON_TIME, PPQ, type TimeSignature } from '../../music/timing';
import type { AssetInfo } from '../../state/assets';
import { DAW_LIMITS } from '../../state/daw';
import { LIMITS, type Project } from '../../state/project';
import { keyAt, remembered, songTime } from './inTime';
import { changeSound } from './library';
import { placeClip, sameSong, type Placer } from './place';
import { claim, getPreview, playBuffer, playInTime, stopPreview } from './preview';

export const dragId = (l: StarterSound) => LOOP_DRAG + l.id;

// ---------- favourites and what was used, on this device ----------

const KEY = 'sw5:starter';
interface Marks { fav: readonly string[]; /** When it was last used. */ used: Readonly<Record<string, number>> }
let marks: Marks | null = null;
const listeners = new Set<() => void>();
function getMarks(): Marks {
  if (marks) return marks;
  let o: { fav?: unknown; used?: unknown } = {};
  try { o = (JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}) as typeof o; } catch { /* starts anew */ }
  return (marks = { fav: Array.isArray(o.fav) ? o.fav.filter((x): x is string => typeof x === 'string') : [], used: Object.fromEntries(Object.entries(o.used && typeof o.used === 'object' ? o.used : {}).filter((e): e is [string, number] => typeof e[1] === 'number')) });
}
function setMarks(m: Marks) { marks = m; try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* not essential */ } listeners.forEach((l) => l()); }
export const useStarterMarks = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getMarks);
export const toggleStarter = (id: string) => { const m = getMarks(); setMarks({ ...m, fav: m.fav.includes(id) ? m.fav.filter((x) => x !== id) : [...m.fav, id] }); };
const markStarter = (id: string) => { const m = getMarks(); setMarks({ ...m, used: { ...m.used, [id]: Date.now() } }); };

// ---------- as audio ----------

interface Place { bpm: number; key: Key; ts: TimeSignature }
const placeOf = (p: Project, tick: number): Place => ({ bpm: tempoOf(p).bpmAt(tick), key: keyAt(p, tick), ts: barAt(layoutSong(p).metres, tick).ts });
/** As it was written, for listening without a song. */
const ownPlace = (l: StarterSound): Place => ({ bpm: isShot(l) ? 120 : l.bpm, key: isNoteLoop(l) && l.mode === 'minor' ? { tonic: 9, mode: 'minor' } : { tonic: 0, mode: 'major' }, ts: COMMON_TIME });
const audioOf = (l: StarterSound, { bpm, key, ts }: Place) => remembered([dragId(l), isShot(l) && 'drum' in l.sound ? 0 : bpm, isNoteLoop(l) ? `${key.tonic} ${key.mode}` : '', ts.num, ts.den].join('|'), () => renderStarter(l, bpm, key, ts));

/** False when it cannot be played. */
export async function hearStarter(l: StarterSound, current: () => Project): Promise<boolean> {
  const id = dragId(l), p = current();
  engine.ensure();
  markStarter(l.id);
  if (!isShot(l) && getPreview().inTime) { const at = placeOf(p, engine.tick); return playInTime(id, { beats: (l.bars * barTicks(at.ts)) / PPQ, make: (bpm) => audioOf(l, { ...at, bpm }) }, songTime(current)); }
  const wanted = claim(id), b = await audioOf(l, isShot(l) ? placeOf(p, engine.tick) : ownPlace(l)).catch(() => null);
  if (!wanted()) return true;
  if (b) playBuffer(id, b, 0, b.duration); else stopPreview();
  return !!b;
}

/** Stored among the sounds of the user, in the tempo and key at a place in the song. */
export async function starterAsset(l: StarterSound, p: Project, tick: number): Promise<AssetInfo> {
  const at = placeOf(p, tick), b = await audioOf(l, at);
  if (!b) throw new Error('This sound could not be made.');
  const bpm = Math.round(at.bpm * 100) / 100, minor = at.key.mode === 'minor', keyed = isNoteLoop(l);
  const said = [!isShot(l) && `${bpm} BPM`, keyed && `${noteName(at.key.tonic, false)} ${at.key.mode}`].filter(Boolean).join(', ');
  const { info } = await importAudio(await (await encodeWav([b.getChannelData(0), b.getChannelData(1)], b.sampleRate, 24)).arrayBuffer(), `${l.name}${said && ` (${said})`}.wav`, 'audio/wav', 'starter');
  await changeSound(info.id, (m) => (m.used ? {} : { category: isShot(l) ? 'One-Shots' : isDrumLoop(l) ? 'Beats' : 'Loops', tags: [...l.tags], ...(isShot(l) ? {} : { bpm }), ...(keyed && (minor || at.key.mode === 'major') ? { key: { tonic: at.key.tonic, mode: minor ? 'minor' as const : 'major' as const } } : {}) }));
  return info;
}

/** `to` is an audio track it was dropped on, which can only hold audio. */
export async function placeStarter(studio: Placer, l: StarterSound, tick: number, to: string | null, asAudio = false): Promise<void> {
  const { api, toast } = studio, before = api.current();
  markStarter(l.id);
  const loop = isShot(l) || to || asAudio ? null : l, laid = loop ? layLoop(before, loop, tick) : 'outside';
  if (laid === 'full') { toast(`There is no room for another track or pattern. A song holds up to ${LIMITS.tracks} tracks and ${DAW_LIMITS.patterns} patterns.`); return; }
  if (laid === 'outside') {
    try {
      const info = await starterAsset(l, before, tick);
      if (sameSong(studio, before.id)) placeClip(studio, info, tick, to, loop ? ' as audio, because there is no section there to write its notes in' : '');
    } catch { toast(`“${l.name}” could not be made. There may be no room left on this device.`, undefined, true); }
    return;
  }
  const after = api.update(() => laid.project);
  setUi({ trackId: laid.trackId });
  const more = [laid.cut > 0 && 'What lies past the end of the section was left out.', laid.repeat > 1 && `It is heard each of the ${laid.repeat} times the section plays.`].filter(Boolean).join(' ');
  toast(`Added “${l.name}”${more && `. ${more}`}`, { label: 'Undo', run: () => { api.undoIfLatest(after); } });
}
