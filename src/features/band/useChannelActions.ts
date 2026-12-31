import { engine } from '../../audio/engine';
import { mixLevels } from '../../audio/mix';
import { BASS_STYLES, COMP_STYLES, DRUM_PRESETS, fitDrums, instrumentLabel, INSTRUMENTS, TRACK_INSTRUMENT_IDS, type ChordInstrument, type InstrumentId } from '../../audio/presets';
import type { MenuItem } from '../../components/Menu';
import { setUi, showEditor, useStudio, useUi } from '../../app/studio';
import { runCommand } from '../../app/commands';
import { newAudioTrack } from '../../state/clips';
import { uid } from '../../music/theory';
import { stepsPerBar } from '../../music/timing';
import {
  addTrack, duplicateTrack, isBand, LIMITS, moveTrack, newTrack, removeTrack, restoreTrack, setChannelVolume, toggleChannel, updatePlayback, updateTrack,
} from '../../state/project';

/** The selected row: a written track, or a band channel when one was picked. */
export function useSelectedChannel(): string | null {
  const { track } = useStudio();
  const id = useUi((s) => s.trackId);
  return isBand(id) ? id : track?.id ?? null;
}

/** Everything that can be done to a channel, shared by the track headers, the mixer and the menus. */
export function useChannelActions() {
  const { api, project: p, toast } = useStudio();
  const { update } = api;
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
    update((prev) => duplicateTrack(prev, id, copy));
    setUi({ trackId: copy });
  };
  const remove = (id: string) => {
    const before = api.current();
    const at = before.tracks.findIndex((t) => t.id === id);
    if (at < 0) return;
    const next = before.tracks[at + 1] ?? before.tracks[at - 1];
    update((prev) => removeTrack(prev, id));
    setUi({ trackId: next?.id ?? null });
    toast(`Deleted ${before.tracks[at].name}`, { label: 'Undo', run: () => {
      if (api.current().id !== before.id) { toast(`${before.tracks[at].name} was in "${before.name}", which is not open now.`); return; }
      update((prev) => restoreTrack(prev, before, id));
      setUi({ trackId: id });
    } });
  };
  const rename = (id: string, name: string) => update((prev) => updateTrack(prev, id, { name: name.slice(0, LIMITS.trackName) }));
  const move = (id: string, by: number) => update((prev) => { const i = prev.tracks.findIndex((t) => t.id === id); return moveTrack(prev, i, i + by); });
  const toggle = (id: string, what: 'mute' | 'solo') => update((prev) => toggleChannel(prev, id, what));
  /** Hear a level while its fader is still moving, without rebuilding the song. */
  const previewVolume = (id: string, v: number) => engine.setMix(mixLevels(setChannelVolume(api.current(), id, v)));
  const setVolume = (id: string, v: number, key?: string) => update((prev) => setChannelVolume(prev, id, v), { key });
  const previewPan = (id: string, pan: number) => engine.setMix(mixLevels(updateTrack(api.current(), id, { pan })));
  const setPan = (id: string, pan: number, key?: string) => update((prev) => updateTrack(prev, id, { pan }), { key });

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
    if (t?.kind === 'audio') return [];
    return TRACK_INSTRUMENT_IDS.map((i) => ({ id: i, label: instrumentLabel(i), checked: t?.instrument === i, run: () => update((prev) => updateTrack(prev, id, { instrument: i })) }));
  };
  const addItems = (): MenuItem[] => [
    { id: 'audio', label: 'Audio track', disabled: full, hint: fullHint, run: addAudio },
    { id: 'audio-import', label: 'Audio from files…', disabled: full, hint: fullHint, run: () => runCommand('clip.import') },
    ...instrumentItems().map((m, i) => (i ? m : { ...m, rule: true })),
  ];
  const instrumentItems = (): MenuItem[] => TRACK_INSTRUMENT_IDS.map((i) => ({ id: i, label: instrumentLabel(i), disabled: full, hint: fullHint, run: () => add(i) }));

  /** The channel's own menu. `compact` also lists what small screens have no room to show. */
  const menuItems = (id: string, startRename: () => void, compact = false): MenuItem[] => {
    const sounds: MenuItem[] = compact ? soundItems(id).map((m, i) => ({ ...m, rule: i === 0 || m.rule })) : [];
    if (isBand(id)) {
      const comp: MenuItem[] = id === 'chords' ? COMP_STYLES.map((c, i) => ({ id: `comp-${c.value}`, label: `${c.label} rhythm`, rule: i === 0, checked: p.playback.comp === c.value, run: () => update((prev) => updatePlayback(prev, { comp: c.value })) })) : [];
      return [
        { id: 'edit', label: id === 'drums' ? 'Edit the beat' : 'Edit the chords', run: () => showEditor(id === 'drums' ? 'drums' : 'chords') },
        { id: 'mixer', label: 'Show in the mixer', run: () => { setUi({ trackId: id }); showEditor('mixer'); } },
        ...sounds, ...comp,
      ];
    }
    const at = p.tracks.findIndex((t) => t.id === id), audio = p.tracks[at]?.kind === 'audio';
    return [
      audio ? { id: 'audio', label: 'Open in the audio editor', run: () => { setUi({ trackId: id }); showEditor('audio'); } } : { id: 'piano', label: 'Open in the piano roll', run: () => { setUi({ trackId: id }); showEditor('piano'); } },
      { id: 'mixer', label: 'Show in the mixer', run: () => { setUi({ trackId: id }); showEditor('mixer'); } },
      { id: 'rename', label: 'Rename', rule: true, run: startRename },
      { id: 'duplicate', label: audio ? 'Duplicate with recordings' : 'Duplicate with notes', disabled: full, hint: fullHint, run: () => duplicate(id) },
      { id: 'up', label: 'Move up', disabled: at <= 0, hint: at <= 0 ? 'Already first' : undefined, run: () => move(id, -1) },
      { id: 'down', label: 'Move down', disabled: at === p.tracks.length - 1, hint: at === p.tracks.length - 1 ? 'Already last' : undefined, run: () => move(id, 1) },
      ...sounds,
      { id: 'delete', label: 'Delete track', danger: true, rule: true, run: () => remove(id) },
    ];
  };

  return { add, addAudio, full, duplicate, remove, rename, move, toggle, previewVolume, setVolume, previewPan, setPan, soundItems, addItems, menuItems };
}
