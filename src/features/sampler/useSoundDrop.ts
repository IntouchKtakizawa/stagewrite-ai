import { useState, type DragEvent } from 'react';
import { SOUND_DRAG } from './library';

/** What a sound or a file dragged here needs. `on` is true while one is over it. */
export function useSoundDrop(take: (drop: { assetId?: string; files?: File[] }) => void) {
  const [on, setOn] = useState(false);
  const fits = (e: DragEvent) => e.dataTransfer.types.includes(SOUND_DRAG) || e.dataTransfer.types.includes('Files');
  return {
    on,
    drop: {
      onDragOver: (e: DragEvent) => { if (!fits(e)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; setOn(true); },
      onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOn(false); },
      onDrop: (e: DragEvent) => {
        if (!fits(e)) return;
        e.preventDefault(); e.stopPropagation(); setOn(false);
        const assetId = e.dataTransfer.getData(SOUND_DRAG), files = [...e.dataTransfer.files];
        if (assetId) take({ assetId }); else if (files.length) take({ files });
      },
    },
  };
}
