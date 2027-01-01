import { BASS_STYLES, COMP_STYLES, DRUM_PRESETS, fitDrums, instrumentLabel, INSTRUMENTS, TRACK_INSTRUMENT_IDS, type ChordInstrument, type InstrumentId } from '../../audio/presets';
import type { MenuItem } from '../../components/Menu';
import { getUi, setUi, showEditor, useShows, useStudio, useUi, visibleEditor } from '../../app/studio';
import { runCommand } from '../../app/commands';
import { arm, disarm } from '../../app/recording';
import { chooseInstrument } from '../../state/playing';
import { newAudioTrack } from '../../state/clips';
import { uid } from '../../music/theory';
import { stepsPerBar } from '../../music/timing';
import {
  addBand, addTrack, BAND_CHANNELS, bandName, hasBand, isBand, LIMITS, newTrack, setLook, startBand, updatePlayback, updateTrack, type Project,
} from '../../state/project';
import { DAW_LIMITS, type BandChannel } from '../../state/daw';
import { writeOut } from '../../state/writeOut';
import { finishItems } from '../mixer/finish';
import { freeze, holds, isFrozen, unfreeze } from '../../state/freeze';
import { addBus, addInserts, busOf, channelName, copyStrip, groupChannels, laneOf, moveBus, newBus, pasteStrip, placeBounce, removeInsert, setChannelPan, setOutput, stripOf, updateBus } from '../../state/mixer';
import {
  canStep, dissolve, duplicateMany, giveBus, hiddenIn, isOn, linkStack, makeStack, membersOf, newStack, ownBusOf, placeChannels, removeMany, restoreMany, setHidden, setFader, setMany, shownOrder, stackBus, stackOf, stacksFull, stepChannels, takeBus, updateStack,
} from '../../state/stacks';
import { CHAINS } from '../mixer/chains';
import { copyChannel, useCopied } from '../mixer/clipboard';
import { runBounce, useBounceJob } from '../mixer/bounceJob';
import { fromRecipes, openInsert, preview } from '../mixer/inserts';
import { heldBy, lineNow, moveControl, showLine } from '../mixer/useAutomation';
import { setView } from '../mixer/view';
import { ICONS, TrackIcon, type IconId } from './icons';
import { openPattern } from './openPattern';
import { choosable, clearChosen, together } from './selection';

const COLOURS = ['Pine', 'Blue', 'Ochre', 'Violet', 'Rose', 'Moss', 'Lagoon', 'Clay'];

/** One way to begin: what the user wants to do, and what comes of it. */
export interface Start { id: string; label: string; about: string; icon: IconId; disabled?: boolean; /** Why it is disabled, when that is not the number of tracks. */ why?: string; items?: MenuItem[]; run?: () => void }

/** The selected channel: a band channel, a bus or the master when one was picked, otherwise a written track. */
export function useSelectedChannel(): string | null {
  const { track, project } = useStudio();
  const id = useUi((s) => s.trackId);
  return hasBand(project, id) || id === 'master' || (id && busOf(project, id)) ? id : track?.id ?? null;
}

