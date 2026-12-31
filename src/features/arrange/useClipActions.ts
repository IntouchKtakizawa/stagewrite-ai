import { useRef, useState, useSyncExternalStore } from 'react';
import { comboOf, type Command } from '../../app/commands';
import { getUi, setUi, showEditor, useStudio, useUi } from '../../app/studio';
import type { Project } from '../../state/project';
import { shapedSeconds } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import type { MenuItem } from '../../components/Menu';
import { addClips, chooseTake, clipEnd, crossfade, placeAssets, reverseClip, slipClips, splitClips, stretchClips, trimEnd, trimStart, updateClips } from '../../state/clips';
import { newClip } from '../../state/daw';
import { closeGap, copyRegions, covered, crossOverlaps, duplicateRegions, moveRegions, pasteRegions, regionsOf, removeRegions, type Board } from '../../state/regions';
import { cutSong, insertSong, WHOLE_BARS, type Timed } from '../../state/time';
import { tempoOf } from '../../music/tempo';
import type { AssetInfo } from '../../state/assets';
import { importAudioFiles } from '../io/importAudioFiles';
import { audioFile } from './useAudioFiles';
import { clipPeak } from './wave';
import { chooseRegions, useRegions } from './dragSelect';
import type { Grid } from './layout';
import { soundOf } from './useClipDrag';
import { getArrange } from './view';
import { cutClip } from '../../audio/clips/cut';
import { joinParts } from '../../audio/clips/join';
import { importAudio, loadBuffer } from '../../audio/clips/buffers';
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

/** What was cut or copied. It outlives the song, so regions can be taken to another one. */
let board: Board | null = null;
const listeners = new Set<() => void>();
const setBoard = (b: Board) => { board = b; listeners.forEach((l) => l()); };
const useBoard = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => board);

/** Seconds that a fine step moves a region or its sound by. */
const FINE_STEP = 0.01;
/** Where recordings have come to overlap they fade into each other, unless that is turned off. */
const settled = (before: Project, after: Project) => (getArrange().cross ? crossOverlaps(before, after) : after);

