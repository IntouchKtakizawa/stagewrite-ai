// Several channels chosen together, on the timeline and in the mixer alike. Choosing is not an edit, so
// it is not part of the song. One of them is always the selected channel of the rest of the app.
import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';
import { setUi, useStudio } from '../../app/studio';
import { busOf } from '../../state/mixer';
import type { Project } from '../../state/project';
import { shownOrder } from '../../state/stacks';
import { getView, setView, useView } from '../mixer/view';

const NONE: ReadonlySet<string> = new Set();
/** Everything that can be chosen, from top to bottom. The master and the click stand alone. */
export const choosable = (p: Project): string[] => [...shownOrder(p), ...p.buses.map((b) => b.id)];

/** What an edit of `id` applies to: all that is chosen when it is one of them, or else only itself. */
export function together(p: Project, id: string): string[] {
  const { picked } = getView();
  return picked.has(id) ? choosable(p).filter((x) => picked.has(x)) : [id];
}
export const clearChosen = () => { if (getView().picked.size) setView({ picked: NONE }); };

export type How = 'only' | 'toggle' | 'range';
/** How a click chooses, by the keys that are held. */
export const howOf = (e: Pick<MouseEvent, 'shiftKey' | 'metaKey' | 'ctrlKey'>): How => (e.shiftKey ? 'range' : e.metaKey || e.ctrlKey ? 'toggle' : 'only');

/** The choice after a click, and which channel is the selected one then. `list` is what can be seen, in order. */
export function chosenAfter(picked: ReadonlySet<string>, lead: string | null, list: readonly string[], id: string, how: How): { picked: ReadonlySet<string>; lead: string } {
  if (how === 'only') return { picked: NONE, lead: id };
  const base = picked.size ? new Set(picked) : new Set(lead && list.includes(lead) ? [lead] : []);
  if (how === 'range') {
    const from = lead ? list.indexOf(lead) : -1, to = list.indexOf(id);
    if (from < 0) return { picked: NONE, lead: id };
    // The end that stays put stays the selected one, so that the range can be drawn again.
    return { picked: new Set(list.slice(Math.min(from, to), Math.max(from, to) + 1)), lead: lead! };
  }
  // The first one to be chosen may well be the selected one, as when a finger rests on it.
  if (!picked.size || !base.delete(id)) { base.add(id); return { picked: base, lead: id }; }
  if (!base.size) return { picked: NONE, lead: id };
  return { picked: base, lead: lead && base.has(lead) ? lead : [...base].at(-1)! };
}

/** The choice after Shift and an arrow key: the end away from the selected channel moves by one. */
export function extended(picked: ReadonlySet<string>, lead: string, list: readonly string[], by: 1 | -1): string[] {
  const at = list.indexOf(lead), all = list.flatMap((id, i) => (picked.has(id) ? [i] : []));
  let lo = Math.min(at, ...all), hi = Math.max(at, ...all);
  if (by > 0) { if (lo < at) lo++; else hi = Math.min(list.length - 1, hi + 1); } else if (hi > at) hi--; else lo = Math.max(0, lo - 1);
  return list.slice(lo, hi + 1);
}

export function useChosen(selectedId: string | null, list: readonly string[]) {
  const { project: p } = useStudio();
  const { picked } = useView();
  const order = choosable(p), ids = order.filter((id) => picked.has(id));
  // Selecting something else anywhere in the app ends it, and so does another song.
  const lost = picked.size > 0 && (!selectedId || !picked.has(selectedId) || !ids.length);
  useEffect(() => { if (lost) clearChosen(); }, [lost]);
  const choose = (id: string, how: How) => {
    const next = chosenAfter(picked, selectedId, list, id, how);
    setView({ picked: next.picked });
    setUi({ trackId: next.lead });
  };
  return {
    extend: (by: 1 | -1) => { if (selectedId && list.includes(selectedId)) setView({ picked: new Set(extended(picked, selectedId, list, by)) }); },
    ids: lost ? [] : ids, has: (id: string) => !lost && picked.has(id), choose, clear: clearChosen,
    /** Choose exactly these, such as everything in a folder. */
    all: (which: readonly string[]) => { if (which.length) { setView({ picked: new Set(which) }); setUi({ trackId: selectedId && which.includes(selectedId) ? selectedId : which.find((id) => !busOf(p, id)) ?? which[0] }); } },
  };
}
export type Chosen = ReturnType<typeof useChosen>;

const HOLD_MS = 450, SLIP = 10;
/**
 * Choosing by touch, where there are no keys to hold: a finger that rests on a channel chooses it, and
 * after that a tap adds or takes away. `skip` is true for the click and the menu that the same press may still cause.
 */
export function useHold(onHold: () => void) {
  const press = useRef<{ x: number; y: number; timer: number } | null>(null), held = useRef(false), touch = useRef(false);
  const end = () => { if (press.current) clearTimeout(press.current.timer); press.current = null; };
  useEffect(() => end, []);
  return {
    handlers: {
      onPointerDown: (e: PointerEvent) => {
        end();
        held.current = false; touch.current = e.pointerType === 'touch';
        if (!touch.current || !(e.target as Element).closest('.arr-head-name, .strip-name')) return;
        press.current = { x: e.clientX, y: e.clientY, timer: window.setTimeout(() => { press.current = null; held.current = true; onHold(); }, HOLD_MS) };
      },
      onPointerMove: (e: PointerEvent) => { const p = press.current; if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLIP) end(); },
      onPointerUp: end, onPointerCancel: end,
    },
    /** Whether a click belongs to the press that chose. */
    skip: () => { const was = held.current; held.current = false; return was; },
    /** Whether the long press of a finger is what asks for a menu. It chooses instead. */
    byTouch: (e: MouseEvent) => touch.current && !!(e.target as Element).closest('.arr-head-name, .strip-name'),
  };
}
