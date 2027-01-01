// Playing by hand: a MIDI keyboard, pads and the computer's keys, heard through the selected track and written
// into the song while recording. There is one of this for the whole studio, so going to another editor does not
// cut off a note or a take.
import { useSyncExternalStore } from 'react';
import { getUi, selectNotes, type ToastFn } from '../../app/studio';
import { layoutSong } from '../../audio/arrange';
import { BEND_RANGE, isDown, restOf } from '../../audio/controls';
import { engine } from '../../audio/engine';
import { soundOfTrack } from '../../audio/library/assign';
import { tempoOf } from '../../music/tempo';
import { gridTicks, PPQ } from '../../music/timing';
import { CONTROL, LIMITS } from '../../state/schema';
import { partNotes, type Project, type ProjectApi, type Track } from '../../state/project';
import { getMidi, onMidi, onMidiState } from '../pianoroll/midi';
import { parseMidi } from '../pianoroll/record';
import { getRoll } from '../pianoroll/store';
import { parseMove } from './message';
import { placeMoves, placeNote, reach, type PlayedMove, type PlayedNote, type Quantise, type Round } from './take';

interface State {
  /** What is played is written into the song while it runs. */
  armed: boolean;
  /** Notes go to the grid as they are written. */
  quantise: boolean;
  /** Notes that are down, or held by the pedal. */
  lit: ReadonlySet<number>;
}
const KEY = 'sw5:record', NONE: ReadonlySet<number> = new Set();
const remembered = () => { try { return localStorage.getItem(KEY) === 'quantise'; } catch { return false; } };
let state: State = { armed: false, quantise: remembered(), lit: NONE };
const listeners = new Set<() => void>();
const set = (s: Partial<State>) => { state = { ...state, ...s }; listeners.forEach((l) => l()); };
export const getLive = () => state;
export const useLive = <T,>(select: (s: State) => T): T => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => select(state));

/** Notes pressed up to an eighth note before the song starts belong to its first beat. */
const EARLY = PPQ / 2;
/** A tap is at least this long, in seconds. The clock of the sound moves in steps, so a quick one can begin and end at the same time. */
const TAP = 0.03;
/** Milliseconds without a note that end a phrase. */
const PAUSE = 4000;
/** Notes that are remembered. More than anybody plays without a pause. */
const REMEMBERED = 4000;

interface Host { api: Pick<ProjectApi, 'current' | 'update' | 'undoIfLatest'>; toast: ToastFn; songId: string; track: Track | null }
let host: Host | null = null;

/** A place in the song and on the audio clock. */
interface Spot { tick: number; sec: number }
interface Held {
  release: () => void;
  /** Key press on the page clock, in milliseconds. */
  at: number;
  vel: number;
  trackId: string;
  spot: Spot | null;
  run: number;
  recording: boolean;
  hand: boolean;
  /** Key is up but the pedal still holds the sound. */
  up: boolean;
}
/** `run` counts how often playback was started. Below zero, nothing played. */
interface Kept { trackId: string; at: number; run: number; kept: boolean }
type KeptNote = Kept & { pitch: number; vel: number; end: number; note: PlayedNote | null };
type KeptMove = Kept & { control: number; value: number; move: PlayedMove | null };

const held = new Map<number, Held>();
/** Where the wheels and the pedal of the keyboard stand. */
const wheels = new Map<number, number>();
/** Moves of the take that are not in the song yet. The first of each control is, unless it is the only one. */
const open = new Map<number, PlayedMove[]>();
let notes: KeptNote[] = [], moves: KeptMove[] = [], run = 0, playing = false;
/** The song as the take last left it. While it is still the newest, the take goes on in the same undo step. */
let last: Project | null = null;
let round: Round = null;

const show = () => set({ lit: held.size ? new Set(held.keys()) : NONE });
const bendOf = (t: Track) => t.bend ?? BEND_RANGE;
/** Pads and drums start and end by themselves. Wheels do not move them. */
const steady = (t: Track) => t.patch?.type === 'pads';
const grid = (): Quantise | null => { const r = getRoll(); return state.quantise ? { grid: gridTicks(getUi().grid), strength: r.strength / 100, swing: r.swing / 100, ends: r.ends } : null; };

