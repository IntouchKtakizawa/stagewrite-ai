import { useLayoutEffect, type RefObject } from 'react';

const CONTROLS = 'button, select, [role="slider"]';
const headOf = (el: Element) => el.closest<HTMLElement>('.arr-head');
const usable = (el: HTMLElement) => !el.matches(':disabled') && el.getClientRects().length > 0;
const controls = (head: Element) => [...head.querySelectorAll<HTMLElement>(CONTROLS)].filter(usable);

/**
 * The heads of the tracks are one stop of the Tab key. Inside, left and right go through the controls of a track, and
 * up and down to the same control of the next one. On a fader and in a list up and down change the value, as everywhere.
 */
export function useHeadKeys(heads: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const root = heads.current!;
    let stop: HTMLElement | null = null;
    const settle = () => {
      const all = [...root.querySelectorAll<HTMLElement>(CONTROLS)];
      if (!stop || !root.contains(stop) || !usable(stop)) stop = [...root.querySelectorAll<HTMLElement>('.arr-head.selected .arr-head-name')].find(usable) ?? all.find(usable) ?? null;
      for (const el of all) { const to = el === stop ? 0 : -1; if (el.tabIndex !== to) el.tabIndex = to; }
    };
    const onFocus = (e: FocusEvent) => { const el = (e.target as Element).closest<HTMLElement>(CONTROLS); if (el && el !== stop) { stop = el; settle(); } };
    const onKey = (e: KeyboardEvent) => {
      const el = (e.target as Element).closest<HTMLElement>(CONTROLS), head = el && headOf(el), across = e.key === 'ArrowRight' || e.key === 'ArrowLeft';
      if (!el || !head || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || !(across || e.key === 'ArrowDown' || e.key === 'ArrowUp')) return;
      const mine = controls(head), i = mine.indexOf(el), by = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
      let to: HTMLElement | undefined;
      if (across) to = mine[i + by];
      else {
        if (el.matches('select, [role="slider"]')) return;
        const rows = [...root.querySelectorAll('.arr-head')], next = rows[rows.indexOf(head) + by], there = next ? controls(next) : [];
        to = there.find((x) => x.className === el.className) ?? there[Math.min(i, there.length - 1)];
      }
      e.preventDefault(); e.stopPropagation();
      to?.focus();
    };
    settle();
    const seen = new MutationObserver(settle);
    seen.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    root.addEventListener('focusin', onFocus);
    root.addEventListener('keydown', onKey, true);
    return () => { seen.disconnect(); root.removeEventListener('focusin', onFocus); root.removeEventListener('keydown', onKey, true); };
  }, [heads]);
}
