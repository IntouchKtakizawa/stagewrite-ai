import { useEffect, useRef, useState, type DragEvent } from 'react';
import { useStudio } from '../../app/studio';
import { engine } from '../../audio/engine';
import { LOOP_DRAG, starterOf } from '../../audio/loops/starter';
import { refreshLibrary, SOUND_DRAG } from './library';
import { sameSong } from './place';
import { starterAsset } from './starterSounds';

/** What a sound or a file dragged here needs. `on` is true while one is over it. */
export function useSoundDrop(take: (drop: { assetId?: string; files?: File[] }) => void, filesOnly = false) {
  const [on, setOn] = useState(false), studio = useStudio(), latest = useRef(take);
  useEffect(() => { latest.current = take; });
  /** What comes with StageWrite becomes a sound of the user first, in the tempo and key of the song. */
  const fetched = async (id: string) => {
    const l = starterOf(id), p = studio.api.current();
    if (!l) { studio.toast('This sound is not known here.'); return; }
    try {
      const { id: assetId } = await starterAsset(l, p, engine.tick);
      await refreshLibrary();
      if (sameSong(studio, p.id)) latest.current({ assetId });
    } catch { studio.toast(`“${l.name}” could not be made. There may be no room left on this device.`, undefined, true); }
  };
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
        if (assetId.startsWith(LOOP_DRAG)) { if (!filesOnly) void fetched(assetId); } else if (assetId) take({ assetId }); else if (files.length) take({ files });
      },
    },
  };
}
