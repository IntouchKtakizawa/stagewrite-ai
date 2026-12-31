import { useEffect, useState } from 'react';
import { loadBuffer, shapeName, type Shape } from '../../audio/clips/buffers';
import type { Wave } from '../../audio/clips/drawWave';
import { makePeaks } from '../../audio/clips/peaks';
import { engine } from '../../audio/engine';

export interface Shaped { state: 'loading' | 'ready' | 'missing' | 'broken'; buffer: AudioBuffer | null; wave: Wave | null; /** A newer version of this sound is being made. The one here is the last that was finished. */ working: boolean }
const NONE: Omit<Shaped, 'working'> = { state: 'loading', buffer: null, wave: null };

/** The sound of a clip as it is heard: turned round, stretched and tuned. */
export function useShaped(c: Shape): Shaped {
  const { asset, reverse, mono, stretch, pitch, warp, tune, character, formants, dips } = c, key = shapeName(c);
  const [got, setGot] = useState<{ key: string; asset: string; sound: Omit<Shaped, 'working'> }>({ key: '', asset: '', sound: NONE });
  useEffect(() => {
    let gone = false;
    const done = (sound: Omit<Shaped, 'working'>) => { if (!gone) setGot({ key, asset, sound }); };
    // Turning a dial asks for many versions. Only the one it stops at is made.
    const wait = setTimeout(() => {
      loadBuffer({ asset, reverse, mono, stretch, pitch, warp, tune, character, formants, dips }, engine.ensure().sampleRate).then((buffer) => {
        if (!buffer) { done({ ...NONE, state: 'missing' }); return; }
        if (gone) return;
        const peaks = makePeaks(Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)));
        done({ state: 'ready', buffer, wave: { peaks, samples: buffer.length, buffer } });
      }, () => done({ ...NONE, state: 'broken' }));
    }, 120);
    return () => { gone = true; clearTimeout(wait); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return got.asset === asset ? { ...got.sound, working: got.key !== key } : { ...NONE, working: true };
}
