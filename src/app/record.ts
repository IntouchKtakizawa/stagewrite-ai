// The Record button of the Simple level. It follows the track: a recording for a microphone track, notes for an instrument.
import { arm as armNotes, useLive } from '../features/perform/live';
import { connectMidi, getMidi, midiSupported } from '../features/pianoroll/midi';
import { finishRecording, startRecording, useRecording } from './recording';
import { trackToRecord } from './recordTarget';
import { setUi, type Studio, useUi } from './studio';
import { useTransport } from './transport';

export interface RecordTarget { kind: 'audio' | 'notes'; /** What it is recorded on. */ name: string; recording: boolean; busy: boolean; toggle: () => void }

export function useRecordTarget({ project: p, togglePlay }: Pick<Studio, 'project' | 'togglePlay'>): RecordTarget {
  const id = useUi((s) => s.trackId);
  const status = useRecording((s) => s.status), armed = useRecording((s) => s.armed), notes = useLive((s) => s.armed), playing = useTransport((s) => s.status !== 'stopped');
  const chosen = p.tracks.find((t) => t.id === id), taking = status === 'recording';
  if (chosen && chosen.kind !== 'audio' && !taking) {
    const recording = notes && playing;
    return { kind: 'notes', name: chosen.name, recording, busy: false, toggle: () => {
      if (recording) { togglePlay(); armNotes(false); return; }
      void (midiSupported() ? connectMidi() : Promise.resolve(false)).then((ok) => {
        // Without a keyboard on the cable there is the one on the screen.
        if (!ok || !getMidi().inputs.length) setUi({ mode: 'studio', pane: 'editor', editor: 'play' });
        armNotes(true);
        if (!playing) togglePlay();
      });
    } };
  }
  const track = p.tracks.find((t) => t.id === armed) ?? p.tracks.find((t) => t.id === trackToRecord(p, id));
  return { kind: 'audio', name: track?.name ?? 'a new track', recording: taking, busy: status === 'opening' || status === 'saving', toggle: () => { void (taking ? finishRecording() : startRecording()); } };
}
