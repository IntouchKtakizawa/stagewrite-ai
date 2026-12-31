// Listening to a song that is not the open one: a template, or an earlier version. It borrows the
// transport and puts the open song back afterwards, with the playhead where it was.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useStudio } from '../../app/studio';
import { getRecording, stopRecording } from '../../app/recording';
import { setTransportStatus, useTransport } from '../../app/transport';
import { renderArrangement } from '../../audio/arrange';
import { engine } from '../../audio/engine';
import { deskOf, mixLevels } from '../../audio/mix';
import { tempoOf } from '../../music/tempo';
import type { Project } from '../../state/schema';

export interface Preview {
  /** The id given to play(), while that song is sounding or loading. */
  id: string | null;
  loading: boolean;
  play: (id: string, song: Project, from?: number) => void;
  stop: () => void;
}

export function usePreview(): Preview {
  const { api, toast } = useStudio();
  const { current } = api;
  const [id, setId] = useState<string | null>(null);
  /** Where the open song's playhead was; null while nothing is borrowed. */
  const rest = useRef<number | null>(null);
  const status = useTransport((s) => s.status);

  const stop = useCallback(() => {
    setId(null);
    if (rest.current === null) return;
    const back = rest.current;
    rest.current = null;
    const p = current();
    engine.stop();
    setTransportStatus('stopped');
    engine.update({ bpm: p.bpm, tempo: tempoOf(p), desk: deskOf(p), mix: mixLevels(p) }, renderArrangement(p));
    engine.seek(back);
  }, [current]);

  const play = useCallback(async (next: string, song: Project, from = 0) => {
    // Two songs cannot share the transport: what is being recorded is kept first.
    if (getRecording().status === 'recording') await stopRecording();
    rest.current ??= engine.tick;
    setId(next);
    engine.stop();
    setTransportStatus('loading');
    engine.start(renderArrangement(song), { bpm: song.bpm, tempo: tempoOf(song), desk: deskOf(song), humanize: song.playback.humanize, metronome: false, countIn: false, loop: null, mix: mixLevels(song) }, from)
      .then((r) => { if (r.started) setTransportStatus('playing'); })
      .catch(() => { toast('Audio could not start on this device.'); stop(); });
  }, [stop, toast]);

  // Played to the end, or stopped from somewhere else.
  const [sounded, setSounded] = useState(false);
  if (status === 'playing' && id !== null && !sounded) setSounded(true);
  if (id === null && sounded) setSounded(false);
  useEffect(() => { if (sounded && status === 'stopped') stop(); }, [sounded, status, stop]);
  useEffect(() => stop, [stop]);

  return { id, loading: id !== null && status === 'loading', play, stop };
}
