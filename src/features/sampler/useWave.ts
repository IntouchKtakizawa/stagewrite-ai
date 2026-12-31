import { useCallback, useEffect, useState } from 'react';
import { nearestZero, toMono } from '../../audio/analysis';
import { loadAsset, loadPeaks } from '../../audio/clips/buffers';
import type { Wave } from '../../audio/clips/drawWave';
import { engine } from '../../audio/engine';
import { getAsset, type AssetInfo, type Peaks } from '../../state/assets';
import type { SoundRef } from '../../state/daw';

export interface SoundOnScreen {
  state: 'loading' | 'ready' | 'missing';
  info: AssetInfo | null;
  wave: Wave | null;
  /** The decoded sound. It arrives after the waveform. */
  buffer: AudioBuffer | null;
}
const LOADING: SoundOnScreen = { state: 'loading', info: null, wave: null, buffer: null };
export const assetIn = (sound: SoundRef | undefined) => (sound?.startsWith('asset:') ? sound.slice(6) : null);

/** How many samples the peaks were made from. A file at an unusual rate is decoded at 48 kHz instead. */
export function samplesBehind(p: Peaks, info: Pick<AssetInfo, 'seconds' | 'sampleRate'>): number {
  const steps = (p.channels[0]?.length ?? 0) / 2;
  return [info.sampleRate, 48000].map((r) => info.seconds * r).find((n) => Math.abs(n / p.per - steps) < 2) ?? steps * p.per;
}

/** A sound with its waveform, for an editor. */
export function useWave(id: string | null): SoundOnScreen {
  const [got, setGot] = useState<{ id: string | null; sound: SoundOnScreen }>({ id: null, sound: LOADING });
  useEffect(() => {
    if (!id) return;
    let gone = false;
    void (async () => {
      const [info, peaks] = await Promise.all([getAsset(id), loadPeaks(id)]).catch(() => [undefined, null] as const);
      if (gone) return;
      if (!info || !peaks) { setGot({ id, sound: { ...LOADING, state: 'missing', info: info ?? null } }); return; }
      const wave: Wave = { peaks, samples: samplesBehind(peaks, info) };
      setGot({ id, sound: { state: 'ready', info, wave, buffer: null } });
      const buffer = await loadAsset(id, engine.ensure().sampleRate).catch(() => null);
      if (!gone && buffer) setGot({ id, sound: { state: 'ready', info, wave: { ...wave, buffer }, buffer } });
    })();
    return () => { gone = true; };
  }, [id]);
  return got.id === id ? got.sound : LOADING;
}

/** Move a place to where the wave crosses zero, up to five milliseconds away. */
export function useSnap(buffer: AudioBuffer | null, on: boolean) {
  return useCallback((share: number) => {
    if (!buffer || !on || share <= 0 || share >= 1) return share;
    const reach = Math.round(buffer.sampleRate * 0.005), at = Math.round(share * buffer.length), from = Math.max(0, at - reach - 2);
    const near = toMono(Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c).subarray(from, at + reach + 2)));
    return (from + nearestZero(near, at - from, reach)) / buffer.length;
  }, [buffer, on]);
}
