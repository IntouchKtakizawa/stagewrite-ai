import { BAND_CHANNELS, type Project } from '../state/schema';
import type { ChannelMix } from './engine';

/** Final channel levels with mute and solo applied. Any solo silences everything that is not soloed. */
export function mixLevels(p: Pick<Project, 'tracks' | 'playback'>): Record<string, ChannelMix> {
  const { mix, mute, solo } = p.playback;
  const anySolo = p.tracks.some((t) => t.solo) || BAND_CHANNELS.some((c) => solo[c]);
  const level = (gain: number, muted: boolean, soloed: boolean) => (muted || (anySolo && !soloed) ? 0 : gain);
  return {
    ...Object.fromEntries(BAND_CHANNELS.map((c) => [c, { gain: level(mix[c], mute[c], solo[c]), pan: 0 }])),
    click: { gain: mix.click, pan: 0 },
    preview: { gain: 0.8, pan: 0 },
    ...Object.fromEntries(p.tracks.map((t) => [t.id, { gain: level(t.volume, t.mute, t.solo), pan: t.pan }])),
  };
}
