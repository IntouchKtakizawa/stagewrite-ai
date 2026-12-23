// Hearing something in the song before it is in the song. A temporary arrangement is given to the engine,
// and the real one goes back, with the playhead where it was, whenever the audition ends for any reason.
// The song itself, its undo history and the loop region are never touched.
import { useSyncExternalStore } from 'react';
import { engine, type LoadResult, type TransportOptions } from '../audio/engine';
import type { Arrangement } from '../audio/arrange';
import type { Project } from '../state/project';

export interface Audition {
  /** What is being heard, so its button can show Stop. */
  key: string;
  /** The song with the change in it, for displays that name what is sounding. */
  project: Project;
  phase: 'loading' | 'playing';
}
export interface AuditionRequest { key: string; project: Project; arrangement: Arrangement; options: TransportOptions; from: number }
type Player = Pick<typeof engine, 'start' | 'stop' | 'seek' | 'subscribe' | 'tick' | 'playing'>;

export function createAudition(player: Player) {
  let state: Audition | null = null;
  let home = 0;
  let token = 0;
  const listeners = new Set<() => void>();
  const set = (next: Audition | null) => { state = next; listeners.forEach((l) => l()); };

  /** End it. `ours` is false when something else has taken the engine over, which must be left to run. */
  const end = (ours: boolean) => {
    if (!state) return;
    token++;
    set(null);
    if (ours) { player.stop(); player.seek(home); }
  };
  // Reaching the end, Stop and the space bar all arrive here as the engine falling silent.
  // At the end of the music the engine goes on to rewind, so the playhead is put back after that.
  player.subscribe(() => {
    if (state?.phase !== 'playing' || player.playing) return;
    end(true);
    const ended = token;
    queueMicrotask(() => { if (ended === token && !player.playing) player.seek(home); });
  });

  return {
    get: () => state,
    subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    stop: () => end(true),
    /** Resolves when it is playing, or with null when it was ended while the sounds were loading. */
    async start({ key, project, arrangement, options, from }: AuditionRequest): Promise<LoadResult | null> {
      // Going from one audition to the next keeps the place the first one left.
      if (!state) home = player.tick;
      const mine = ++token;
      set({ key, project, phase: 'loading' });
      try {
        const result = await player.start(arrangement, options, from);
        if (mine !== token) return null;
        if (!result.started) { end(!player.playing); return null; }
        set({ key, project, phase: 'playing' });
        return result;
      } catch (e) {
        if (mine === token) end(true);
        throw e;
      }
    },
  };
}

export const audition = createAudition(engine);
export function useAudition<T>(select: (a: Audition | null) => T): T {
  return useSyncExternalStore(audition.subscribe, () => select(audition.get()));
}
