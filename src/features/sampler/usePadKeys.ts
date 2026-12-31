import { useEffect, useRef, type RefObject } from 'react';
import { bankNotes } from '../../state/slices';
import type { Notes } from './useNotes';

/** Where the keys are, not what is printed on them, so the block is the same on every keyboard. */
export const PAD_KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'KeyQ', 'KeyW', 'KeyE', 'KeyR', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'KeyZ', 'KeyX', 'KeyC', 'KeyV'];
const typing = (el: Element | null) => !!el?.closest('input:not([type="range"], [type="checkbox"], [type="button"]), textarea, select, [contenteditable="true"]');

/** Plays pads from the computer's keys, while the editor has the focus or pad play is on. All other shortcuts go on as before. */
export function usePadKeys(root: RefObject<HTMLElement | null>, always: boolean, bank: number, notes: Notes, onPlay: (note: number) => void) {
  const now = useRef({ always, bank, onPlay });
  useEffect(() => { now.current = { always, bank, onPlay }; });
  const { press, lift } = notes;
  useEffect(() => {
    const down = new Map<string, number>();
    const onDown = (e: KeyboardEvent) => {
      const i = PAD_KEYS.indexOf(e.code);
      if (i < 0 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing || typing(e.target as Element)) return;
      if (!now.current.always && !root.current?.contains(document.activeElement)) return;
      if (document.querySelector('dialog[open], [role="menu"]')) return;
      const note = bankNotes(now.current.bank)[i];
      // The app leaves keys alone that something else has used.
      e.preventDefault();
      if (e.repeat || note === undefined || down.has(e.code)) return;
      down.set(e.code, note);
      now.current.onPlay(note);
      press(note, 100, e.timeStamp);
    };
    const onUp = (e: KeyboardEvent) => { const note = down.get(e.code); if (note !== undefined) { down.delete(e.code); lift(note, e.timeStamp); } };
    const clear = () => down.clear();
    addEventListener('keydown', onDown, true);
    addEventListener('keyup', onUp, true);
    addEventListener('blur', clear);
    return () => { removeEventListener('keydown', onDown, true); removeEventListener('keyup', onUp, true); removeEventListener('blur', clear); };
  }, [root, press, lift]);
}
