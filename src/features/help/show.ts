// Leads to the place in the app that a step of the help is about.
import { getCommand, runCommand } from '../../app/commands';
import { getLayout } from '../../app/layout';
import { prefersCalm } from '../../app/motion';
import { getUi, setUi } from '../../app/studio';
import type { Step } from './topics';

const CAN_FOCUS = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea, a[href], [tabindex="0"]';
let shown: { el: Element; timer: ReturnType<typeof setTimeout> } | null = null;
export function hide() { if (shown) { clearTimeout(shown.timer); shown.el.removeAttribute('data-shown'); shown = null; } }

/** Waits for something to be there, as editors are fetched when they are first opened. */
async function until<T>(look: () => T | null | undefined | false): Promise<T | null> {
  for (let i = 0; i < 40; i++) { const x = look(); if (x) return x; await new Promise((r) => { setTimeout(r, 75); }); }
  return null;
}
const visible = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 0);

/** Opens the place, marks the control and moves the focus there. Null when it is not on the screen. */
export async function show(step: Step): Promise<Element | null> {
  hide();
  const { go, at } = step;
  if (at && at !== '.stage' && getUi().mode !== 'studio') setUi({ mode: 'studio' });
  // A phone shows one part of the workspace at a time.
  if (at && /^\.(arr|take)|automation/.test(at) && getLayout() === 'phone') setUi({ pane: 'arrange' });
  if (go) { if (!(await until(() => getCommand(go)))) return null; runCommand(go); }
  if (!at) return null;
  const el = await until(() => visible(at));
  if (!el) return null;
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: prefersCalm() ? 'auto' : 'smooth' });
  el.setAttribute('data-shown', '');
  shown = { el, timer: setTimeout(hide, 6000) };
  // On a touch screen the focus would bring up the keyboard over what is being shown.
  if (!matchMedia('(pointer: coarse)').matches) (el.matches(CAN_FOCUS) ? el : el.querySelector<HTMLElement>(CAN_FOCUS))?.focus({ preventScroll: true });
  return el;
}
