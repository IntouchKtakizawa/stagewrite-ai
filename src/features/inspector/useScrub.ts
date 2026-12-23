import { useCallback, useRef } from 'react';
import type { Project, ProjectApi } from '../../state/project';

/**
 * Write a value that is being scrubbed. However long a drag lasts, it is one undo step, and every
 * movement is worked out from the song as it was when the drag began, so notes that the drag passes
 * over come back.
 */
export function useScrub(api: ProjectApi) {
  const going = useRef<{ gesture: string; base: Project; last: Project } | null>(null);
  const { update, current } = api;
  return useCallback((gesture: string, fn: (p: Project) => Project) => {
    const g = going.current;
    // NumberField ends the name of a drag with the time it began. Arrow keys have no such number.
    const drag = /-\d{10,}$/.test(gesture);
    if (drag && g && g.gesture === gesture && g.last === current()) { g.last = update(() => fn(g.base), { record: false }); return; }
    const base = current(), last = update(fn, { key: gesture });
    going.current = drag ? { gesture, base, last } : null;
  }, [update, current]);
}
