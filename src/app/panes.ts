// Going from one part of the window to the next with a key, so that nobody has to press Tab through all of them.

const PANES = ['.pane-arrange', '.pane-editor:not(.pane-side)', '.pane-side', '.pane-inspector', '.pane-browser', '.transport'];
/** Where the work of a part happens. Without one of these, its first control is taken. */
const WORK = '.arr-lanes, .pr-scroll, .score-scroll';
const REACHED = 'button, select, textarea, input, a[href], [tabindex="0"]';

const visible = (el: HTMLElement) => el.getClientRects().length > 0;
const usable = (el: HTMLElement) => el.tabIndex >= 0 && !el.matches(':disabled') && visible(el);
function enter(pane: Element): boolean {
  const body = pane.querySelector('.editor-body') ?? pane;
  const to = [...body.querySelectorAll<HTMLElement>(WORK)].find(visible) ?? [...body.querySelectorAll<HTMLElement>(REACHED)].find(usable);
  to?.focus();
  return !!to;
}

/** The next part of the window that is open, or the one before. From outside all of them that is the timeline. */
export function nextPane(by: 1 | -1) {
  const there = PANES.flatMap((s) => { const el = document.querySelector<HTMLElement>(s); return el && visible(el) ? [el] : []; }), at = there.findIndex((el) => el.contains(document.activeElement));
  for (let i = 1; i <= there.length; i++) if (enter(there[at < 0 ? i - 1 : (at + by * i + there.length * i) % there.length])) return;
}

/** Into the editor that was just asked for, as soon as it is there. A focus that went elsewhere meanwhile stays. */
export function enterEditor() {
  const from = document.activeElement, end = performance.now() + 2000;
  const look = () => {
    const pane = document.querySelector('.pane-editor:not(.pane-side)');
    if (document.activeElement !== from || (pane && enter(pane)) || performance.now() > end) return;
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}
