// What the one button does about dropouts.
import { engine } from '../../audio/engine';
import { setQuality, type Quality } from '../../audio/quality';
import { runBounce } from '../../features/mixer/bounceJob';
import { stopPreview } from '../../features/sampler/preview';
import type { Freeze } from '../../state/daw';
import { freeze, holds, isFrozen } from '../../state/freeze';
import { channelName } from '../../state/mixer';
import type { ProjectApi } from '../../state/project';
import { arm, disarm, getRecording } from '../recording';
import type { ToastFn } from '../studio';

export const recordingNow = () => { const { status } = getRecording(); return status === 'recording' || status === 'saving'; };

/** Play with another quality from now on. The output is opened again for it, so playback stops. False while recording. */
export function changeQuality(patch: Partial<Quality>): boolean {
  if (recordingNow()) return false;
  setQuality(patch);
  // An open input belongs to the output that is closed here. It is let go of first and opened again after.
  const armed = getRecording().arms.map((a) => a.id);
  disarm();
  stopPreview();
  engine.reopen();
  void (async () => { for (const [i, id] of armed.entries()) await arm(id, { add: i > 0 }); })();
  return true;
}

/** Freeze these channels, one after the other, as one step to undo. */
export async function freezeSeveral(api: ProjectApi, ids: readonly string[], toast: ToastFn): Promise<boolean> {
  const was = api.current(), made = new Map<string, Freeze>(), failed: string[] = [];
  const names = (list: Iterable<string>) => [...list].map((id) => channelName(was, id)).join(', ');
  const { renderFreeze } = await import('../../features/mixer/freeze');
  const done = await runBounce(names(ids), async (signal, onProgress) => {
    for (const [i, id] of ids.entries()) {
      try { made.set(id, await renderFreeze(was, id, { signal, onProgress: (x) => onProgress((i + x) / ids.length) })); }
      catch (e) { if (signal.aborted) throw e; failed.push(id); }
    }
    return true;
  });
  // Cancelled: what was finished is let go of too, so that nothing happens by halves.
  if (!done) return false;
  const now = api.current();
  if (now.id !== was.id) { toast(`"${was.name}" is not open any more, so nothing was frozen.`); return false; }
  const good = [...made.keys()].filter((id) => !isFrozen(now, id) && holds(was, now, id));
  if (good.length) api.update((prev) => good.reduce((p, id) => freeze(p, id, made.get(id)!), prev));
  const not = ids.filter((id) => !good.includes(id));
  toast([good.length && `Froze ${names(good)}. Exports still use the originals, and Undo brings them back.`, not.length && `${names(not)} could not be frozen: ${failed.length ? 'there was nothing to freeze, or it could not be worked out' : 'the song was changed meanwhile'}.`].filter(Boolean).join(' '));
  return good.length > 0;
}
