import { useState } from 'react';
import type { Command } from '../../app/commands';
import { getUi, setUi, showEditor, useStudio, useUi } from '../../app/studio';
import { importAudio, shapedSeconds } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import type { MenuItem } from '../../components/Menu';
import { chooseTake, clipEnd, crossfade, duplicateClips, moveClips, placeAssets, removeClips, reverseClip, splitClips, updateClips } from '../../state/clips';
import type { AssetInfo } from '../../state/assets';
import { audioFile } from './useAudioFiles';
import { clipPeak } from './wave';

export const AUDIO_TYPES = 'audio/*,.wav,.mp3,.flac,.aif,.aiff,.m4a,.aac,.ogg,.oga,.opus';
/** Larger files would need several gigabytes once decoded, which a browser tab does not have. */
const MAX_BYTES = 512 * 2 ** 20;
/** Loudest point after normalising: -1 dB, which leaves room for conversion to MP3 and the like. */
const NORMAL = 10 ** (-1 / 20);

/** Everything that can be done to the recordings on the timeline, shared by the menu, the keys and the pointer. */
export function useClipActions() {
  const { api, project: p, toast } = useStudio();
  const ids = useUi((s) => s.clipIds);
  const trackId = useUi((s) => s.trackId);
  const [busy, setBusy] = useState<string | null>(null);
  const mine = p.clips.filter((c) => ids.has(c.id)), one = mine.length === 1 ? mine[0] : null;
  const some = mine.length > 0;

  /** Put stored files on the timeline and select them. */
  const placeStored = (assets: readonly AssetInfo[], tick: number, to: string | null) => {
    const before = api.current(), r = placeAssets(before, assets, tick, to);
    if (!r.ids.length) { toast('There is no room for more tracks or recordings in this song.'); return; }
    // The song may have changed since, so the same step is taken again on what is there now.
    api.update((prev) => (prev === before ? r.project : placeAssets(prev, assets, tick, to).project));
    setUi({ trackId: r.trackIds[0], clipIds: new Set(r.ids) });
    if (r.ids.length < assets.length) toast(`Added ${r.ids.length} of ${assets.length} files. The song has no room for the rest.`);
  };

  const place = async (files: readonly File[], tick: number, to: string | null) => {
    const song = p.id, assets: AssetInfo[] = [], failed: string[] = [];
    for (const [i, f] of files.entries()) {
      setBusy(files.length > 1 ? `Importing ${i + 1} of ${files.length}: ${f.name}` : `Importing ${f.name}`);
      try {
        if (f.size > MAX_BYTES) throw new Error('it is larger than 512 MB');
        assets.push((await importAudio(await f.arrayBuffer(), f.name, f.type)).info);
      } catch (e) { failed.push(`${f.name}: ${e instanceof Error ? e.message : 'it could not be read'}`); }
    }
    setBusy(null);
    if (failed.length) toast(failed.length === 1 ? `Not imported. ${failed[0]}` : `${failed.length} files were not imported. ${failed.join(' ')}`, undefined, true);
    if (!assets.length) return;
    if (api.current().id !== song) { toast('The files are stored in My Sounds. Another song is open now, so they were not placed.'); return; }
    placeStored(assets, tick, to);
  };
  const pick = () => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = AUDIO_TYPES; input.multiple = true;
    // Several files become tracks of their own. One file goes on the audio track that is selected.
    input.onchange = () => {
      const files = [...(input.files ?? [])], t = p.tracks.find((x) => x.id === getUi().trackId);
      if (files.length) void place(files, engine.tick, files.length === 1 && t?.kind === 'audio' ? t.id : null);
    };
    input.click();
  };

  const remove = () => { api.update((prev) => removeClips(prev, ids)); setUi({ clipIds: new Set() }); };
  const nudge = (by: number) => api.update((prev) => moveClips(prev, ids, by), { key: 'clip-nudge' });
  const split = () => {
    const at = engine.tick, r = splitClips(api.current(), ids, at);
    if (!r.ids.length) { toast('Put the playhead inside the recording to split it there.'); return; }
    api.update(() => r.project);
    setUi({ clipIds: new Set(r.ids) });
  };
  const duplicate = () => { const r = duplicateClips(api.current(), ids); if (!r.ids.length) return; api.update(() => r.project); setUi({ clipIds: new Set(r.ids) }); };
  const reverse = () => api.update((prev) => mine.reduce((x, c) => { const info = audioFile(c.asset).info; return info ? reverseClip(x, c.id, shapedSeconds(info.seconds, c)) : x; }, prev));
  const normalise = () => {
    let quiet = 0;
    api.update((prev) => mine.reduce((x, c) => {
      const f = audioFile(c.asset);
      const top = f.info && f.peaks ? clipPeak(c, f.peaks, f.info.seconds) : 0;
      if (top < 0.01) { quiet++; return x; }
      return updateClips(x, [c.id], { gain: Math.min(8, NORMAL / top) });
    }, prev));
    if (quiet) toast(quiet === mine.length ? 'There is no sound to normalise.' : `${quiet} recordings are silent and were left as they are.`);
  };
  const muted = some && mine.every((c) => c.mute);
  const overlap = mine.some((a) => mine.some((b) => a !== b && a.trackId === b.trackId && a.start <= b.start && clipEnd(p, a) > b.start));
  const loop = () => api.update((prev) => updateClips(prev, [one!.id], { loopLength: one!.loopLength ? 0 : one!.length }));

  const items = (): MenuItem[] => [
    { id: 'edit', label: 'Edit audio', run: () => showEditor('audio') },
    { id: 'split', label: 'Split at the playhead', run: split },
    { id: 'duplicate', label: 'Duplicate', run: duplicate },
    { id: 'mute', label: 'Mute', checked: muted, run: () => api.update((prev) => updateClips(prev, ids, { mute: !muted })) },
    { id: 'reverse', label: 'Reverse', checked: !!one?.reverse, rule: true, run: reverse },
    { id: 'normalise', label: 'Normalise to −1 dB', run: normalise },
    { id: 'loop', label: 'Loop', checked: !!one?.loopLength, disabled: !one, hint: one ? undefined : 'Choose one recording', run: loop },
    { id: 'crossfade', label: 'Crossfade', disabled: !overlap, hint: overlap ? undefined : 'Choose two that overlap', run: () => api.update((prev) => crossfade(prev, ids)) },
    ...(one?.takes ? [{ id: 'takes', label: 'Takes', items: takeItems() }] : []),
    { id: 'delete', label: 'Delete', danger: true, rule: true, run: remove },
  ];
  const takeItems = (): MenuItem[] => p.clips.filter((c) => c.takes && c.takes === one?.takes).map((c, i) => ({
    id: c.id, label: `Take ${i + 1}: ${c.name}`, checked: !c.mute, run: () => { api.update((prev) => chooseTake(prev, c.id)); setUi({ clipIds: new Set([c.id]) }); },
  }));

  const why = 'no recording is selected';
  const commands: Command[] = [
    { id: 'clip.import', label: 'Import audio to the timeline…', menu: 'File', group: 'io', keys: ['Alt+I'], run: pick },
    { id: 'clip.split', label: 'Split recording at the playhead', menu: 'Edit', group: 'clip', keys: ['Alt+K'], enabled: some, why, run: split },
    { id: 'clip.duplicate', label: 'Duplicate recording', menu: 'Edit', group: 'clip', keys: ['Alt+Shift+D'], enabled: some, why, run: duplicate },
    { id: 'clip.reverse', label: 'Reverse recording', menu: 'Edit', group: 'clip', enabled: some, why, run: reverse },
    { id: 'clip.normalise', label: 'Normalise recording', menu: 'Edit', group: 'clip', enabled: some, why, run: normalise },
  ];
  return { busy, trackId, place, placeStored, pick, remove, nudge, items, takeItems, commands };
}
