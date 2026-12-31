import { useEffect, useState, type DragEvent, type RefObject } from 'react';
import type { TimeSignature } from '../../music/timing';
import type { Channel } from '../band/channels';
import { SOUND_DRAG } from '../sampler/library';
import { snapUnit } from './layout';

interface Args { scroller: RefObject<HTMLDivElement | null>; headW: number; rowH: number; ppt: number; zoom: number; ts: TimeSignature; channels: readonly Channel[]; onPlace: (files: File[], tick: number, trackId: string | null) => void ; onSound: (assetId: string, tick: number, trackId: string | null) => void }
const hasFiles = (e: { dataTransfer: DataTransfer | null }) => !!e.dataTransfer?.types.includes('Files');
const fits = (e: DragEvent) => hasFiles(e) || e.dataTransfer.types.includes(SOUND_DRAG);

/** Files, and sounds from My Sounds, dropped on the timeline land where they are let go: on an audio track, or on new tracks of their own. */
export function useFileDrop({ scroller, headW, rowH, ppt, zoom, ts, channels, onPlace, onSound }: Args) {
  const [over, setOver] = useState<{ track: Channel | null } | null>(null);
  // A file that misses the timeline would otherwise replace the app with itself.
  useEffect(() => {
    const block = (e: globalThis.DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    window.addEventListener('dragover', block);
    window.addEventListener('drop', block);
    return () => { window.removeEventListener('dragover', block); window.removeEventListener('drop', block); };
  }, []);
  const target = (e: DragEvent) => {
    const el = scroller.current!, r = el.getBoundingClientRect(), lanes = el.querySelector('.arr-lanes')!.getBoundingClientRect();
    const unit = snapUnit(ts, zoom), x = e.clientX < r.left + headW ? 0 : e.clientX - lanes.left;
    const c = channels[Math.floor((e.clientY - lanes.top) / rowH)];
    return { tick: Math.max(0, Math.round(x / ppt / unit) * unit), track: c?.kind === 'audio' ? c : null };
  };
  const handlers = {
    onDragOver: (e: DragEvent) => {
      if (!fits(e)) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'copy';
      const { track } = target(e);
      setOver((o) => (o && o.track?.id === track?.id ? o : { track }));
    },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null); },
    onDrop: (e: DragEvent) => {
      if (!fits(e)) return;
      e.preventDefault(); setOver(null);
      const { tick, track } = target(e), files = [...e.dataTransfer.files];
      const sound = e.dataTransfer.getData(SOUND_DRAG);
      if (sound) onSound(sound, tick, track?.id ?? null); else if (files.length) onPlace(files, tick, track?.id ?? null);
    },
  };
  return { over: !!over, track: over?.track?.name ?? null, handlers };
}
