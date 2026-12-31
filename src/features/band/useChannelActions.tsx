import { BASS_STYLES, COMP_STYLES, DRUM_PRESETS, fitDrums, instrumentLabel, INSTRUMENTS, TRACK_INSTRUMENT_IDS, type ChordInstrument, type InstrumentId } from '../../audio/presets';
import type { MenuItem } from '../../components/Menu';
import { setUi, showEditor, useStudio, useUi } from '../../app/studio';
import { runCommand } from '../../app/commands';
import { newAudioTrack } from '../../state/clips';
import { uid } from '../../music/theory';
import { stepsPerBar } from '../../music/timing';
import {
  addBand, addTrack, BAND_CHANNELS, bandName, channelOrder, duplicateTrack, hasBand, isBand, LIMITS, moveChannels, newTrack, removeChannels, restoreChannels, setChannelVolume, setLook, toggleChannel, updatePlayback, updateTrack,
} from '../../state/project';
import { DAW_LIMITS } from '../../state/daw';
import { freeze, holds, isFrozen, unfreeze } from '../../state/freeze';
import { addBus, busOf, channelName, copyStrip, groupChannels, moveBus, newBus, pasteStrip, placeBounce, removeBus, restoreBus, setChannelPan, setOutput, updateBus } from '../../state/mixer';
import { copyChannel, useCopied } from '../mixer/clipboard';
import { runBounce, useBounceJob } from '../mixer/bounceJob';
import { preview } from '../mixer/inserts';
import { getView, pick, setView } from '../mixer/view';

const COLOURS = ['Pine', 'Blue', 'Ochre', 'Violet', 'Rose', 'Moss', 'Lagoon', 'Clay'];

/** The selected channel: a band channel, a bus or the master when one was picked, otherwise a written track. */
export function useSelectedChannel(): string | null {
  const { track, project } = useStudio();
  const id = useUi((s) => s.trackId);
  return hasBand(project, id) || id === 'master' || (id && busOf(project, id)) ? id : track?.id ?? null;
}

