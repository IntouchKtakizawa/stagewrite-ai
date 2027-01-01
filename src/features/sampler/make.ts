// New tracks from sounds. Everything slow happens first, so the song changes once and one undo takes it all back.
import { analyse } from '../../audio/analysis/run';
import { loadAsset, shapedSeconds } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import { setUi, type Studio } from '../../app/studio';
import { getAsset } from '../../state/assets';
import { chopOver } from '../../state/chop';
import { plainName } from '../../state/clips';
import type { PadsPatch, Patch } from '../../state/daw';
import { addTrack, LIMITS, newTrack, type Project } from '../../state/project';
import { placeAll } from '../../state/patterns';
import { attackSlices, chopPatterns, equalSlices, slicesFromCuts, MAX_PADS, nearTempo, newPad, PAD_BASE, padsFromSlices } from '../../state/slices';
import { layoutSong } from '../../audio/arrange';
import { barAt } from '../../music/metre';
import { PPQ } from '../../music/timing';
import { analyseAsset } from './actions';
import { fileSays, touchSound } from './library';
import { newSampler, paramsFrom, saysParams } from './params';

/** The shortest piece a cut may leave, in seconds. */
export const LEAST = 0.01;

/** Add a track that plays a patch, and select it. `also` is part of the same step, and `note` is said after it. False when the song has no room. */
export function addPatchTrack({ api, toast }: Pick<Studio, 'api' | 'toast'>, name: string, patch: Patch, also: (p: Project, trackId: string) => Project = (p) => p, note: string | ((after: Project) => string) = ''): boolean {
  const track = { ...newTrack('piano', name.slice(0, LIMITS.trackName)), patch }, before = api.current();
  if (before.tracks.length >= LIMITS.tracks) { toast(`A song holds up to ${LIMITS.tracks} tracks. Delete one to make room.`); return false; }
  const after = api.update((p) => also(addTrack(p, track), track.id));
  setUi({ trackId: track.id });
  toast(`Added the track “${track.name}”${typeof note === 'string' ? note : note(after)}`, { label: 'Undo', run: () => { if (!api.undoIfLatest(after)) toast('The song has been changed since. Use Undo to step back.'); } });
  return true;
}

const MISSING = 'This sound is no longer on this device.';

/** Opening and cutting a long sound takes a while, and another song may be open by then. */
function stillOpen({ api, toast }: Studio, songId: string): boolean {
  if (api.current().id === songId) return true;
  toast('Another song was opened, so no track was added.');
  return false;
}

export async function makeSamplerTrack(studio: Studio, assetId: string): Promise<boolean> {
  const song = studio.api.current().id;
  const info = await getAsset(assetId);
  if (!info) { studio.toast(MISSING); return false; }
  const name = plainName(info.name), said = await fileSays(assetId);
  if (!stillOpen(studio, song)) return false;
  void touchSound(assetId);
  return addPatchTrack(studio, name, newSampler(`asset:${assetId}`, name, paramsFrom(said)), undefined, saysParams(said));
}

/** Cut at the places the file marks, at the attacks, or into sixteen equal parts when there are none to speak of. */
export async function chopToPads(assetId: string) {
  const info = await getAsset(assetId), buffer = info && await loadAsset(assetId, engine.ensure().sampleRate);
  if (!info || !buffer) return null;
  const marked = slicesFromCuts((await fileSays(assetId)).cues ?? [], { least: LEAST / buffer.duration });
  if (marked.length > 1) return padsFromSlices(`asset:${assetId}`, plainName(info.name), marked);
  const found = attackSlices(await analyse(buffer, { kind: 'attacks', sensitivity: 0.5 }), 0.03 / buffer.duration);
  return padsFromSlices(`asset:${assetId}`, plainName(info.name), found.length > 1 ? found : buffer.duration < 0.8 ? [{ start: 0, end: 1 }] : equalSlices(16));
}

/** What a cut needs to be played back in time: how long the sound is, and its tempo when it is known. */
export interface Timing { seconds: number; bpm: number | null; estimated: boolean }
export async function timingOf(assetId: string): Promise<Timing> {
  const [info, facts] = await Promise.all([getAsset(assetId), analyseAsset(assetId).catch(() => null)]);
  return { seconds: info?.seconds ?? 0, bpm: facts?.tempo?.bpm ?? null, estimated: !!facts?.tempo?.estimated };
}
/** The bar the playhead is in, where a new pattern goes, and the patterns that replay the cuts from there. `ticks` is how long the sound is in them. */
export function replayOf(p: Project, patch: PadsPatch, t: Timing, tick = engine.tick) {
  const { start, ts } = barAt(layoutSong(p).metres, tick), bpm = t.bpm === null ? p.bpm : t.estimated ? nearTempo(t.bpm, p.bpm) : t.bpm;
  return { start, ticks: t.seconds * (bpm / 60) * PPQ, patterns: chopPatterns(patch.name, patch.pads, t.seconds, bpm, ts) };
}

/** A track with one whole sound on each pad, in the order given. */
export function makeKitTrack(studio: Studio, sounds: readonly { id: string; name: string }[]): boolean {
  const pads = sounds.slice(0, MAX_PADS).map((s, i) => newPad(PAD_BASE + i, `asset:${s.id}`, plainName(s.name)));
  const done = addPatchTrack(studio, 'Pads', { type: 'pads', name: 'Pads', pads });
  if (done && sounds.length > pads.length) studio.toast(`There is room for ${MAX_PADS} pads. ${sounds.length - pads.length} more sounds are in My Sounds.`);
  return done;
}

export async function makePadsTrack(studio: Studio, assetId: string, clipId?: string): Promise<boolean> {
  const song = studio.api.current().id, made = await chopToPads(assetId), timing = made && await timingOf(assetId);
  if (!stillOpen(studio, song)) return false;
  if (!made || !timing) { studio.toast(MISSING); return false; }
  void touchSound(assetId);
  const clip = studio.api.current().clips.find((c) => c.id === clipId && c.asset === assetId);
  const done = clip ? addPatchTrack(studio, `${made.patch.name.slice(0, LIMITS.trackName - 6)} chops`, made.patch, (p, id) => {
    const r = replayOf(p, made.patch, timing, clip.start);
    return chopOver(p, id, r.patterns, clip, shapedSeconds(timing.seconds, clip), r.ticks) ?? p;
  }, (now) => (!clip.mute && now.clips.some((c) => c.id === clip.id && c.mute) ? '. The recording it is cut from is muted' : ''))
    : addPatchTrack(studio, made.patch.name, made.patch, (p, id) => { const r = replayOf(p, made.patch, timing); return placeAll(p, id, r.patterns, r.start) ?? p; });
  if (done && made.left) studio.toast(`There is room for ${made.patch.pads.length} pads. ${made.left} more pieces were left out.`);
  return done;
}