/** Which place of the song was heard when a key was pressed. Null when nothing played, or it was too long before the start. */
function spotAt(at: number): Spot | null {
  const [start] = engine.journey;
  if (!engine.playing || !start) return null;
  const sec = engine.heardAt(at);
  if (sec >= start.time) return { tick: engine.tickHeardAt(sec), sec };
  return (start.time - sec) / start.tempo.spt(start.tick) > EARLY ? null : { tick: start.tick, sec: start.time };
}

/** The clocks are read anew for every note, and may differ by a tick. The notes of a chord that is one touch begin together. */
let pressed: { at: number; run: number; spot: Spot | null } | null = null;
function spotOf(at: number): Spot | null {
  const now = engine.playing ? run : -1;
  if (pressed?.at !== at || pressed.run !== now) pressed = { at, run: now, spot: spotAt(at) };
  return pressed.spot;
}

function write(trackId: string, fn: (p: Project) => Project): boolean {
  if (!host) return false;
  const { api, songId } = host, before = api.current(), going = last !== null && last === before;
  if (before.id !== songId) return false;
  const after = api.update((p) => (p.tracks.some((t) => t.id === trackId) ? fn(p) : p), { record: !going });
  if (after === before) return false;
  last = after;
  return true;
}

/** Bring what the pedal and the wheels did into the song, as part of `p`. */
function withMoves(p: Project, trackId: string): Project {
  const { segments } = layoutSong(p);
  for (const [control, list] of open) {
    p = placeMoves(p, segments, trackId, list, round);
    open.set(control, list.slice(-1));
  }
  return p;
}

function writeNote(h: Held, pitch: number, at: number) {
  if (!h.spot) return;
  const p = host?.api.current();
  if (!p) return;
  const { tick, sec } = h.spot, end = Math.max(engine.heardAt(at), sec + TAP), note: PlayedNote = { pitch, vel: h.vel, tick, dur: tempoOf(p).after(tick, end - sec) - tick };
  if (h.recording) {
    let full = false;
    write(h.trackId, (x) => {
      const moved = withMoves(x, h.trackId), next = placeNote(moved, layoutSong(moved).segments, h.trackId, note, round, grid());
      full = next === moved && moved.sections.some((s) => partNotes(s, h.trackId).length >= LIMITS.notesPerPart);
      return next;
    });
    if (full) host!.toast(`One section of a track holds up to ${LIMITS.notesPerPart.toLocaleString('en-GB')} notes. Continue in another section or track.`);
  }
  return note;
}

function remember(h: Held, pitch: number, at: number, note: PlayedNote | null) {
  // Too early in the count-in to belong to the song.
  if (h.run >= 0 && !note) return;
  notes.push({ trackId: h.trackId, at: h.at, end: Math.max(h.at, at), run: h.run, kept: h.recording && !!note, pitch, vel: h.vel, note });
  if (notes.length > REMEMBERED) notes = notes.slice(-REMEMBERED / 2);
}

/** The key is up: the note is as long as it was down, whatever the pedal does. */
function lifted(pitch: number, h: Held, at: number) {
  h.up = true;
  remember(h, pitch, at, writeNote(h, pitch, at) ?? null);
}
function silence(pitch: number, h: Held) { held.delete(pitch); h.release(); }

export function press(pitch: number, vel = 100, at = performance.now(), hand = true) {
  const track = host?.track, old = held.get(pitch);
  if (old) { if (!old.up) lifted(pitch, old, at); silence(pitch, old); }
  if (!track) { show(); return; }
  const bend = steady(track) ? undefined : bendOf(track), release = engine.hold(track.instrument, pitch, vel / 127, 'preview', soundOfTrack(host!.api.current(), track), bend);
  // Starting the song makes the channel anew, with its wheels at rest.
  if (bend !== undefined) for (const [control, value] of wheels) if (value !== restOf(control)) engine.wheel(control, value, bend);
  held.set(pitch, { release, at, vel, trackId: track.id, spot: spotOf(at), run: engine.playing ? run : -1, recording: state.armed && engine.playing, hand, up: false });
  show();
}

export function lift(pitch: number, at = performance.now()) {
  const h = held.get(pitch);
  if (!h || h.up) return;
  lifted(pitch, h, at);
  if (!isDown(wheels.get(CONTROL.sustain) ?? 0) || (host?.track && steady(host.track))) silence(pitch, h);
  show();
}