/** Everything that can be done to a channel, shared by the track headers, the mixer and the menus. */
export function useChannelActions() {
  const { api, project: p, toast } = useStudio();
  const { update } = api;
  const copied = useCopied(), bouncing = useBounceJob();
  const busesFull = p.buses.length >= DAW_LIMITS.buses;
  const full = p.tracks.length >= LIMITS.tracks;
  const fullHint = full ? `Limit of ${LIMITS.tracks}` : undefined;

  const add = (instrument: InstrumentId) => {
    const base = instrumentLabel(instrument);
    const taken = new Set(p.tracks.map((t) => t.name));
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
    const t = newTrack(instrument, name);
    update((prev) => addTrack(prev, t));
    setUi({ trackId: t.id });
  };
  const addAudio = () => {
    const taken = new Set(p.tracks.map((t) => t.name));
    let name = 'Audio';
    for (let n = 2; taken.has(name); n++) name = `Audio ${n}`;
    const t = newAudioTrack(name);
    update((prev) => addTrack(prev, t));
    setUi({ trackId: t.id });
  };
  const duplicate = (id: string) => {
    const copy = uid();
    if (!update((prev) => duplicateTrack(prev, id, copy)).tracks.some((t) => t.id === copy)) { toast('The song has no room for a copy of this track.'); return; }
    setUi({ trackId: copy });
  };
  /** Delete channels of the band and tracks alike, as one step that can be undone. */
  const remove = (...ids: string[]) => {
    const before = api.current(), order = channelOrder(before), gone = order.filter((id) => ids.includes(id));
    if (!gone.length) return;
    const what = gone.length === 1 ? channelName(before, gone[0]) : `${gone.length} tracks`, last = order.indexOf(gone[gone.length - 1]);
    const next = order.slice(last + 1).find((id) => !gone.includes(id)) ?? order.filter((id) => !gone.includes(id)).at(-1);
    update((prev) => removeChannels(prev, gone));
    setUi({ trackId: next ?? null });
    toast(`Deleted ${what}`, { label: 'Undo', run: () => {
      if (api.current().id !== before.id) { toast(`${what} belonged to "${before.name}", which is not open now.`); return; }
      update((prev) => restoreChannels(prev, before, gone));
      setUi({ trackId: gone[0] });
    } });
  };
  const rename = (id: string, name: string) => update((prev) => (isBand(id) ? setLook(prev, id, { name: name.trim().slice(0, LIMITS.trackName) }) : busOf(prev, id) ? updateBus(prev, id, { name }) : updateTrack(prev, id, { name: name.slice(0, LIMITS.trackName) })));
  const recolour = (id: string, colour: number) => update((prev) => (isBand(id) ? setLook(prev, id, { colour }) : busOf(prev, id) ? updateBus(prev, id, { colour }) : updateTrack(prev, id, { colour })));
  const move = (id: string, by: number) => update((prev) => { if (busOf(prev, id)) return moveBus(prev, id, by); const at = channelOrder(prev).indexOf(id); return at < 0 || at + by < 0 ? prev : moveChannels(prev, new Set([id]), by > 0 ? at + by + 1 : at + by); });
  const toggle = (id: string, what: 'mute' | 'solo') => update((prev) => toggleChannel(prev, id, what));
  /** Hear a level while its fader is still moving, without rebuilding the song. */
  const previewVolume = (id: string, v: number) => preview(setChannelVolume(api.current(), id, v));
  const setVolume = (id: string, v: number, key?: string) => update((prev) => setChannelVolume(prev, id, v), { key });
  const previewPan = (id: string, pan: number) => preview(setChannelPan(api.current(), id, pan));
  const setPan = (id: string, pan: number, key?: string) => update((prev) => setChannelPan(prev, id, pan), { key });

  // ---------- buses ----------

  /** A new bus. `from` sends the output of a channel through it. */
  const createBus = (from?: string) => {
    const bus = newBus(api.current());
    update((prev) => { const next = addBus(prev, bus); return from ? setOutput(next, from, bus.id) : next; });
    setUi({ trackId: bus.id });
    return bus.id;
  };
  const deleteBus = (id: string) => {
    const before = api.current(), gone = busOf(before, id);
    if (!gone) return;
    update((prev) => removeBus(prev, id));
    setUi({ trackId: null });
    toast(`Removed ${gone.name}. What went through it goes to the master.`, { label: 'Undo', run: () => {
      if (api.current().id !== before.id) { toast(`${gone.name} was in "${before.name}", which is not open now.`); return; }
      update((prev) => restoreBus(prev, before, id));
      setUi({ trackId: id });
    } });
  };
  /** Route the picked channels through one new bus. */
  const group = () => {
    const ids = [...getView().picked].filter((id) => id !== 'master'), bus = newBus(api.current(), 'Group');
    update((prev) => groupChannels(prev, ids, bus));
    setView({ picked: new Set() });
    if (busOf(api.current(), bus.id)) setUi({ trackId: bus.id });
  };

  // ---------- whole channels ----------

  const copy = (id: string) => { copyChannel(copyStrip(api.current(), id)); toast(`Copied the settings of ${channelName(api.current(), id)}`); };
  const paste = (id: string) => { if (copied) update((prev) => pasteStrip(prev, id, copied)); };
  /** Turn a channel into a recording on a track of its own and mute the original. */
  const bounce = async (id: string) => {
    const was = api.current(), name = channelName(was, id);
    try {
      const { bounceChannel, stillTrue } = await import('../mixer/bounce');
      const done = await runBounce(name, (signal, onProgress) => bounceChannel(was, id, { signal, onProgress }));
      if (!done) return;
      const now = api.current();
      if (now.id !== was.id) { toast(`${name} was bounced, but "${was.name}" is not open any more, so nothing was added.`); return; }
      const trackId = uid() + uid(), next = update((prev) => placeBounce(prev, id, done, trackId));
      if (!next.tracks.some((t) => t.id === trackId)) { toast(`${name} could not be placed: the channel is gone, or the song has ${LIMITS.tracks} tracks already.`); return; }
      setUi({ trackId });
      toast(!stillTrue(was, now, id) ? `Bounced ${name} as it was when the bounce began. You have changed it since.` : done.rings ? `Bounced ${name}. It rings on past the end of the song, where the recording is cut.` : `Bounced ${name} to a new track and muted the original`);
    } catch (e) { toast(`${name} could not be bounced. ${e instanceof Error ? e.message : ''}`.trim(), undefined, true); }
  };
  const freezeChannel = async (id: string) => {
    const was = api.current(), name = channelName(was, id);
    try {
      const { renderFreeze } = await import('../mixer/freeze');
      const made = await runBounce(name, (signal, onProgress) => renderFreeze(was, id, { signal, onProgress }));
      if (!made) return;
      const now = api.current();
      if (now.id !== was.id) { toast(`"${was.name}" is not open any more, so ${name} was not frozen.`); return; }
      if (!holds(was, now, id)) { toast(`${name} was changed in the meantime, so it was not frozen. Freeze it again when it is ready.`); return; }
      update((prev) => freeze(prev, id, made));
      toast(`Froze ${name}. It plays from a recording until you change it. Level, pan and sends stay live, and exports use the original.`);
    } catch (e) { toast(`${name} could not be frozen. ${e instanceof Error ? e.message : ''}`.trim(), undefined, true); }
  };
  const channelItems = (id: string): MenuItem[] => {
    const picked = getView().picked.has(id), colour = busOf(p, id)?.colour ?? p.tracks.find((t) => t.id === id)?.colour ?? p.looks[id]?.colour ?? null;
    return [
      ...(id === 'master' ? [] : [{ id: 'colour', label: 'Colour', rule: true, items: COLOURS.map((label, i): MenuItem => ({ id: `c${i}`, label, checked: colour === i, icon: <i className="swatch" style={{ background: `var(--track-${i})` }} />, run: () => recolour(id, i) })) }]),
      { id: 'copy-strip', label: 'Copy channel settings', rule: id === 'master', run: () => copy(id) },
      { id: 'paste-strip', label: copied ? `Paste settings of ${copied.from}` : 'Paste channel settings', disabled: !copied, why: 'nothing is copied yet', run: () => paste(id) },
      ...(id === 'master' ? [] : [{ id: 'pick', label: picked ? 'Take out of the group selection' : 'Pick for a group', run: () => { pick(id); showEditor('mixer'); } }]),
      ...(id === 'master' || busOf(p, id) ? [] : [{ id: 'bounce', label: 'Bounce to a new audio track', disabled: full || !!bouncing, why: bouncing ? 'another bounce is running' : fullHint, run: () => void bounce(id) }]),
      ...(id === 'master' || busOf(p, id) ? [] : [isFrozen(p, id)
        ? { id: 'freeze', label: 'Unfreeze', run: () => update((prev) => unfreeze(prev, [id])) }
        : { id: 'freeze', label: 'Freeze to save work', disabled: !!bouncing, why: 'something else is being rendered', run: () => void freezeChannel(id) }]),
    ];
  };

  /** Choices for what plays a channel: an instrument, a bass line or a beat. */
  const soundItems = (id: string): MenuItem[] => {
    const pb = p.playback;
    if (id === 'chords') return (Object.keys(INSTRUMENTS) as ChordInstrument[]).map((i) => ({ id: i, label: INSTRUMENTS[i].label, checked: pb.instrument === i, run: () => update((prev) => updatePlayback(prev, { instrument: i })) }));
    if (id === 'bass') return BASS_STYLES.map((b) => ({ id: b.value, label: b.label, checked: pb.bass === b.value, run: () => update((prev) => updatePlayback(prev, { bass: b.value })) }));
    if (id === 'drums') return [
      { id: 'off', label: 'Off', checked: !pb.drumsOn, run: () => update((prev) => updatePlayback(prev, { drumsOn: false })) },
      ...(!pb.drumsOn || pb.drumPreset === 'custom' ? [{ id: 'on', label: pb.drumPreset === 'custom' ? 'Custom beat' : 'On', checked: pb.drumsOn, run: () => update((prev) => updatePlayback(prev, { drumsOn: true })) }] : []),
      ...Object.entries(DRUM_PRESETS).map(([k, d], i): MenuItem => ({
        id: k, label: d.label, rule: i === 0, checked: pb.drumsOn && pb.drumPreset === k,
        run: () => update((prev) => updatePlayback(prev, { drumsOn: true, drumPreset: k, drums: fitDrums(d.pattern, stepsPerBar(prev.timeSig)) })),
      })),
    ];
    const t = p.tracks.find((x) => x.id === id);
    if (!t || t.kind === 'audio') return [];
    const browse: MenuItem = { id: 'browse', label: t.kind === 'drum' ? 'Browse kits…' : 'Browse instruments…', run: () => { setUi({ trackId: id, browser: 'instruments' }); } };
    if (t.kind === 'drum') return [browse];
    // A plain instrument takes the place of a loaded sound, which would otherwise go on playing.
    return [browse, ...TRACK_INSTRUMENT_IDS.map((i, k) => ({ id: i, label: instrumentLabel(i), rule: k === 0, checked: !t.patch && t.instrument === i, run: () => update((prev) => updateTrack(prev, id, { instrument: i, patch: null })) }))];
  };
  const addItems = (): MenuItem[] => [
    { id: 'audio', label: 'Audio track', disabled: full, hint: fullHint, run: addAudio },
    { id: 'audio-import', label: 'Audio from files…', disabled: full, hint: fullHint, run: () => runCommand('clip.import') },
    ...BAND_CHANNELS.filter((c) => !hasBand(p, c)).map((c, i): MenuItem => ({ id: `band-${c}`, label: `${bandName(p, c)}, played for you`, rule: i === 0, run: () => { update((prev) => addBand(prev, c)); setUi({ trackId: c }); } })),
    ...instrumentItems().map((m, i) => (i ? m : { ...m, rule: true })),
  ];
  const instrumentItems = (): MenuItem[] => TRACK_INSTRUMENT_IDS.map((i) => ({ id: i, label: instrumentLabel(i), disabled: full, hint: fullHint, run: () => add(i) }));

  /** The channel's own menu. `compact` also lists what small screens have no room to show. */
  const menuItems = (id: string, startRename: () => void, compact = false): MenuItem[] => {
    const sounds: MenuItem[] = compact ? soundItems(id).map((m, i) => ({ ...m, rule: i === 0 || m.rule })) : [];
    if (id === 'master') return channelItems(id);
    if (busOf(p, id)) {
      const at = p.buses.findIndex((b) => b.id === id), users = Object.values(p.strips).filter((s) => s.output === id || s.sends.some((x) => x.bus === id)).length;
      return [
        { id: 'rename', label: 'Rename', run: startRename },
        { id: 'up', label: 'Move left', disabled: at <= 0, hint: at <= 0 ? 'Already first' : undefined, run: () => move(id, -1) },
        { id: 'down', label: 'Move right', disabled: at === p.buses.length - 1, hint: at === p.buses.length - 1 ? 'Already last' : undefined, run: () => move(id, 1) },
        ...channelItems(id),
        { id: 'delete', label: 'Remove bus', hint: users ? `Used by ${users}` : undefined, danger: true, rule: true, run: () => deleteBus(id) },
      ];
    }
    const at = channelOrder(p).indexOf(id), count = channelOrder(p).length;
    if (isBand(id)) {
      const comp: MenuItem[] = id === 'chords' ? COMP_STYLES.map((c, i) => ({ id: `comp-${c.value}`, label: `${c.label} rhythm`, rule: i === 0, checked: p.playback.comp === c.value, run: () => update((prev) => updatePlayback(prev, { comp: c.value })) })) : [];
      return [
        { id: 'edit', label: id === 'drums' ? 'Edit the beat' : 'Edit the chords', run: () => showEditor(id === 'drums' ? 'drums' : 'chords') },
        { id: 'mixer', label: 'Show in the mixer', run: () => { setUi({ trackId: id }); showEditor('mixer'); } },
        { id: 'rename', label: 'Rename', rule: true, run: startRename },
        { id: 'up', label: 'Move up', disabled: at <= 0, hint: at <= 0 ? 'Already first' : undefined, run: () => move(id, -1) },
        { id: 'down', label: 'Move down', disabled: at === count - 1, hint: at === count - 1 ? 'Already last' : undefined, run: () => move(id, 1) },
        ...sounds, ...comp, ...channelItems(id),
        { id: 'delete', label: 'Delete track', danger: true, rule: true, run: () => remove(id) },
      ];
    }
    const audio = p.tracks.find((t) => t.id === id)?.kind === 'audio';
    return [
      audio ? { id: 'audio', label: 'Open in the audio editor', run: () => { setUi({ trackId: id }); showEditor('audio'); } } : { id: 'piano', label: 'Open in the piano roll', run: () => { setUi({ trackId: id }); showEditor('piano'); } },
      { id: 'mixer', label: 'Show in the mixer', run: () => { setUi({ trackId: id }); showEditor('mixer'); } },
      { id: 'rename', label: 'Rename', rule: true, run: startRename },
      { id: 'duplicate', label: audio ? 'Duplicate with recordings' : 'Duplicate with notes', disabled: full, hint: fullHint, run: () => duplicate(id) },
      { id: 'up', label: 'Move up', disabled: at <= 0, hint: at <= 0 ? 'Already first' : undefined, run: () => move(id, -1) },
      { id: 'down', label: 'Move down', disabled: at === count - 1, hint: at === count - 1 ? 'Already last' : undefined, run: () => move(id, 1) },
      ...sounds, ...channelItems(id),
      { id: 'delete', label: 'Delete track', danger: true, rule: true, run: () => remove(id) },
    ];
  };

  return { createBus, deleteBus, busesFull, group, channelItems, recolour, copy, paste, bounce, add, addAudio, full, duplicate, remove, rename, move, toggle, previewVolume, setVolume, previewPan, setPan, soundItems, addItems, menuItems };
}
