import { useEffect, useLayoutEffect } from 'react';
import { useCommands } from '../../app/commands';
import { useNoteTrack, useStudio } from '../../app/studio';
import { engine } from '../../audio/engine';
import { soundOfTrack } from '../../audio/library/assign';
import { warmPatch } from '../../audio/instruments';
import { useMidi } from '../pianoroll/midi';
import { LearnBar } from './LearnBar';
import { setLearning } from './learn';
import { capture, setHost, setQuantise, startLive, useLive } from './live';
import { askMidi } from './recordItems';

/** Keeps what is played by hand going to the selected track, whichever editor is open. */
export function LivePlaying() {
  const { api, toast, project } = useStudio(), { id: songId } = project, track = useNoteTrack(), on = useMidi().status === 'on';
  useLayoutEffect(() => { setHost({ api, toast, songId, track }); });
  useEffect(startLive, []);
  const instrument = track?.instrument, patch = track && soundOfTrack(project, track);
  useEffect(() => {
    if (!on || !instrument) return;
    // Its controls may be turning at this moment: get ready when they come to rest.
    const wait = setTimeout(() => { const sound = engine.soundOf(track); if (sound) void warmPatch(sound, engine.ensure()); else void engine.preload(track.instrument); }, 250);
    return () => clearTimeout(wait);
  }, [on, instrument, patch, track]);
  const quantise = useLive((s) => s.quantise);
  useCommands([
    { id: 'perform.keep', label: 'Keep what was just played', menu: 'Notes', group: 'play', keys: ['Shift+R'], run: capture },
    { id: 'perform.quantise', label: 'Quantise while recording', menu: 'Notes', group: 'play', checked: quantise, run: () => setQuantise(!quantise) },
    { id: 'perform.learn', label: 'MIDI learn', menu: 'Notes', group: 'play', run: () => { void askMidi(toast).then((ok) => { if (ok) setLearning(true); }); } },
  ], true);
  return <LearnBar />;
}
