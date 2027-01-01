import { useCallback, useEffect, useMemo, useRef } from 'react';
import { engine } from '../../audio/engine';
import { loadPatches } from '../../audio/instruments';
import type { Patch } from '../../state/daw';
import { lift, liftAll, press, useLive } from '../perform/live';

export interface Notes {
  press: (pitch: number, vel?: number, at?: number) => void;
  lift: (pitch: number, at?: number) => void;
  liftAll: () => void;
  /** Notes that are down. */
  lit: ReadonlySet<number>;
}

/** Plays the selected track from the screen and the computer's keys. Hearing and recording are the same as for a MIDI keyboard. */
export function useNotes(patch: Patch): Notes {
  const lit = useLive((s) => s.lit), now = useRef(patch);
  useEffect(() => { now.current = patch; });
  const files = useMemo(() => [...new Set(patch.type === 'pads' ? patch.pads.map((x) => x.sound) : patch.type === 'sampler' ? [patch.sound] : [])].join(' '), [patch]);
  // A sound that has to be fetched when the pad is hit would come too late.
  useEffect(() => { if (files) void loadPatches([now.current], engine.ensure()).catch(() => { /* the editor says when a sound is missing */ }); }, [files]);
  const down = useCallback((pitch: number, vel?: number, at?: number) => press(pitch, vel, at), []), up = useCallback((pitch: number, at?: number) => lift(pitch, at), []), all = useCallback(() => liftAll(true), []);
  // The key or the finger that holds a pad cannot be seen any more when its editor closes.
  useEffect(() => all, [all]);
  return { press: down, lift: up, liftAll: all, lit };
}
