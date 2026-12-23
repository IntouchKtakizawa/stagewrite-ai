// The connection to MIDI keyboards. One connection for the whole app, asked for only on a click.
import { useSyncExternalStore } from 'react';

export type MidiStatus = 'off' | 'asking' | 'on' | 'refused';
interface MidiState { status: MidiStatus; inputs: string[] }

let state: MidiState = { status: 'off', inputs: [] };
let access: MIDIAccess | null = null;
const listeners = new Set<() => void>();
const handlers = new Set<(e: MIDIMessageEvent) => void>();
const set = (s: MidiState) => { state = s; listeners.forEach((l) => l()); };

export const midiSupported = () => typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function';

const receive = (e: Event) => handlers.forEach((h) => h(e as MIDIMessageEvent));
function attach() {
  if (!access) return;
  const names: string[] = [];
  access.inputs.forEach((input) => {
    if (input.state === 'disconnected') return;
    names.push(input.name ?? 'MIDI keyboard');
    // Assigning the handler also opens the port. Setting it again on a change is harmless.
    input.onmidimessage = receive;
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

export const onMidi = (h: (e: MIDIMessageEvent) => void) => { handlers.add(h); return () => { handlers.delete(h); }; };
export const getMidi = () => state;
export const useMidi = (): MidiState => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getMidi);
