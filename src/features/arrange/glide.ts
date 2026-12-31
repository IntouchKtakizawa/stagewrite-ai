// The playhead while the song plays. The browser moves it by itself between two corrections: a line that is
// put in a new place for every frame makes the browser sort all layers of the page each time, and stands
// still whenever the page is busy.

/** How far ahead the browser may move the line alone, in milliseconds. */
const AHEAD = 2000;
/** Off by less than this many pixels, or milliseconds, is left alone. */
const PIXELS = 1.5, LATE = 25;

export interface Run { x: number; speed: number; at: number }
/** Whether a line set off at `run.x` with `run.speed` pixels in a millisecond is still where it should be. */
export function onCourse(run: Run | null, x: number, speed: number, now: number): boolean {
  if (!run || !speed || now - run.at > AHEAD - 500 || Math.abs(speed - run.speed) > run.speed * 0.02) return false;
  return Math.abs(run.x + run.speed * (now - run.at) - x) <= Math.max(PIXELS, speed * LATE);
}

/** Moves an element to `x`, and on from there with `speed` pixels in a millisecond. 0 stands still. */
export function glider() {
  let run: Run | null = null, moving: Animation | null = null, of: HTMLElement | null = null;
  return (el: HTMLElement, x: number, speed: number) => {
    const now = performance.now();
    if (el === of && onCourse(run, x, speed, now)) return;
    moving?.cancel();
    moving = run = null; of = el;
    el.style.transform = `translateX(${x}px)`;
    if (!speed) return;
    run = { x, speed, at: now };
    // Held at its end, so that a page that is busy for longer does not see the line jump back.
    moving = el.animate([{ transform: `translateX(${x}px)` }, { transform: `translateX(${x + speed * AHEAD}px)` }], { duration: AHEAD, fill: 'forwards' });
    // From now on, not from when the browser finds the time to begin.
    moving.startTime = document.timeline.currentTime;
  };
}