/** Everything that can be done to a channel, shared by the track headers, the mixer and the menus. */
const STUDIO_ITEMS = new Set(['mixer', 'folder', 'write', 'hide', 'copy-strip', 'paste-strip', 'pick']);
export function useChannelActions() {
  const { api, project: p, toast, openDialog } = useStudio();
  const { update } = api;
  const copied = useCopied(), bouncing = useBounceJob();
  const busesFull = p.buses.length >= DAW_LIMITS.buses;
  const full = p.tracks.length >= LIMITS.tracks, simple = !useShows('studio');
  const fullHint = full ? `Limit of ${LIMITS.tracks}` : undefined;

  const freeName = (base: string) => {
    const taken = new Set(api.current().tracks.map((t) => t.name));
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base} ${n}`;
    return name;
  };
  const add = (instrument: InstrumentId) => {
    const t = newTrack(instrument, freeName(instrumentLabel(instrument)));
    update((prev) => addTrack(prev, t));
    setUi({ trackId: t.id });
    // The chords and the beat have nothing to play it with.
    if (simple && ['chords', 'drums'].includes(visibleEditor(getUi()))) showEditor('play');
  };
  const addAudio = () => {
    const t = newAudioTrack(freeName('Audio'));
    update((prev) => addTrack(prev, t));
    setUi({ trackId: t.id });
  };
  /** A track to record on, with effects that suit what is recorded, and the input open to be chosen. */
  const addInput = (name: string, chainId: string) => {
    const t = newAudioTrack(freeName(name)), chain = CHAINS.find((c) => c.id === chainId), inserts = fromRecipes(chain?.inserts ?? []);
    update((prev) => addInserts(addTrack(prev, t), t.id, inserts));
    setUi({ trackId: t.id });
    if (chain) toast(`${t.name} begins with the effects "${chain.name}". What is recorded stays as it came in.`, { label: 'Without effects', run: () => update((prev) => inserts.reduce((q, i) => removeInsert(q, i.id), prev)) });
    // The dialog that opens says it when the input is refused.
    void arm(t.id, { quiet: true });
    openDialog('recording');
  };
  /** A drum track with a kit that needs no download. Another one is a choice away on the track. */
  const addKit = async () => {
    const [{ FACTORY }, { loadEntry }] = await Promise.all([import('../instruments/library'), import('../instruments/load')]);
    const now = api.current(), kit = FACTORY.find((e) => e.drums), done = kit && loadEntry(now, { ...kit, name: freeName('Drum kit') }, null);
    if (!done) return;
    update(() => done.project);
    setUi({ trackId: done.track.id });
    showEditor('drums');
  };
  /** Copy the chosen tracks. Chords, bass and drums of the band are there once. */
  const duplicate = (...ids: string[]) => {
    const copies = new Map(ids.filter((id) => api.current().tracks.some((t) => t.id === id)).map((id) => [id, uid()])), wanted = copies.size;
    const now = update((prev) => duplicateMany(prev, copies)), made = [...copies.values()].filter((id) => now.tracks.some((t) => t.id === id));
    if (made.length < wanted) toast(wanted === 1 ? 'The song has no room for a copy of this track.' : `The song had room for ${made.length} of ${wanted} copies.`);
    if (!made.length) return;
    if (wanted > 1) setView({ picked: new Set(made) });
    setUi({ trackId: made[0] });
  };
  /** What the band plays, as notes to edit. It no longer follows the chords or the beat. */
  const intoTrack = (part: BandChannel) => {
    const done = writeOut(p, part);
    if (!done) return;
    update(() => done.project);
    setUi({ trackId: done.id });
    if (done.pattern) openPattern(done.id, done.pattern);
    showEditor(done.pattern ? 'drums' : 'piano');
    toast(`${bandName(p, part)} is now a track with ${done.pattern ? 'patterns' : 'notes'} of its own. It no longer follows the ${part === 'drums' ? 'beat' : 'chords'}.`);
  };

  /** Delete channels of the band, tracks and buses alike, as one step that can be undone. */
  const remove = (...ids: string[]) => {
    const before = api.current(), order = choosable(before), gone = order.filter((id) => ids.includes(id));
    if (!gone.length) return;
    const what = gone.length === 1 ? channelName(before, gone[0]) : `${gone.length} ${gone.some((id) => busOf(before, id)) ? 'channels' : 'tracks'}`, last = order.indexOf(gone[gone.length - 1]);
    const tracks = shownOrder(before), next = [...order.slice(last + 1), ...order.slice(0, last).reverse()].find((id) => !gone.includes(id) && tracks.includes(id));
    update((prev) => removeMany(prev, gone));
    clearChosen();
    setUi({ trackId: next ?? null });
    toast(`Deleted ${what}`, { label: 'Undo', run: () => {
      if (api.current().id !== before.id) { toast(`${what} belonged to "${before.name}", which is not open now.`); return; }
      update((prev) => restoreMany(prev, before, gone));
      setUi({ trackId: gone[0] });
    } });
  };
  const rename = (id: string, name: string) => update((prev) => {
    const folder = prev.stacks.find((s) => s.id === id || s.bus === id);
    return folder ? updateStack(prev, folder.id, { name }) : isBand(id) ? setLook(prev, id, { name: name.trim().slice(0, LIMITS.trackName) }) : busOf(prev, id) ? updateBus(prev, id, { name }) : updateTrack(prev, id, { name: name.slice(0, LIMITS.trackName) });
  });
  const paint = (prev: Project, id: string, colour: number): Project => {
    const folder = prev.stacks.find((s) => s.bus === id);
    return folder ? updateStack(prev, folder.id, { colour }) : isBand(id) ? setLook(prev, id, { colour }) : busOf(prev, id) ? updateBus(prev, id, { colour }) : updateTrack(prev, id, { colour });
  };
  const recolour = (ids: readonly string[], colour: number) => update((prev) => ids.reduce((q, id) => paint(q, id, colour), prev));
  const move = (ids: readonly string[], by: 1 | -1, whole = false) => update((prev) => (ids.length === 1 && busOf(prev, ids[0]) ? moveBus(prev, ids[0], by) : stepChannels(prev, ids, by, whole)));
  /** Flip one channel, and bring all that are chosen with it to the same. */
  const toggle = (id: string, what: 'mute' | 'solo') => {
    const p = api.current();
    if (what === 'solo') { update((prev) => setMany(prev, together(prev, id), what, !isOn(prev, id, what))); return; }
    const held = heldBy(p, id, 'mute');
    if (held) { toast(held); return; }
    // Channels with a line that mutes them, or that is being recorded, have the change written there. The others keep it themselves.
    const line = lineNow(p, id, 'mute'), to = !(line === null ? isOn(p, id, 'mute') : line >= 0.5);
    const rest = together(p, id).filter((c) => !heldBy(p, c, 'mute') && !moveControl(api, c, 'mute', to ? 1 : 0, true, toast));
    if (rest.length) update((prev) => setMany(prev, rest, 'mute', to));
  };
  const setAll = (ids: readonly string[], what: 'mute' | 'solo', on: boolean) => update((prev) => setMany(prev, ids, what, on));
  /** Hide channels from the timeline and the mixer. They go on playing. */
  const hide = (ids: readonly string[]) => {
    const before = api.current(), order = shownOrder(before), gone = order.filter((id) => ids.includes(id));
    if (!gone.length) return;
    gone.forEach((id) => disarm(id));
    const now = update((prev) => setHidden(prev, gone, true)), what = gone.length === 1 ? channelName(now, gone[0]) : `${gone.length} tracks`;
    const next = [...order.slice(order.indexOf(gone[0])), ...order.slice(0, order.indexOf(gone[0])).reverse()].find((id) => !now.looks[id]?.hidden);
    clearChosen();
    if (next) setUi({ trackId: next });
    const alone = gone.filter((id) => isOn(now, id, 'solo'));
    toast(alone.length ? `${alone.map((id) => channelName(now, id)).join(', ')} ${alone.length > 1 ? 'stay' : 'stays'} in view until solo is off.` : `Hid ${what}. ${gone.length === 1 ? 'It still plays' : 'They still play'}.`, { label: 'Show', run: () => show(gone) });
  };
  const show = (ids: readonly string[]) => update((prev) => setHidden(prev, ids, false));
  /** Hear a level while its fader is still moving, without rebuilding the song. */
  const previewVolume = (id: string, v: number) => preview(setFader(api.current(), together(api.current(), id), id, v));
  const setVolume = (id: string, v: number, key?: string) => update((prev) => setFader(prev, together(prev, id), id, v), { key });
  const link = (id: string, on: boolean) => update((prev) => linkStack(prev, id, on));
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
  /** Route channels through one new bus. */
  const group = (ids: readonly string[]) => {
    const bus = newBus(api.current(), 'Group');
    update((prev) => groupChannels(prev, ids, bus));
    clearChosen();
    if (busOf(api.current(), bus.id)) setUi({ trackId: bus.id });
  };

  // ---------- folders ----------

  const fold = (id: string, closed: boolean) => update((prev) => updateStack(prev, id, { closed }), { record: false });
  /** Put tracks in a new folder. Returns its id, so that its name can be typed at once. */
  const folder = (ids: readonly string[], withBus: boolean) => {
    const s = newStack(api.current()), bus = { ...newBus(api.current(), s.name), colour: s.colour };
    update((prev) => makeStack(prev, ids, withBus ? { ...s, name: bus.name } : s, withBus ? bus : undefined));
    clearChosen();
    return s.id;
  };
  const place = (ids: readonly string[], stack: string | null | undefined, before: string | null) => update((prev) => placeChannels(prev, ids, stack, before));
  const folderItem = (ids: readonly string[]): MenuItem => {
    const inside = ids.map((id) => stackOf(p, id)?.id), full = stacksFull(p), why = `a song holds up to ${DAW_LIMITS.stacks} folders`;
    return {
      id: 'folder', label: 'Folder', items: [
        { id: 'new', label: 'New folder', disabled: full, why, run: () => { folder(ids, false); } },
        { id: 'new-bus', label: 'New folder with one level and effects', disabled: full || busesFull, why: full ? why : `a song holds up to ${DAW_LIMITS.buses} buses`, run: () => { folder(ids, true); } },
        ...p.stacks.map((s, i): MenuItem => ({ id: s.id, label: s.name, rule: i === 0, checked: inside.every((x) => x === s.id), run: () => place(ids, s.id, null) })),
        ...(inside.some(Boolean) ? [{ id: 'out', label: 'Take out of the folder', rule: true, run: () => update((prev) => { const last = membersOf(prev, stackOf(prev, ids[0])?.id ?? '').at(-1), order = shownOrder(prev); return placeChannels(prev, ids, null, (last && order[order.indexOf(last) + 1]) ?? null); }) }] : []),
      ],
    };
  };
  const colourItem = (now: number | null, run: (colour: number) => void): MenuItem => ({ id: 'colour', label: 'Colour', rule: true, items: COLOURS.map((label, i): MenuItem => ({ id: `c${i}`, label, checked: now === i, icon: <i className="swatch" style={{ background: `var(--track-${i})` }} />, run: () => run(i) })) });
  const stepItems = (ids: readonly string[], whole = false): MenuItem[] => ([[-1, 'up', 'Move up', 'Already first'], [1, 'down', 'Move down', 'Already last']] as const).map(([by, id, label, hint]) => {
    const stuck = !canStep(p, ids, by, whole), mixed = !whole && ids.some((x) => stackOf(p, x)?.id !== stackOf(p, ids[0])?.id);
    return { id, label, disabled: stuck, hint: stuck && !mixed ? hint : undefined, why: mixed ? 'some are in a folder and some are not' : undefined, run: () => move(ids, by, whole) };
  });
  const stackItems = (id: string, startRename: () => void): MenuItem[] => {
    const s = p.stacks.find((x) => x.id === id);
    if (!s) return [];
    const ids = membersOf(p, id), bus = stackBus(p, s);
    return [
      { id: 'fold', label: s.closed ? 'Unfold' : 'Fold', run: () => fold(id, !s.closed) },
      { id: 'choose', label: ids.length === 1 ? 'Select its track' : `Select its ${ids.length} tracks`, run: () => { setView({ picked: new Set(ids) }); setUi({ trackId: ids[0] }); } },
      { id: 'solo', label: 'Solo', checked: (bus ? [bus.id] : ids).every((x) => isOn(p, x, 'solo')), run: () => update((prev) => { const own = bus ? [bus.id] : ids; return setMany(prev, own, 'solo', !own.every((x) => isOn(prev, x, 'solo'))); }) },
      { id: 'link', label: 'Move its faders together', checked: !!s.linked, run: () => link(id, !s.linked) },
      { id: 'rename', label: 'Rename', run: startRename },
      ...stepItems(ids, true),
      colourItem(s.colour, (colour) => update((prev) => updateStack(prev, id, { colour }))),
      bus ? { id: 'mixer', label: 'Show its bus in the mixer', run: () => { setUi({ trackId: bus.id }); showEditor('mixer'); } }
        : { id: 'bus', label: 'Give it one level and effects', disabled: busesFull, why: `a song holds up to ${DAW_LIMITS.buses} buses`, run: () => update((prev) => giveBus(prev, id, newBus(prev))) },
      ...(bus ? [{ id: 'nobus', label: 'Remove its level and effects', run: () => update((prev) => takeBus(prev, id)) }] : []),
      { id: 'hide', label: 'Hide', run: () => hide(ids) },
      { id: 'apart', label: 'Take the folder apart', rule: true, run: () => update((prev) => dissolve(prev, id)) },
      { id: 'delete', label: ids.length === 1 ? 'Delete with its track' : `Delete with its ${ids.length} tracks`, danger: true, run: () => remove(...ids, ...ownBusOf(p, id)) },
    ];
  };
  /** What can be done to several channels together. Everything is one step to undo. */
  const manyItems = (ids: readonly string[]): MenuItem[] => {
    const tracks = ids.filter((id) => !busOf(p, id)), copies = ids.filter((id) => p.tracks.some((t) => t.id === id)), muted = ids.every((id) => isOn(p, id, 'mute')), alone = ids.every((id) => isOn(p, id, 'solo'));
    return [
      { id: 'mute', label: muted ? 'Unmute' : 'Mute', run: () => update((prev) => setMany(prev, ids, 'mute', !muted)) },
      { id: 'solo', label: alone ? 'Solo off' : 'Solo', run: () => update((prev) => setMany(prev, ids, 'solo', !alone)) },
      colourItem(null, (colour) => recolour(ids, colour)),
      ...(tracks.length === ids.length ? [folderItem(ids)] : []),
      { id: 'group', label: 'Send through a new bus', disabled: busesFull, why: `a song holds up to ${DAW_LIMITS.buses} buses`, run: () => group(ids) },
      ...(tracks.length === ids.length ? stepItems(ids).map((m, i) => (i ? m : { ...m, rule: true })) : []),
      ...(copies.length ? [{ id: 'duplicate', label: copies.length === 1 ? 'Duplicate 1 track' : `Duplicate ${copies.length} tracks`, disabled: full, hint: fullHint, run: () => duplicate(...copies) }] : []),
      ...(tracks.length ? [{ id: 'hide', label: 'Hide', run: () => hide(tracks) }] : []),
      { id: 'delete', label: `Delete ${ids.length} ${tracks.length === ids.length ? 'tracks' : 'channels'}`, danger: true, rule: true, run: () => remove(...ids) },
    ];
  };
  /** Hidden channels by name, to show again. */
  const hiddenItems = (): MenuItem[] => {
    const ids = hiddenIn(p);
    return [{ id: 'all', label: 'Show all', run: () => show(ids) }, ...ids.map((id, i): MenuItem => ({ id, label: channelName(p, id), rule: i === 0, hint: isOn(p, id, 'mute') ? 'Muted' : undefined, run: () => { show([id]); setUi({ trackId: id }); } }))];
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
    const colour = busOf(p, id)?.colour ?? p.tracks.find((t) => t.id === id)?.colour ?? p.looks[id]?.colour ?? null;
    return [
      ...(id === 'master' ? [] : [colourItem(colour, (c) => recolour([id], c))]),
      { id: 'copy-strip', label: 'Copy channel settings', rule: id === 'master', run: () => copy(id) },
      { id: 'paste-strip', label: copied ? `Paste settings of ${copied.from}` : 'Paste channel settings', disabled: !copied, why: 'nothing is copied yet', run: () => paste(id) },
      ...(id === 'master' ? [] : [{ id: 'pick', label: 'Select several', run: () => { setView({ picked: new Set([id]) }); setUi({ trackId: id }); } }]),
      ...(id === 'master' || busOf(p, id) ? [] : [{ id: 'bounce', label: 'Bounce to a new audio track', disabled: full || !!bouncing, why: bouncing ? 'another bounce is running' : fullHint, run: () => void bounce(id) }]),
      ...(id === 'master' || busOf(p, id) ? [] : [isFrozen(p, id)
        ? { id: 'freeze', label: 'Unfreeze', run: () => update((prev) => unfreeze(prev, [id])) }
        : { id: 'freeze', label: 'Freeze to save work', disabled: !!bouncing, why: 'something else is being rendered', run: () => void freezeChannel(id) }]),
    ];
  };

  /** Choices for what plays a channel: an instrument, a bass line or a beat. */
  const soundItems = (id: string): MenuItem[] => {
    const pb = p.playback;
    if (id === 'master') return finishItems({ api, toast }, p);
    if (id === 'chords') return (Object.keys(INSTRUMENTS) as ChordInstrument[]).map((i) => ({ id: i, label: INSTRUMENTS[i].label, checked: pb.instrument === i, run: () => update((prev) => chooseInstrument(prev, 'chords', i)) }));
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
    return [browse, ...TRACK_INSTRUMENT_IDS.map((i, k) => ({ id: i, label: instrumentLabel(i), rule: k === 0, checked: !t.patch && t.instrument === i, run: () => update((prev) => chooseInstrument(prev, id, i)) }))];
  };
  const missing = BAND_CHANNELS.filter((c) => !hasBand(p, c));
  /** Chords, bass and drums that play by themselves, with a progression to begin from when the song has none. */
  const addPlayers = () => { update(startBand); setUi({ trackId: 'chords' }); showEditor('chords'); };
  /** What a track can be added for. The menu and an empty song offer the same. */
  const advanced = useShows('advanced');
  /** With few controls, drums are the beat of the band. It needs no kit, and there is one of it. */
  const addBeat = () => { if (!hasBand(api.current(), 'drums')) update((prev) => addBand(prev, 'drums')); setUi({ trackId: 'drums' }); showEditor('drums'); };
  const starts = (): Start[] => [
    { id: 'voice', label: 'Voice or microphone', about: 'Record what you sing, say or play', icon: 'voice', disabled: full, run: () => addInput('Voice', 'voice-clean') },
    { id: 'guitar', label: 'Guitar', about: 'Plug in, with a clean amplifier', icon: 'guitar', disabled: full, run: () => addInput('Guitar', 'guitar-indie-clean') },
    { id: 'bass', label: 'Bass guitar', about: 'Plug in, with a clean bass amplifier', icon: 'bass', disabled: full, run: () => addInput('Bass guitar', 'bass-clean') },
    { id: 'instrument', label: 'Instrument', about: 'Play or write notes', icon: 'keys', disabled: full, items: [
      { id: 'browse', label: 'Browse all instruments…', run: () => setUi({ browser: 'instruments' }) },
      ...instrumentItems().map((m, i) => (i ? m : { ...m, rule: true })),
    ] },
    { id: 'drums', label: 'Drums', about: 'Build beats from steps and pads', icon: 'drums', disabled: simple ? hasBand(p, 'drums') : full, why: simple ? 'This song has drums' : undefined, run: () => { if (simple) addBeat(); else void addKit(); } },
    { id: 'audio-import', label: 'Audio from files…', about: 'Bring in recordings or loops', icon: 'wave', disabled: full, run: () => runCommand('clip.import') },
    ...(missing.length === BAND_CHANNELS.length ? [{ id: 'band', label: 'Chords, bass and drums, played for you', about: 'Begin with a chord progression', icon: 'chords' as const, run: addPlayers }] : []),
  ];
  const addItems = (): MenuItem[] => [
    ...starts().map(({ id, label, icon, disabled, why, items, run }): MenuItem => ({ id, label, icon: <TrackIcon id={icon} size={16} />, disabled, hint: disabled ? why ?? fullHint : undefined, items, run, rule: id === 'instrument' || id === 'audio-import' || id === 'band' })),
    // With few controls, Drums above is the same.
    ...missing.filter((c) => !simple || c !== 'drums').map((c, i): MenuItem => ({ id: `band-${c}`, label: `${bandName(p, c)}, played for you`, icon: <TrackIcon id={c} size={16} />, rule: i === 0 && missing.length < BAND_CHANNELS.length, run: () => { update((prev) => addBand(prev, c)); setUi({ trackId: c }); } })),
    { id: 'audio', label: 'Empty audio track', rule: true, disabled: full, hint: fullHint, run: addAudio },
  ];
  const instrumentItems = (): MenuItem[] => TRACK_INSTRUMENT_IDS.map((i) => ({ id: i, label: instrumentLabel(i), disabled: full, hint: fullHint, run: () => add(i) }));
  const iconItem = (id: string): MenuItem => {
    const own = p.looks[id]?.icon;
    return { id: 'icon', label: 'Icon', items: [
      { id: 'auto', label: 'By its sound', checked: !own, run: () => update((prev) => setLook(prev, id, { icon: undefined })) },
      ...ICONS.map((x, i): MenuItem => ({ id: x.id, label: x.name, rule: i === 0, checked: own === x.id, icon: <TrackIcon id={x.id} size={16} />, run: () => update((prev) => setLook(prev, id, { icon: x.id })) })),
    ] };
  };

  const withIcon = (id: string) => channelItems(id).flatMap((m) => (m.id === 'colour' ? [m, iconItem(id)] : [m]));

  /** The channel's own menu. `compact` also lists what small screens have no room to show. */
  const menuItems = (id: string, startRename: () => void, compact = false): MenuItem[] => {
    const inserts = stripOf(p, id).inserts, line = laneOf(p, id, 'volume')?.on;
    // Heard, but without a control at this level.
    const unseen: MenuItem[] = !simple ? [] : [
      ...(inserts.length ? [{ id: 'unseen-effects', label: `Show ${inserts.length} effect${inserts.length === 1 ? '' : 's'}`, run: () => openInsert(id, inserts[0].id) }] : []),
      ...(line ? [{ id: 'unseen-volume', label: 'Show the automated volume', run: () => showLine(p.id, id, 'volume') }] : []),
    ];
    const all = [...unseen, ...everyItem(id, startRename, compact)], frozen = isFrozen(p, id);
    return all.filter((m) => (m.id === 'bounce' || m.id === 'freeze' ? advanced || (m.id === 'freeze' && frozen) : !simple || !STUDIO_ITEMS.has(m.id)));
  };
  const everyItem = (id: string, startRename: () => void, compact: boolean): MenuItem[] => {
    const sounds: MenuItem[] = compact ? soundItems(id).map((m, i) => ({ ...m, rule: i === 0 || m.rule })) : [];
    if (id === 'master') return channelItems(id);
    if (p.stacks.some((x) => x.id === id)) return stackItems(id, startRename);
    const chosen = together(p, id);
    if (chosen.length > 1) return manyItems(chosen);
    if (busOf(p, id)) {
      const at = p.buses.findIndex((b) => b.id === id), users = Object.values(p.strips).filter((s) => s.output === id || s.sends.some((x) => x.bus === id)).length;
      return [
        { id: 'rename', label: 'Rename', run: startRename },
        { id: 'up', label: 'Move left', disabled: at <= 0, hint: at <= 0 ? 'Already first' : undefined, run: () => move([id], -1) },
        { id: 'down', label: 'Move right', disabled: at === p.buses.length - 1, hint: at === p.buses.length - 1 ? 'Already last' : undefined, run: () => move([id], 1) },
        ...channelItems(id),
        { id: 'delete', label: 'Remove bus', hint: users ? `Used by ${users}` : undefined, danger: true, rule: true, run: () => remove(id) },
      ];
    }
    if (isBand(id)) {
      const comp: MenuItem[] = id === 'chords' ? COMP_STYLES.map((c, i) => ({ id: `comp-${c.value}`, label: `${c.label} rhythm`, rule: i === 0, checked: p.playback.comp === c.value, run: () => update((prev) => updatePlayback(prev, { comp: c.value })) })) : [];
      return [
        { id: 'edit', label: id === 'drums' ? 'Edit the beat' : 'Edit the chords', run: () => showEditor(id === 'drums' ? 'drums' : 'chords') },
        { id: 'mixer', label: 'Show in the mixer', run: () => { setUi({ trackId: id }); showEditor('mixer'); } },
        { id: 'rename', label: 'Rename', rule: true, run: startRename },
        ...stepItems([id]),
        folderItem([id]),
        { id: 'write', label: 'Turn into a track', hint: full ? fullHint : id === 'drums' ? 'Patterns you can edit' : 'Notes you can edit', disabled: full, run: () => intoTrack(id) },
        { id: 'hide', label: 'Hide', run: () => hide([id]) },
        ...sounds, ...comp, ...withIcon(id),
        { id: 'delete', label: 'Delete track', danger: true, rule: true, run: () => remove(id) },
      ];
    }
    const audio = p.tracks.find((t) => t.id === id)?.kind === 'audio';
    return [
      audio ? { id: 'audio', label: 'Open in the audio editor', run: () => { setUi({ trackId: id }); showEditor('audio'); } } : { id: 'piano', label: 'Open in the piano roll', run: () => { setUi({ trackId: id }); showEditor('piano'); } },
      { id: 'mixer', label: 'Show in the mixer', run: () => { setUi({ trackId: id }); showEditor('mixer'); } },
      { id: 'rename', label: 'Rename', rule: true, run: startRename },
      { id: 'duplicate', label: audio ? 'Duplicate with recordings' : 'Duplicate with notes', disabled: full, hint: fullHint, run: () => duplicate(id) },
      ...stepItems([id]),
      folderItem([id]),
      { id: 'hide', label: 'Hide', run: () => hide([id]) },
      ...sounds, ...withIcon(id),
      { id: 'delete', label: 'Delete track', danger: true, rule: true, run: () => remove(id) },
    ];
  };

  return { intoTrack, createBus, busesFull, group, starts, fold, link, folder, place, manyItems, hiddenItems, setAll, hide, show, channelItems, recolour, copy, paste, bounce, add, addAudio, full, duplicate, remove, rename, move, toggle, previewVolume, setVolume, previewPan, setPan, soundItems, addItems, menuItems };
}
