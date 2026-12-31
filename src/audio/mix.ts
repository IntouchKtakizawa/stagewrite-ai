import { BAND_CHANNELS, type Project } from '../state/schema';
import type { AutomationLane, Bus, ChannelStrip, MasterSettings } from '../state/daw';
import type { ChannelMix } from './master';

type Parts = Pick<Project, 'tracks' | 'playback'> & Partial<Pick<Project, 'buses' | 'strips' | 'automation'>>;

/**
 * Final channel levels with mute and solo applied. Any solo silences everything that is not soloed,
 * except what the soloed channels need to be heard: the buses they go through, and the channels that
 * feed a soloed bus.
 */
export function mixLevels(p: Parts): Record<string, ChannelMix> {
  const { mix, mute, solo } = p.playback;
  const { buses = [], strips = {}, automation = [] } = p;
  const soloed = new Set([...p.tracks.filter((t) => t.solo).map((t) => t.id), ...BAND_CHANNELS.filter((c) => solo[c]), ...buses.filter((b) => b.solo).map((b) => b.id)]);
  const busIds = new Set(buses.map((b) => b.id));
  const heard = new Set(soloed), sending = new Set<string>();
  if (soloed.size && buses.length) {
    const down = (id: string) => { const s = strips[id]; if (s) for (const to of [s.output, ...s.sends.map((x) => x.bus)]) if (busIds.has(to) && !heard.has(to)) { heard.add(to); down(to); } };
    [...soloed].forEach(down);
    const soloBuses = [...soloed].filter((id) => busIds.has(id));
    const reaches = (id: string, seen = new Set<string>()): 'out' | 'send' | null => {
      const s = strips[id];
      if (!s || seen.has(id)) return null;
      seen.add(id);
      if (soloBuses.includes(s.output) || (busIds.has(s.output) && reaches(s.output, seen) === 'out')) return 'out';
      return s.sends.some((x) => soloBuses.includes(x.bus)) ? 'send' : null;
    };
    for (const id of [...p.tracks.map((t) => t.id), ...BAND_CHANNELS, ...busIds]) if (!heard.has(id)) { const r = reaches(id); if (r === 'out') heard.add(id); else if (r === 'send') sending.add(id); }
  }
  const lanes = new Set(automation.filter((l) => l.on && l.points.length).map((l) => `${l.channel} ${l.target}`));
  const channel = (id: string, volume: number, pan: number, muted: boolean): ChannelMix => {
    const silent = muted || (soloed.size > 0 && !heard.has(id) && !sending.has(id));
    // A channel whose level is automated is only switched on and off here; the line sets its level.
    const out: ChannelMix = { gain: silent ? 0 : lanes.has(`${id} volume`) ? 1 : volume, pan };
    if (silent) out.silent = true;
    if (!silent && sending.has(id)) out.dry = false;
    return out;
  };
  return {
    ...Object.fromEntries(BAND_CHANNELS.map((c) => [c, channel(c, mix[c], 0, mute[c])])),
    click: { gain: mix.click, pan: 0 },
    preview: { gain: 0.8, pan: 0 },
    ...Object.fromEntries(p.tracks.map((t) => [t.id, channel(t.id, t.volume, t.pan, t.mute)])),
    ...Object.fromEntries(buses.map((b) => [b.id, channel(b.id, b.volume, b.pan, b.mute)])),
  };
}

/** Everything about a song that shapes how its channels are wired, apart from their levels. */
export interface DeskSpec {
  strips: Record<string, ChannelStrip>;
  buses: readonly Bus[];
  master: MasterSettings;
  lanes: readonly AutomationLane[];
  /** Channels that carry stereo sound of the user rather than the built-in voices. */
  stereo: readonly string[];
}
export const deskOf = (p: Pick<Project, 'tracks' | 'strips' | 'buses' | 'master' | 'automation'>): DeskSpec => ({
  strips: p.strips, buses: p.buses, master: p.master, lanes: p.automation, stereo: p.tracks.filter((t) => t.kind !== 'instrument' || t.patch).map((t) => t.id),
});
