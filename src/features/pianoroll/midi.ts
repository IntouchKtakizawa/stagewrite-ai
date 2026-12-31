// The connection to MIDI keyboards. One connection for the whole app, asked for only on a click.
import { useSyncExternalStore } from 'react';

export type MidiStatus = 'off' | 'asking' | 'on' | 'refused';
interface MidiState {
  status: MidiStatus;
  /** Everything that is plugged in. */
  inputs: string[];
  /** The one that is listened to, or null for all of them. It may be unplugged at the moment. */
  input: string | null;
  /** 0..15, or null for all channels. */
  channel: number | null;
}
export type MidiHandler = (e: MIDIMessageEvent, input: string) => void;

const KEY = 'sw5:midi';
function saved(): Pick<MidiState, 'input' | 'channel'> {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    return { input: typeof x.input === 'string' ? x.input : null, channel: Number.isInteger(x.channel) && (x.channel as number) >= 0 && (x.channel as number) < 16 ? x.channel as number : null };
  } catch { return { input: null, channel: null }; }
}

let state: MidiState = { status: 'off', inputs: [], ...saved() };
let access: MIDIAccess | null = null;
const listeners = new Set<() => void>();
const handlers = new Set<MidiHandler>();
let first: ((e: MIDIMessageEvent, input: string) => boolean) | null = null, claimed: MidiHandler | null = null;
const set = (s: Partial<MidiState>) => { state = { ...state, ...s }; listeners.forEach((l) => l()); };

export const midiSupported = () => typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';
/** Said wherever somebody asks for a keyboard that the browser cannot reach. */
export const NO_MIDI = 'This browser cannot connect to MIDI keyboards. Chrome, Edge and Firefox on a computer can.';

function receive(e: MIDIMessageEvent, input: string) {
  const kind = e.data ? e.data[0] & 0xf0 : 0;
  if (!kind || kind === 0xf0 || (state.input !== null && state.input !== input) || (state.channel !== null && state.channel !== (e.data![0] & 15))) return;
  if (first?.(e, input)) return;
  const on = kind === 0x90 && e.data![2] > 0;
  handlers.forEach((h) => { if (!on || !claimed || h === claimed) h(e, input); });
}
function attach() {
  if (!access) return;
  const names: string[] = [];
  access.inputs.forEach((input) => {
    if (input.state === 'disconnected') return;
    const name = input.name ?? 'MIDI keyboard';
    names.push(name);
    // Assigning the handler also opens the port. Setting it again on a change is harmless.
    input.onmidimessage = (e) => receive(e as MIDIMessageEvent, name);
  });
  set({ status: 'on', inputs: names });
}

/** Ask for access if needed. Resolves true when connected, even if no keyboard is plugged in yet. */
export async function connectMidi(): Promise<boolean> {
  if (state.status === 'on') return true;
  set({ status: 'asking', inputs: [] });
  try {
    access ??= await navigator.requestMIDIAccess();
    access.onstatechange = attach;
    attach();
    return true;
  } catch {
    access = null;
    set({ status: 'refused', inputs: [] });
    return false;
  }
}

export function disconnectMidi() {
  if (access) { access.onstatechange = null; access.inputs.forEach((i) => { i.onmidimessage = null; }); }
  set({ status: 'off', inputs: [] });
}

/** Listen to one input or channel only. Kept in this browser, because it belongs to the desk and not to the song. */
export function chooseMidi(choice: Partial<Pick<MidiState, 'input' | 'channel'>>) {
  set(choice);
  try { localStorage.setItem(KEY, JSON.stringify({ input: state.input, channel: state.channel })); } catch { /* not essential */ }
}

export const onMidi = (h: MidiHandler) => { handlers.add(h); return () => { handlers.delete(h); }; };
/** As `onMidi`, for an editor that plays the keys itself: nobody else gets them while it is open. */
export const claimMidi = (h: MidiHandler) => { const off = onMidi(h); claimed = h; return () => { off(); if (claimed === h) claimed = null; }; };
/** Look at every message before anybody else. One that is answered with true goes no further. */
export const interceptMidi = (h: typeof first) => { first = h; return () => { if (first === h) first = null; }; };
export const getMidi = () => state;
export const onMidiState = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useMidi = (): MidiState => useSyncExternalStore(onMidiState, getMidi);