/** Everything that can be done to the regions on the timeline, shared by the menu, the keys and the pointer. */
export function useClipActions() {
  const { api, project: p, toast, flats } = useStudio();
  const ids = useRegions(p), held = useBoard(), range = useUi((s) => s.loopRegion);
  const trackId = useUi((s) => s.trackId);
  const [busy, setBusy] = useState<string | null>(null);
  const mine = p.clips.filter((c) => ids.has(c.id)), one = mine.length === 1 ? mine[0] : null;
  const some = mine.length > 0, any = ids.size > 0, sounding = mine.filter((c) => !c.mute);
  const full = 'The song has no room for more regions.';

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

  /** Take a change over and choose what came of it. */
  const put = (made: { project: Project; ids: string[] }, before: Project) => {
    if (!made.ids.length) { toast(full); return false; }
    const after = settled(before, made.project);
    api.update(() => after); chooseRegions(after, made.ids);
    return true;
  };
  const remove = () => { const before = api.current(); api.update(() => settled(before, removeRegions(before, ids))); setUi({ clipIds: new Set() }); };
  /** Steps with the keys are counted from where they began, so a region that passes over another leaves it whole. */
  const steps = useRef<{ base: Project; out: Project; ids: string; by: number } | null>(null);
  const shift = (by: number) => {
    const now = api.current(), s = steps.current, key = [...ids].join(), on = s && s.ids === key && s.out.clips === now.clips && s.out.blocks === now.blocks ? s : { base: now, by: 0 };
    const from = { ...now, clips: on.base.clips, blocks: on.base.blocks }, first = Math.min(...regionsOf(from).filter((r) => ids.has(r.id)).map((r) => r.start)), total = Math.max(-first, on.by + by);
    const out = settled(from, moveRegions(from, ids, total));
    steps.current = { base: from, out, ids: key, by: total };
    api.update(() => out, { key: `clip-nudge-${key.slice(0, 80)}` });
  };
  const nudge = (dir: 1 | -1, grid: Grid) => shift(dir * grid.unitAt(Math.min(...regionsOf(p).filter((r) => ids.has(r.id)).map((r) => r.start))));
  const nudgeFine = (dir: 1 | -1) => { const at = Math.min(...regionsOf(p).filter((r) => ids.has(r.id)).map((r) => r.start)), tempo = tempoOf(p); shift(dir * Math.max(1, Math.round(tempo.after(at, FINE_STEP) - at))); };
  /** Choose the next or the previous region of the selected track. */
  const walk = (dir: 1 | -1): boolean => {
    const row = regionsOf(p).filter((r) => r.trackId === getUi().trackId).sort((a, b) => a.start - b.start);
    if (!row.length) return false;
    const now = row.findIndex((r) => ids.has(r.id));
    chooseRegions(p, [row[now < 0 ? (dir > 0 ? 0 : row.length - 1) : Math.min(row.length - 1, Math.max(0, now + dir))].id]);
    return true;
  };
  const choose = (fits: (r: { start: number; end: number }) => boolean, none: string) => { const found = regionsOf(p).filter(fits); chooseRegions(p, found.map((r) => r.id)); if (!found.length) toast(none); };

  // ---------- cut, copy and paste ----------
  const copy = () => { const b = copyRegions(api.current(), ids); if (b) setBoard(b); return !!b; };
  const cut = () => { if (copy()) remove(); };
  const paste = (inPlace = false) => {
    if (!held) return;
    const before = api.current(), at = inPlace ? held.from : Math.round(engine.tick);
    // The next one goes after it, so pasting again and again makes a row.
    if (put(pasteRegions(before, held, at, inPlace ? null : getUi().trackId), before) && !inPlace && !engine.playing) engine.seek(at + held.length);
  };

  // ---------- time ----------
  /** The playhead stays with what it stood in front of. */
  const timed = (r: Timed, done: () => void) => { if ('why' in r) { toast(r.why); return; } api.update(() => r.project); done(); };
  const without = (from: number, to: number) => { const t = engine.tick; if (t > from) engine.seek(t >= to ? t - (to - from) : from); };
  const cutTime = () => { if (range) timed(cutSong(api.current(), Math.round(range.start), Math.round(range.end)), () => { setUi({ loopRegion: null, clipIds: new Set() }); without(range.start, range.end); }); };
  const insertTime = () => { if (range) timed(insertSong(api.current(), Math.round(range.start), Math.round(range.end - range.start)), () => { if (engine.tick >= range.start && !engine.playing) engine.seek(range.start); }); };
  const closeOne = () => { const before = api.current(), after = closeGap(before, ids); if (after === before) { toast(full); return; } api.update(() => settled(before, after)); setUi({ clipIds: new Set() }); };
  const closeAll = () => {
    const spans = covered(api.current(), ids).reverse();
    let r: Timed = { project: removeRegions(api.current(), ids) };
    for (const { start, end } of spans) if ('project' in r) r = cutSong(r.project, start, end);
    if ('why' in r && r.why === WHOLE_BARS) r = { why: 'Chords and notes go by whole bars, and these regions do not. Close the gap on their own track, or put their ends on bar lines.' };
    timed(r, () => { setUi({ clipIds: new Set(), loopRegion: null }); for (const { start, end } of spans) without(start, end); });
  };
  const marker = (dir: 1 | -1) => {
    // While playing, the marker that was just passed does not count as the previous one.
    const t = engine.tick - (dir < 0 && engine.playing ? tempoOf(p).after(0, 0.5) : 0), to = dir > 0 ? p.markers.find((m) => m.tick > t + 0.5) : p.markers.findLast((m) => m.tick < t - 0.5);
    if (to) engine.seek(to.tick); else toast(dir > 0 ? 'There is no marker after this.' : 'There is no marker before this.');
  };

  // ---------- the sound inside ----------
  const slip = (dir: 1 | -1) => api.update((prev) => slipClips(prev, ids, dir * FINE_STEP, soundOf), { key: 'clip-slip' });
  const trimTo = (end: boolean) => {
    const at = Math.round(engine.tick), before = api.current(), under = before.clips.filter((c) => ids.has(c.id) && c.start < at && clipEnd(before, c) > at);
    if (!under.length) { toast('Put the playhead inside the recording to trim it there.'); return; }
    api.update(() => settled(before, under.reduce((x, c) => (end ? trimEnd(x, c.id, at, soundOf(c)) : trimStart(x, c.id, at)), before)));
  };
  const joinable = sounding.length > 1 && sounding.every((c) => c.trackId === sounding[0].trackId);
  /** Make one new file of several recordings, as they sound now. Their own files stay in My Sounds, and undo brings the regions back. */
  const join = async () => {
    if (!joinable) return;
    const song = p.id, parts = [...sounding].sort((a, b) => a.start - b.start), tempo = tempoOf(p);
    setBusy('Joining recordings');
    try {
      const rate = Math.max(...parts.map((c) => nativeOr(audioFile(c.asset).info?.sampleRate))), sounds = [];
      for (const c of parts) {
        const b = await loadBuffer(c, rate);
        if (!b) { toast(`The file of ${c.name} is not on this device, so nothing was joined.`); return; }
        sounds.push({ at: tempo.between(parts[0].start, c.start), channels: cutClip(b, c) });
      }
      const name = `${parts[0].name} joined`.slice(0, 80), { info } = await importAudio(await (await encodeWav(joinParts(sounds, rate), rate, 32)).arrayBuffer(), `${name}.wav`, 'audio/wav', 'bounce');
      const now = api.current();
      if (now.id !== song || parts.some((c) => !now.clips.includes(c))) { toast('The regions were changed while they were joined. The new file is in My Sounds.'); return; }
      const groups = new Set(parts.map((c) => c.takes)), made = newClip({ trackId: parts[0].trackId, name, asset: info.id, start: parts[0].start, length: info.seconds, colour: parts[0].colour, takes: groups.size === 1 ? parts[0].takes : null });
      api.update((prev) => addClips(removeRegions(prev, new Set(parts.map((c) => c.id))), [made]));
      setUi({ clipIds: new Set([made.id]) });
    } catch { toast('These recordings could not be joined. Nothing was changed.', undefined, true); } finally { setBusy(null); }
  };

  const split = () => {
    const at = engine.tick, r = splitClips(api.current(), ids, at);
    if (!r.ids.length) { toast('Put the playhead inside the recording to split it there.'); return; }
    api.update(() => r.project);
    setUi({ clipIds: new Set(r.ids) });
  };
  const duplicate = () => { const before = api.current(); put(duplicateRegions(before, ids), before); };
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

  const edits = (): MenuItem[] => [
    { id: 'cut', label: 'Cut', rule: some, run: cut }, { id: 'copy', label: 'Copy', run: copy },
    { id: 'paste', label: 'Paste at the playhead', disabled: !held, hint: held ? undefined : 'Nothing was copied', run: () => paste() },
    { id: 'duplicate', label: 'Duplicate', run: duplicate },
  ];
  const ends = (): MenuItem[] => [
    { id: 'delete', label: 'Delete', danger: true, rule: true, run: remove },
    { id: 'gap', label: 'Close the gap', items: [{ id: 'one', label: 'Take out and close up this track', run: closeOne }, { id: 'all', label: 'Take out this time on every track', run: closeAll }] },
  ];
  const items = (): MenuItem[] => (!some ? [...edits(), ...ends()] : [
    { id: 'edit', label: 'Edit audio', run: () => showEditor('audio') },
    { id: 'split', label: 'Split at the playhead', run: split },
    { id: 'join', label: 'Join to one recording', disabled: !joinable, hint: joinable ? undefined : 'Choose several on one track', run: () => void join() },
    ...edits(),
    { id: 'mute', label: 'Mute', checked: muted, rule: true, run: () => api.update((prev) => updateClips(prev, ids, { mute: !muted })) },
    { id: 'reverse', label: 'Reverse', checked: !!one?.reverse, run: reverse },
    { id: 'normalise', label: 'Normalise to −1 dB', run: normalise },
    { id: 'loop', label: 'Loop', checked: !!one?.loopLength, disabled: !one, hint: one ? undefined : 'Choose one recording', run: loop },
    { id: 'sampler', label: 'Open in sampler', disabled: !one, rule: true, run: () => openInSampler(one!.asset) },
    { id: 'chop', label: 'Chop sample', disabled: !one, run: () => chopSample(one!.asset) },
    { id: 'detect', label: 'Detect tempo and key', disabled: !one, run: () => void detect() },
    { id: 'match', label: 'Match the tempo of the song', run: () => void match() },
    { id: 'export', label: 'Export region as WAV', disabled: !one, run: () => void exportClip() },
    { id: 'crossfade', label: 'Crossfade', disabled: !overlap, hint: overlap ? undefined : 'Choose two that overlap', run: () => api.update((prev) => crossfade(prev, ids)) },
    ...(one?.takes ? [{ id: 'takes', label: 'Takes', items: takeItems() }] : []),
    ...ends(),
  ]);
  const takeItems = (): MenuItem[] => p.clips.filter((c) => c.takes && c.takes === one?.takes).map((c, i) => ({
    id: c.id, label: `Take ${i + 1}: ${c.name}`, checked: !c.mute, run: () => { api.update((prev) => chooseTake(prev, c.id)); setUi({ clipIds: new Set([c.id]) }); },
  }));

  const why = 'no recording is selected', none = 'no region is selected', noRange = 'no loop region is set', noMarks = 'the song has no markers';
  const commands: Command[] = [
    { id: 'clip.import', label: 'Import audio to the timeline…', menu: 'File', group: 'io', keys: ['Alt+I'], run: pick },
    { id: 'region.cut', label: 'Cut regions', timeline: true, menu: 'Edit', group: 'region', keys: ['Mod+X'], enabled: any, why: none, run: cut },
    { id: 'region.copy', label: 'Copy regions', timeline: true, menu: 'Edit', group: 'region', keys: ['Mod+C'], enabled: any, why: none, run: copy },
    { id: 'region.paste', label: 'Paste regions at the playhead', timeline: true, menu: 'Edit', group: 'region', keys: ['Mod+V'], enabled: !!held, why: 'no region was copied', run: () => paste() },
    { id: 'region.pasteplace', label: 'Paste regions where they were', timeline: true, menu: 'Edit', group: 'region', keys: ['Mod+Shift+V'], enabled: !!held, why: 'no region was copied', run: () => paste(true) },
    { id: 'clip.duplicate', label: 'Duplicate regions', menu: 'Edit', group: 'region', keys: ['Alt+Shift+D'], enabled: any, why: none, run: duplicate },
    { id: 'region.duplicate', label: 'Duplicate regions on the timeline', timeline: true, menu: 'Edit', group: 'region', keys: ['Mod+D'], hidden: true, enabled: any, why: none, run: duplicate },
    { id: 'region.delete', label: 'Delete regions', menu: 'Edit', group: 'region', enabled: any, why: none, run: remove },
    { id: 'region.all', label: 'Select all regions', timeline: true, menu: 'Edit', group: 'region', keys: ['Mod+A'], enabled: p.clips.length + p.blocks.length > 0, why: 'the timeline has no regions', run: () => choose(() => true, '') },
    { id: 'region.after', label: 'Select regions from the playhead on', timeline: true, menu: 'Edit', group: 'region', keys: ['Alt+Shift+A'], hidden: true, run: () => choose((r) => r.start >= Math.round(engine.tick), 'No region begins after the playhead.') },
    { id: 'region.range', label: 'Select regions in the loop region', timeline: true, menu: 'Edit', group: 'region', keys: ['Alt+Shift+S'], hidden: true, enabled: !!range, why: noRange, run: () => choose((r) => !!range && r.start < range.end && r.end > range.start, 'There is no region there.') },
    { id: 'region.next', label: 'Select the next region of the track', timeline: true, menu: 'Edit', group: 'region', keys: ['Alt+Shift+W'], repeat: true, hidden: true, run: () => { walk(1); } },
    { id: 'region.previous', label: 'Select the previous region of the track', timeline: true, menu: 'Edit', group: 'region', keys: ['Alt+Shift+Q'], repeat: true, hidden: true, run: () => { walk(-1); } },
    { id: 'region.later', label: 'Move regions 10 ms later', timeline: true, menu: 'Edit', group: 'region', keys: ['Mod+Shift+ArrowRight'], repeat: true, hidden: true, enabled: any, why: none, run: () => nudgeFine(1) },
    { id: 'region.earlier', label: 'Move regions 10 ms earlier', timeline: true, menu: 'Edit', group: 'region', keys: ['Mod+Shift+ArrowLeft'], repeat: true, hidden: true, enabled: any, why: none, run: () => nudgeFine(-1) },
    { id: 'clip.split', label: 'Split recording at the playhead', menu: 'Edit', group: 'clip', keys: ['Alt+P'], enabled: some, why, run: split },
    { id: 'clip.join', label: 'Join recordings', menu: 'Edit', group: 'clip', keys: ['Alt+Shift+J'], enabled: joinable, why: 'choose several recordings on one track', run: () => void join() },
    { id: 'clip.reverse', label: 'Reverse recording', menu: 'Edit', group: 'clip', enabled: some, why, run: reverse },
    { id: 'clip.normalise', label: 'Normalise recording', menu: 'Edit', group: 'clip', enabled: some, why, run: normalise },
    { id: 'clip.trimstart', label: 'Trim the start of the recording to the playhead', menu: 'Edit', group: 'clip', keys: ['Alt+Shift+E'], hidden: true, enabled: some, why, run: () => trimTo(false) },
    { id: 'clip.trimend', label: 'Trim the end of the recording to the playhead', menu: 'Edit', group: 'clip', keys: ['Alt+E'], hidden: true, enabled: some, why, run: () => trimTo(true) },
    { id: 'clip.sliplater', label: 'Slip the sound 10 ms later inside the region', menu: 'Edit', group: 'clip', keys: ['Alt+Shift+ArrowRight'], repeat: true, hidden: true, enabled: some, why, run: () => slip(1) },
    { id: 'clip.slipearlier', label: 'Slip the sound 10 ms earlier inside the region', menu: 'Edit', group: 'clip', keys: ['Alt+Shift+ArrowLeft'], repeat: true, hidden: true, enabled: some, why, run: () => slip(-1) },
    { id: 'time.closetrack', label: 'Delete regions and close the gap on this track', timeline: true, menu: 'Edit', group: 'time', keys: ['Shift+Backspace'], enabled: any, why: none, run: closeOne },
    { id: 'time.closeall', label: 'Delete the time of the regions on every track', timeline: true, menu: 'Edit', group: 'time', enabled: any, why: none, keys: ['Alt+Shift+G'], run: closeAll },
    { id: 'time.cut', label: 'Cut the time of the loop region', menu: 'Edit', group: 'time', keys: ['Alt+Shift+X'], enabled: !!range, why: noRange, run: cutTime },
    { id: 'time.insert', label: 'Insert empty time at the loop region', menu: 'Edit', group: 'time', keys: ['Alt+Shift+I'], enabled: !!range, why: noRange, run: insertTime },
    { id: 'marks.next', label: 'Next marker', menu: 'Playback', group: 'marks', keys: ['Alt+W'], enabled: p.markers.length > 0, why: noMarks, run: () => marker(1) },
    { id: 'marks.previous', label: 'Previous marker', menu: 'Playback', group: 'marks', keys: ['Alt+Q'], enabled: p.markers.length > 0, why: noMarks, run: () => marker(-1) },
  ];
  /** The keys of the regions while the timeline has the focus: there they come before those of the open editor. */
  const key = (e: KeyboardEvent): boolean => {
    const combo = comboOf(e);
    if (any && (combo === 'Delete' || combo === 'Backspace')) { remove(); return true; }
    const c = commands.find((x) => x.enabled !== false && x.keys?.includes(combo));
    if (!c) return false;
    if (!e.repeat || c.repeat) c.run();
    return true;
  };
  return { busy, trackId, chosen: ids, place, placeSound, placeStored, pick, remove, nudge, walk, key, items, takeItems, commands };
}
