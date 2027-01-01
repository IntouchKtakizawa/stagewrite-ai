// Putting an instrument on a track, and trying one out first.
import { engine } from '../../audio/engine';
import { instrumentLabel } from '../../audio/presets';
import { isOfApp, loadPatches } from '../../audio/instruments';
import { infoOf } from '../../audio/library/catalogue';
import { loadNote } from '../../audio/library/load';
import type { Patch } from '../../state/daw';
import { chooseInstrument } from '../../state/playing';
import { addTrack, isBand, LIMITS, newTrack, updateTrack, type Project, type Track } from '../../state/project';
import type { Entry } from './library';

/** A drum kit belongs on a drum track and everything else on an ordinary one. Recordings have no instrument. */
export const fits = (t: Track | null | undefined, e: Pick<Entry, 'drums'>): boolean => !!t && t.kind !== 'audio' && (t.kind === 'drum') === e.drums;
/** The track that is chosen, and not merely the first one while a channel of the band is. */
export const chosenTrack = (p: Project, trackId: string | null): Track | null => (isBand(trackId) ? null : p.tracks.find((t) => t.id === trackId) ?? p.tracks[0] ?? null);

/** The new song, and the track that has the sound now. Null when it needs a new track and there is no room for one. */
export function loadEntry(p: Project, e: Entry, on: string | null): { project: Project; track: Track; added: boolean } | null {
  const old = p.tracks.find((t) => t.id === on);
  const sound = { instrument: e.instrument, patch: e.patch };
  if (old && fits(old, e)) {
    // A track that is called after its sound goes on being so.
    const named = old.name === (old.patch?.name ?? instrumentLabel(old.instrument));
    const project = updateTrack(e.patch ? p : chooseInstrument(p, old.id, e.instrument), old.id, { ...(e.patch ? { patch: e.patch } : {}), ...(named ? { name: e.name.slice(0, LIMITS.trackName) } : {}) });
    return { project, track: project.tracks.find((t) => t.id === old.id)!, added: false };
  }
  if (p.tracks.length >= LIMITS.tracks) return null;
  const track: Track = { ...newTrack(e.instrument, e.name.slice(0, LIMITS.trackName)), ...sound, kind: e.drums ? 'drum' : 'instrument', clef: !e.drums && e.home < 48 ? 'bass' : 'treble' };
  return { project: addTrack(p, track), track, added: true };
}

/** The instrument of the library that a patch plays. Its recordings are fetched note by note, and not all at once. */
const recordedIn = (patch: Patch | null) => (patch?.type === 'samples' ? infoOf(patch.set) : undefined);
const firstNote = (i: { family: string; home: number }) => (i.family === 'drums' ? 36 : i.home);

/** Get the sound of an instrument that was put on a track. What to tell the user when it does not come, or null. */
export async function soundProblem(patch: Patch | null): Promise<string | null> {
  if (!patch || patch.type === 'synth') return null;
  const info = recordedIn(patch);
  if (info) return await loadNote(info.id, { pitch: firstNote(info), vel: 0.8 }, engine.ensure()) ? null : `The recordings of ${info.name} could not be loaded, so its notes are silent for now. Check your connection, then press play.`;
  const gone = await loadPatches([patch], engine.ensure());
  return gone.some(isOfApp) ? `${patch.name} could not be loaded, so its notes are silent for now. Check your connection, then press play.` : null;
}

// ---------- trying out ----------

let turn = 0;
let release: (() => void)[] = [];
let timers: ReturnType<typeof setTimeout>[] = [];
export function stopTrying() {
  turn++;
  timers.forEach(clearTimeout); timers = [];
  release.forEach((r) => r()); release = [];
}
/** A few hits that show a kit: kick, closed hat, snare, open hat. */
const BEAT: [ms: number, note: number, vel: number][] = [[0, 36, 0.95], [190, 42, 0.6], [380, 38, 0.95], [570, 42, 0.6], [760, 36, 0.8], [950, 46, 0.75]];

/** Play an instrument for a moment. Ends whatever was being tried. False when its sound could not be loaded. */
export async function tryEntry(e: Pick<Entry, 'patch' | 'instrument' | 'home' | 'drums'>): Promise<boolean> {
  stopTrying();
  const mine = turn, ctx = engine.ensure();
  const info = recordedIn(e.patch), beat = e.drums || info?.family === 'drums';
  let ok = true;
  if (info) ok = (await Promise.all((beat ? BEAT : [[0, e.home, 0.8]]).map(([, pitch, vel]) => loadNote(info.id, { pitch, vel }, ctx)))).every(Boolean);
  else if (e.patch) ok = !(await loadPatches([e.patch], ctx)).length; else ok = !(await engine.preload(e.instrument)).failed;
  // Another one was asked for while this one was loading.
  if (mine !== turn || !ok) return ok;
  const play = (note: number, vel: number, ms: number) => {
    const off = engine.hold(e.instrument, note, vel, 'preview', e.patch);
    release.push(off);
    timers.push(setTimeout(off, ms));
  };
  if (beat) for (const [ms, note, vel] of BEAT) timers.push(setTimeout(() => play(note, vel, 150), ms));
  else play(e.home, 0.8, 1100);
  return true;
}
