import { useState } from 'react';
import type { Command } from '../../app/commands';
import { getUi, setUi, showEditor, useStudio, useUi } from '../../app/studio';
import type { Project } from '../../state/project';
import { shapedSeconds } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import type { MenuItem } from '../../components/Menu';
import { chooseTake, clipEnd, crossfade, duplicateClips, moveClips, placeAssets, removeClips, reverseClip, splitClips, stretchClips, updateClips } from '../../state/clips';
import type { AssetInfo } from '../../state/assets';
import { importAudioFiles } from '../io/importAudioFiles';
import { audioFile } from './useAudioFiles';
import { clipPeak } from './wave';
import { cutClip } from '../../audio/clips/cut';
import { loadBuffer } from '../../audio/clips/buffers';
import { download } from '../../audio/midi';
import { encodeWav } from '../../audio/wav';
import { getAsset } from '../../state/assets';
import { speedForTempo } from '../../state/clipTiming';
import { analyseAsset, chopSample, openInSampler } from '../sampler/actions';
import { touchSound } from '../sampler/library';
import { keyName } from '../sampler/patch';

export const AUDIO_TYPES = 'audio/*,.wav,.mp3,.flac,.aif,.aiff,.m4a,.aac,.ogg,.oga,.opus';
/** Loudest point after normalising: -1 dB, which leaves room for conversion to MP3 and the like. */
const NORMAL = 10 ** (-1 / 20);

const nativeOr = (rate = 48000) => (rate >= 8000 && rate <= 96000 ? rate : 48000);

/** Everything that can be done to the recordings on the timeline, shared by the menu, the keys and the pointer. */
export function useClipActions() {
  const { api, project: p, toast, flats } = useStudio();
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

  /** A sound from My Sounds. */
  const placeSound = (id: string, tick: number, to: string | null) => {
    void getAsset(id).then((info) => { if (info) { placeStored([info], tick, to); void touchSound(id); } else toast('This sound is not on this device any more.'); });
  };
  const place = async (files: readonly File[], tick: number, to: string | null) => {
    const song = p.id;
    const { assets, failed } = await importAudioFiles(files, ({ done, total, name }) => setBusy(total > 1 ? `Importing ${done + 1} of ${total}: ${name}` : `Importing ${name}`));
    setBusy(null);
    if (failed.length) toast(failed.length === 1 ? `Not imported. ${failed[0].name}: ${failed[0].reason}` : `${failed.length} files were not imported. ${failed.map((f) => `${f.name}: ${f.reason}`).join(' ')}`, undefined, true);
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

  /** Finds the tempo and key of the recording, and says what it found. */
  const detect = async () => {
    if (!one) return;
    const f = await analyseAsset(one.asset).catch(() => null);
    const found = [f?.tempo && `${f.tempo.estimated ? 'about ' : ''}${+f.tempo.bpm.toFixed(1)} BPM`, f?.key && keyName(f.key, flats)].filter(Boolean);
    toast(found.length ? `${one.name}: ${found.join(', ')}` : f ? 'No steady tempo or key was found.' : 'The sound could not be analysed.', { label: 'Edit audio', run: () => showEditor('audio') });
  };
  /** Each recording is brought from its own tempo to that of the song. */
  const match = async () => {
    const found = await Promise.all(mine.map(async (c) => ({ id: c.id, bpm: (await analyseAsset(c.asset).catch(() => null))?.tempo?.bpm })));
    const known = found.filter((f) => f.bpm);
    if (known.length) api.update((prev) => known.reduce<Project>((x, f) => { const c = x.clips.find((y) => y.id === f.id); return c ? stretchClips(x, [c.id], speedForTempo(x, c, f.bpm!)) : x; }, prev));
    const missed = found.length - known.length;
    if (missed) toast(missed === found.length ? 'No steady tempo was found. Type it in the audio editor if you know it.' : `${missed} recordings have no steady tempo and were left as they are.`, { label: 'Edit audio', run: () => showEditor('audio') });
  };
  /** The recording as it plays, without the effects and mixer of its track. */
  const exportClip = async () => {
    if (!one) return;
    try {
      const b = await loadBuffer(one, nativeOr(audioFile(one.asset).info?.sampleRate));
      if (!b) { toast('The file of this recording is not on this device.'); return; }
      download(await encodeWav(cutClip(b, one), b.sampleRate, 24), `${one.name.replace(/[\\/:*?"<>|]/g, '-')}.wav`, 'audio/wav');
    } catch { toast('This recording could not be exported.', undefined, true); }
  };

  const items = (): MenuItem[] => [
    { id: 'edit', label: 'Edit audio', run: () => showEditor('audio') },
    { id: 'split', label: 'Split at the playhead', run: split },
    { id: 'duplicate', label: 'Duplicate', run: duplicate },
    { id: 'mute', label: 'Mute', checked: muted, run: () => api.update((prev) => updateClips(prev, ids, { mute: !muted })) },
    { id: 'reverse', label: 'Reverse', checked: !!one?.reverse, rule: true, run: reverse },
    { id: 'normalise', label: 'Normalise to −1 dB', run: normalise },
    { id: 'loop', label: 'Loop', checked: !!one?.loopLength, disabled: !one, hint: one ? undefined : 'Choose one recording', run: loop },
    { id: 'sampler', label: 'Open in sampler', disabled: !one, rule: true, run: () => openInSampler(one!.asset) },
    { id: 'chop', label: 'Chop sample', disabled: !one, run: () => chopSample(one!.asset) },
    { id: 'detect', label: 'Detect tempo and key', disabled: !one, run: () => void detect() },
    { id: 'match', label: 'Match the tempo of the song', run: () => void match() },
    { id: 'export', label: 'Export region as WAV', disabled: !one, run: () => void exportClip() },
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
  return { busy, trackId, place, placeSound, placeStored, pick, remove, nudge, items, takeItems, commands };
}
