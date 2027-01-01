// Frozen channels. A freeze is a recording of a channel after its effects and before its fader, played in
// place of the channel to save work. It holds only while nothing that shaped it has changed, so every
// edit goes through `thawChanged`, which lets go of the ones that are not true any more.
import { keysOf } from '../audio/mix';
import type { Freeze } from './daw';
import { channelPan, pansStereo, stripOf } from './mixer';
import { channelVolume, hasBand, isBand, type Project } from './project';
import { sectionSig, sectionTicks } from './schema';

const NONE: Record<string, Freeze> = {};
export const isFrozen = (p: Pick<Project, 'freezes'>, id: string) => id in p.freezes;
export const freeze = (p: Project, id: string, f: Freeze): Project => ({ ...p, freezes: { ...p.freezes, [id]: f } });
export function unfreeze(p: Project, ids: Iterable<string>): Project {
  const gone = [...ids].filter((id) => id in p.freezes);
  if (!gone.length) return p;
  return { ...p, freezes: Object.fromEntries(Object.entries(p.freezes).filter(([id]) => !gone.includes(id))) };
}
/** The song as it goes to another device, where the recordings are not. */
export const withoutFreezes = (p: Project): Project => (Object.keys(p.freezes).length ? { ...p, freezes: NONE } : p);

/** What one channel plays, as a list of values that stay the same for as long as the sound does. */
function played(p: Project, id: string): unknown[] {
  const t = p.tracks.find((x) => x.id === id), pb = p.playback, blocks = p.blocks.filter((b) => b.trackId === id), perf = p.performance;
  return [
    // How it is performed, and with which recordings.
    perf?.seed, perf?.song, perf?.channels[id], perf && pb.humanize, ...p.sections.map((s) => perf?.sections[s.id]),
    stripOf(p, id).inserts, stripOf(p, id).trim, stripOf(p, id).invert, t?.kind, t?.instrument, t?.patch, blocks.length ? p.patterns : null, ...blocks, '|', ...p.clips.filter((c) => c.trackId === id), '|',
    ...(isBand(id) ? [...p.sections.map((s) => s.chords), pb.instrument, pb.comp, pb.bass, pb.drumsOn, pb.drums, pb.drumPreset, pb.humanize, ...p.sections.map((s) => s.drums)] : [t?.arp, t?.bend, ...p.sections.map((s) => (s.notes[id]?.length ? s.notes[id] : null)), ...p.sections.map((s) => s.controls?.[id])]),
  ];
}
/** Everything a freeze of this channel depends on. */
function basis(p: Project, id: string): unknown[] {
  const keys = [...keysOf(p, [id])].sort();
  // Muting takes a channel out of a bus. What moves an effect by itself is heard before its fader.
  const muted = (k: string) => {
    const s = stripOf(p, k);
    return [s.output, ...s.sends.map((x) => x.bus)].some((b) => keys.includes(b)) && (isBand(k) ? p.playback.mute[k] : (p.tracks.find((t) => t.id === k) ?? p.buses.find((b) => b.id === k))?.mute);
  };
  return [
    p.bpm, p.tempo, p.playback.swing, ...p.sections.flatMap((s) => [s.id, s.repeat, sectionTicks(s, p.timeSig), sectionSig(p, s).num, sectionSig(p, s).den, sectionSig(p, s).groups?.join()]), p.timeSig.num, p.timeSig.den,
    // A mono recording follows the pan of a mono channel only.
    pansStereo(p, id), ...played(p, id), ...p.automation.filter((l) => l.channel === id && /^(fx|inst):/.test(l.target)),
    // Channels that move its effects, with their way through the buses.
    ...keys.flatMap((k) => ['|', k, p.strips[k], muted(k), channelVolume(p, k), channelPan(p, k), ...p.automation.filter((l) => l.channel === k), ...played(p, k)]),
  ];
}
/** Whether a freeze made of `then` is still true of `now`. */
export function holds(then: Project, now: Project, id: string): boolean {
  if (!hasBand(now, id) && !now.tracks.some((t) => t.id === id)) return false;
  const a = basis(then, id), b = basis(now, id);
  return a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
}

/** `next` without the freezes that the change from `was` made untrue. */
export function thawChanged(was: Project, next: Project): Project {
  if (next.freezes === NONE || was === next) return next;
  return unfreeze(next, Object.keys(next.freezes).filter((id) => next.freezes[id] === was.freezes[id] && !holds(was, next, id)));
}
