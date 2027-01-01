// The song as it is played, where frozen channels are recordings. Exports never come here.
import { newClip, type AudioClip, type Freeze } from '../state/daw';
import { pansStereo } from '../state/mixer';
import type { Project } from '../state/project';
import { renderArrangement, type Arrangement, type Written } from './arrange';
import { kicksOf } from './performance';
import { deskOf, mixLevels, type DeskSpec, type Wired } from './mix';

/** The player tells clips apart by identity, so a freeze is always the same one. */
const clips = new WeakMap<Freeze, AudioClip>();
function clipOf(id: string, f: Freeze): AudioClip {
  let c = clips.get(f);
  if (!c || c.trackId !== id) clips.set(f, c = newClip({ trackId: id, name: 'Frozen', asset: f.asset, start: 0, length: f.seconds }));
  return c;
}

export function thinArrangement(arr: Arrangement, freezes: Project['freezes']): Arrangement {
  const ids = Object.keys(freezes);
  if (!ids.length) return arr;
  return {
    // The bass still plays with the kicks of frozen drums, as it does in an export.
    ...arr, ...(arr.played && { played: { ...arr.played, kicks: [...kicksOf(arr)] } }), frozen: ids, notes: arr.notes.filter((n) => !(n.channel in freezes)), patches: Object.fromEntries(Object.entries(arr.patches ?? {}).filter(([id]) => !(id in freezes))),
    clips: [...ids.map((id) => clipOf(id, freezes[id])), ...(arr.clips ?? []).filter((c) => !(c.trackId in freezes))],
  };
}
export const liveArrangement = (p: Written & Pick<Project, 'freezes'>) => thinArrangement(renderArrangement(p), p.freezes);

type Paths = Wired & Pick<Project, 'freezes'>;
/** The same for the effects and lines of a song. */
export const thin = <T extends Paths>(p: T): T => {
  const ids = Object.keys(p.freezes);
  if (!ids.length) return p;
  return {
    ...p, strips: Object.fromEntries(Object.entries(p.strips).map(([id, s]) => [id, id in p.freezes && (s.inserts.length || s.trim || s.invert) ? { inserts: [], sends: s.sends, output: s.output } : s])),
    automation: p.automation.filter((l) => !(l.channel in p.freezes && /^(fx|inst):/.test(l.target))),
  };
};
export function liveDesk(p: Paths): DeskSpec {
  const spec = deskOf(thin(p));
  // Without its effects a channel must still be panned as it was with them.
  const wide = Object.keys(p.freezes).filter((id) => !spec.stereo.includes(id) && pansStereo(p as Project, id));
  return wide.length ? { ...spec, stereo: [...spec.stereo, ...wide] } : spec;
}
export const liveMix = (p: Project) => mixLevels(thin(p));