/** Let go of every key, or only of those that are not on a MIDI keyboard. */
export function liftAll(handOnly = false) {
  const at = performance.now();
  for (const [pitch, h] of [...held]) if (!handOnly || h.hand) { if (!h.up) lifted(pitch, h, at); silence(pitch, h); }
  show();
}

export function turn(control: number, value: number, at = performance.now()) {
  const track = host?.track;
  wheels.set(control, value);
  if (!track || steady(track)) return;
  if (control === CONTROL.sustain) { if (!isDown(value)) { for (const [pitch, h] of [...held]) if (h.up) silence(pitch, h); show(); } } else engine.wheel(control, value, bendOf(track));
  const spot = spotAt(at), move = spot && { control, value, tick: spot.tick, sec: spot.sec }, writes = state.armed && !!move;
  if (writes) open.set(control, [...(open.get(control) ?? []), move]);
  moves.push({ trackId: track.id, at, run: engine.playing ? run : -1, kept: writes, control, value, move });
  if (moves.length > REMEMBERED * 4) moves = moves.slice(-REMEMBERED * 2);
}

/** Wheels that are not at rest when a take begins are part of it from there on. */
function beginTake() {
  open.clear();
  last = null;
  const [start] = engine.journey, track = host?.track;
  if (!start || !track || steady(track)) return;
  const sec = engine.heardAt(performance.now()), spot = sec < start.time ? { tick: start.tick, sec: start.time } : { tick: engine.tickHeardAt(sec), sec };
  for (const [control, value] of wheels) if (value !== restOf(control)) open.set(control, [{ control, value, ...spot }]);
}
/** Everything that is held ends here, in the song too. */
function endTake(trackId: string | undefined, tick: number) {
  liftAll();
  if (open.size && trackId) {
    const sec = engine.heardAt(performance.now());
    for (const [control, list] of open) if (list.at(-1)!.value !== restOf(control)) list.push({ control, value: restOf(control), tick, sec });
    write(trackId, (p) => withMoves(p, trackId));
  }
  open.clear();
  last = null;
}

export function arm(armed: boolean) {
  if (armed === state.armed) return;
  if (!armed && engine.playing) endTake(host?.track?.id, engine.tick);
  set({ armed });
  if (armed && engine.playing) beginTake();
}
export function setQuantise(quantise: boolean) {
  set({ quantise });
  try { localStorage.setItem(KEY, quantise ? 'quantise' : ''); } catch { /* not essential */ }
}

/** Who plays: the studio tells it with every change. A held note is finished on the track where it began. */
export function setHost(next: Host) {
  const was = host;
  if (was && was.songId !== next.songId) {
    // Nothing of it may land in the song that was opened instead.
    for (const h of held.values()) h.recording = false;
    liftAll();
    host = next;
    forget();
    return;
  }
  if (was && was.track?.id !== next.track?.id) {
    if (engine.playing && state.armed) endTake(was.track?.id, engine.tick); else liftAll();
    host = next;
    if (engine.playing && state.armed) beginTake();
    return;
  }
  host = next;
}
/** Another song is open: what was played belongs to the one before. */
function forget() { notes = []; moves = []; open.clear(); last = null; set({ armed: false }); }

/** Start listening. Returns what ends it. */
export function startLive(): () => void {
  playing = engine.playing;
  const offMidi = onMidi((e) => {
    const at = e.timeStamp || performance.now(), msg = parseMidi(e.data!);
    if (msg?.type === 'on') press(msg.pitch, msg.vel, at, false);
    else if (msg?.type === 'off') lift(msg.pitch, at);
    else { const m = parseMove(e.data!); if (m) turn(m.control, m.value, at); }
  });
  const offEngine = engine.subscribe(() => {
    if (engine.playing) round = engine.round;
    if (playing === engine.playing) return;
    playing = engine.playing;
    if (playing) { run++; if (state.armed) beginTake(); } else if (state.armed) endTake(host?.track?.id, engine.tick); else liftAll();
  });
  // A keyboard that is unplugged, or no longer listened to, cannot let go of its keys.
  let before = getMidi();
  const offState = onMidiState(() => {
    const now = getMidi(), gone = before.inputs.some((n) => !now.inputs.includes(n)) || before.input !== now.input || before.channel !== now.channel;
    before = now;
    if (!gone) return;
    for (const [control, value] of [...wheels]) if (value !== restOf(control)) turn(control, restOf(control));
    wheels.clear();
    liftAll();
  });
  const blur = () => liftAll(true);
  // A phone does not say `blur` when a call comes in or another app is opened.
  const hidden = () => { if (document.hidden) blur(); };
  addEventListener('blur', blur); addEventListener('pagehide', blur); document.addEventListener('visibilitychange', hidden);
  return () => { offMidi(); offEngine(); offState(); removeEventListener('blur', blur); removeEventListener('pagehide', blur); document.removeEventListener('visibilitychange', hidden); liftAll(); };
}

