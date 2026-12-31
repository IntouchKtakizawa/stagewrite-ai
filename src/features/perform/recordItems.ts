import { runCommand } from '../../app/commands';
import type { ToastFn } from '../../app/studio';
import type { MenuItem } from '../../components/Menu';
import { chooseMidi, connectMidi, midiSupported, NO_MIDI, useMidi } from '../pianoroll/midi';
import { setQuantise, useLive } from './live';

/** Connect to MIDI keyboards, or say in plain words why not. */
export async function askMidi(toast: ToastFn): Promise<boolean> {
  if (!midiSupported()) { toast(NO_MIDI); return false; }
  if (await connectMidi()) return true;
  toast('MIDI access was refused. Allow MIDI devices for this site in your browser settings, then try again.');
  return false;
}

/** What belongs to recording but is not needed every time. */
export function useRecordItems(): MenuItem[] {
  const midi = useMidi(), quantise = useLive((s) => s.quantise), off = !midiSupported() ? NO_MIDI : midi.status !== 'on' ? 'Connect with MIDI keyboard first.' : undefined;
  const names = [...new Set([...midi.inputs, ...(midi.input ? [midi.input] : [])])];
  return [
    { id: 'rec.quantise', label: 'Quantise while recording', checked: quantise, run: () => setQuantise(!quantise) },
    { id: 'rec.keep', label: 'Keep what was just played', run: () => runCommand('perform.keep') },
    {
      id: 'rec.input', label: 'MIDI input', hint: midi.input ?? 'All', rule: true, disabled: !!off, why: off,
      items: off ? undefined : [
        { id: 'all', label: 'All keyboards', checked: midi.input === null, run: () => chooseMidi({ input: null }) },
        ...names.map((name) => ({ id: `in-${name}`, label: name, hint: !midi.inputs.includes(name) ? 'Not plugged in' : undefined, checked: midi.input === name, run: () => chooseMidi({ input: name }) })),
      ],
    },
    {
      id: 'rec.channel', label: 'MIDI channel', hint: midi.channel === null ? 'All' : String(midi.channel + 1), disabled: !!off, why: off,
      items: off ? undefined : [
        { id: 'all', label: 'All channels', checked: midi.channel === null, run: () => chooseMidi({ channel: null }) },
        ...Array.from({ length: 16 }, (_, i) => ({ id: `ch-${i}`, label: `Channel ${i + 1}`, checked: midi.channel === i, run: () => chooseMidi({ channel: i }) })),
      ],
    },
    { id: 'rec.learn', label: 'MIDI learn', rule: true, disabled: !midiSupported(), why: midiSupported() ? undefined : NO_MIDI, run: () => runCommand('perform.learn') },
  ];
}
