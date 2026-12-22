// Installing a new version. The service worker caches a new build whole and then waits. A page that is
// already running that build lets it start at once; an older page asks the user first.

const ask = (worker: ServiceWorker) => new Promise<string[]>((ok) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = (e: MessageEvent<string[]>) => ok(e.data);
  worker.postMessage('files', [port2]);
});

/** Whether this page was built together with the files a worker has cached. */
export const sameBuild = (entry: string, files: readonly string[]) => files.some((f) => entry.endsWith(f));

/** Calls `onReady` with a function that switches to the new version, when there is one. */
export function watchForUpdates(onReady: (apply: () => void) => void) {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  const sw = navigator.serviceWorker;
  const entry = document.querySelector<HTMLScriptElement>('script[type="module"]')?.src ?? '';

  const waiting = async (worker: ServiceWorker) => {
    if (sameBuild(entry, await ask(worker))) { worker.postMessage('use-now'); return; }
    onReady(() => {
      sw.addEventListener('controllerchange', () => location.reload(), { once: true });
      worker.postMessage('use-now');
    });
  };

  const start = async () => {
    try {
      const reg = await sw.register('./sw.js');
      if (reg.waiting) void waiting(reg.waiting); else reg.active?.postMessage('tidy');
      reg.addEventListener('updatefound', () => {
        const next = reg.installing;
        next?.addEventListener('statechange', () => { if (next.state === 'installed' && reg.waiting) void waiting(next); });
      });
      // An app left open for days should still hear about a new version.
      let checked = Date.now();
      document.addEventListener('visibilitychange', () => {
        if (document.hidden || Date.now() - checked < 3_600_000) return;
        checked = Date.now();
        reg.update().catch(() => { /* offline */ });
      });
    } catch { /* blocked, or a private window: the app works online without it */ }
  };
  if (document.readyState === 'complete') void start(); else window.addEventListener('load', () => { void start(); }, { once: true });
}
