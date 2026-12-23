import { useEffect, useState, type ComponentType } from 'react';

export type Part<P extends object> = ComponentType<P> & { preload: () => Promise<void> };

/**
 * A piece of the app that is downloaded when it is needed. Unlike React.lazy it draws at once, with
 * no loading flash, when it has already arrived, and a failed download is not a crash.
 */
export function part<P extends object>(load: () => Promise<ComponentType<P>>): Part<P> {
  let ready: ComponentType<P> | null = null;
  let job: Promise<ComponentType<P>> | null = null;
  const fetchPart = () => (job ??= load().then((c) => (ready = c), (e: unknown) => { job = null; throw e; }));

  function Loaded(props: P) {
    const [View, setView] = useState<ComponentType<P> | null>(() => ready);
    const [failed, setFailed] = useState(false);
    useEffect(() => {
      if (View) return;
      let on = true;
      fetchPart().then((c) => { if (on) setView(() => c); }, () => { if (on) setFailed(true); });
      return () => { on = false; };
    }, [View]);
    if (View) return <View {...props} />;
    if (failed) return (
      <div className="pane-loading" role="alert">
        <p>This part of StageWrite could not be downloaded. Check your connection.</p>
        <button type="button" className="btn" onClick={() => location.reload()}>Reload</button>
      </div>
    );
    return <div className="pane-loading waiting" role="status">Loading</div>;
  }
  return Object.assign(Loaded, { preload: () => fetchPart().then(() => undefined, () => undefined) });
}