const plural = (n: number) => `${n} note${n === 1 ? '' : 's'}`;

/**
 * Write down what was just played, although nobody pressed Record: everything since the last long pause. What was
 * played along with the song lands where it was heard, and anything else at the playhead, in the tempo of the song.
 */
export function capture() {
  if (!host) return;
  const { api, toast } = host, loose = notes.filter((n) => !n.kept).sort((a, b) => a.at - b.at), end = loose.at(-1);
  if (!end) { toast('Nothing was played yet. Play something first, then keep it here.'); return; }
  let from = end.at;
  const phrase: KeptNote[] = [];
  for (const n of [...loose].reverse()) {
    if (n.trackId !== end.trackId || n.run !== end.run || from - n.end > PAUSE) break;
    phrase.unshift(n);
    from = Math.min(from, n.at);
  }
  const { trackId } = end, track = api.current().tracks.find((t) => t.id === trackId);
  if (!track) { toast('The track that this was played on is not in the song any more.'); return; }
  const until = Math.max(...phrase.map((n) => n.end)), moved = moves.filter((m) => m.trackId === trackId && m.run === end.run && !m.kept && m.at <= until);
  const head = engine.tick, along = end.run >= 0, tempo = tempoOf(api.current()), tickOf = (at: number) => tempo.after(head, Math.max(0, at - from) / 1000);
  const start = along ? phrase[0].note!.tick : head, sec = (at: number) => at / 1000;
  // What stood somewhere when the phrase began, then every move in it, and at its end everything goes to rest.
  const byControl = new Map<number, PlayedMove[]>();
  for (const m of moved) {
    const list = byControl.get(m.control) ?? [], early = m.at < from;
    if (early) byControl.set(m.control, m.value === restOf(m.control) ? [] : [{ control: m.control, value: m.value, tick: start, sec: sec(from) }]);
    else byControl.set(m.control, [...list, { control: m.control, value: m.value, tick: along ? m.move?.tick ?? start : tickOf(m.at), sec: sec(m.at) }]);
  }
  const lastNote = phrase.reduce((a, b) => (b.end > a.end ? b : a)), stop = along ? lastNote.note!.tick + lastNote.note!.dur : tickOf(until);
  const q = grid();
  let count = 0;
  const after = api.update((p) => {
    let next = along ? p : reach(p, Math.ceil(stop));
    const { segments } = layoutSong(next), way = along ? round : null;
    for (const [control, list] of byControl) if (list.length) next = placeMoves(next, segments, trackId, list.at(-1)!.value === restOf(control) ? list : [...list, { control, value: restOf(control), tick: stop, sec: sec(until) }], way);
    count = 0;
    for (const n of phrase) {
      const placed = placeNote(next, segments, trackId, n.note ?? { pitch: n.pitch, vel: n.vel, tick: tickOf(n.at), dur: tickOf(n.end) - tickOf(n.at) }, way, q);
      if (placed !== next) count++;
      next = placed;
    }
    return count ? next : p;
  });
  if (!count) { toast('There is no room in the song for what was played.'); return; }
  phrase.forEach((n) => { n.kept = true; });
  selectNotes([]);
  toast(count < phrase.length ? `Kept ${count} of ${plural(phrase.length)} on ${track.name}. The rest did not fit.` : `Kept ${plural(count)} on ${track.name}.`, { label: 'Undo', run: () => { if (api.undoIfLatest(after)) phrase.forEach((n) => { n.kept = false; }); } });
}
