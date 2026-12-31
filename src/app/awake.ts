// Keeps the screen on, because a phone that goes to sleep in the middle of a take ends it.
let wanted = false, held: WakeLockSentinel | null = null, asking = false;

async function ask() {
  if (!wanted || held || asking || !('wakeLock' in navigator) || document.hidden) return;
  asking = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    // It may have been asked for while the recording was still going, and be given only after it.
    if (!wanted) void lock.release().catch(() => { /* let go of already */ });
    else { held = lock; lock.addEventListener('release', () => { if (held === lock) held = null; }); }
  } catch { /* refused, as with an empty battery. The take goes on */ }
  asking = false;
}
export function keepAwake(on: boolean) {
  if (on === wanted) return;
  wanted = on;
  if (on) { document.addEventListener('visibilitychange', back); void ask(); return; }
  document.removeEventListener('visibilitychange', back);
  void held?.release().catch(() => { /* let go of already */ });
  held = null;
}
/** The browser lets go of it whenever the page is hidden. */
const back = () => { void ask(); };
