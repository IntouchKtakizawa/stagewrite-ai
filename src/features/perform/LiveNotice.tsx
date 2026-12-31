import { useMidi } from '../pianoroll/midi';
import { useLive } from './live';
import './perform.css';

/** One line for somebody who pressed Record and would otherwise play to nobody. */
export function LiveNotice() {
  const midi = useMidi(), armed = useLive((s) => s.armed);
  if (!armed || midi.status !== 'on') return null;
  const missing = midi.input !== null && !midi.inputs.includes(midi.input);
  if (midi.inputs.length && !missing) return null;
  return <p className="pf-notice" role="status">{midi.inputs.length ? `${midi.input} is not plugged in. Choose another MIDI input in the recording options.` : 'No MIDI keyboard found. Plug one in, and it can be played at once.'}</p>;
}
