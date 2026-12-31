// What a song needs that is not on this device, and putting another file in its place.
import { effectOf } from '../../audio/fx/registry';
import { getAsset, missingAssets } from '../../state/assets';
import { assetsOf, type AudioClip, type Insert, type Patch } from '../../state/daw';
import { withoutFreezes } from '../../state/freeze';
import { channelName } from '../../state/mixer';
import type { Project } from '../../state/schema';

export interface MissingFile {
  id: string;
  /** What the song calls it. */
  name: string;
  /** Where it is used, in plain words. */
  where: string[];
}
export interface MissingEffect { type: string; name: string; where: string[] }
export interface Missing { files: MissingFile[]; effects: MissingEffect[] }
export const NOTHING_MISSING: Missing = { files: [], effects: [] };

const REF = 'asset:';
const soundsOf = (patch: Patch | null | undefined) => (patch?.type === 'sampler' ? [{ sound: patch.sound, name: patch.name }] : patch?.type === 'pads' ? patch.pads : patch?.type === 'zones' ? patch.zones.map((z) => ({ sound: z.sound, name: patch.name })) : []);

/** Where a song uses a file, and the name it has there. */
export function usesOf(p: Project, id: string): { name: string; where: string[] } {
  const names: string[] = [], where = new Set<string>();
  for (const c of p.clips) if (c.asset === id) { names.push(c.name); where.add(channelName(p, c.trackId)); }
  for (const t of p.tracks) for (const s of soundsOf(t.patch)) if (s.sound === REF + id) { names.push(s.name); where.add(t.name); }
  for (const [channel, s] of Object.entries(p.strips)) for (const i of s.inserts) if (i.asset === id) { names.push(`File of ${effectOf(i.type)?.name ?? 'an effect'}`); where.add(channelName(p, channel)); }
  return { name: names[0] ?? 'Audio file', where: [...where] };
}

/** Effects of a song that this version or device does not have. */
export function missingEffects(p: Project): MissingEffect[] {
  const out = new Map<string, MissingEffect>();
  for (const [channel, s] of Object.entries(p.strips)) for (const i of s.inserts) if (!effectOf(i.type)) {
    const known = out.get(i.type) ?? { type: i.type, name: nameOfPlugin(i), where: [] };
    const at = channelName(p, channel);
    if (!known.where.includes(at)) known.where.push(at);
    out.set(i.type, known);
  }
  return [...out.values()];
}
/** Hosted plugins put their name in their state. Otherwise the id has to do. */
function nameOfPlugin(i: Insert): string {
  const name = (i.state as { name?: unknown } | undefined)?.name;
  return typeof name === 'string' && name.trim() ? name.slice(0, 60) : i.type;
}

export async function findMissing(p: Project): Promise<Missing> {
  // A frozen channel whose recording is gone plays its original again, so nothing is missing.
  const needed = assetsOf(withoutFreezes(p)), effects = missingEffects(p);
  if (!needed.size) return effects.length ? { files: [], effects } : NOTHING_MISSING;
  const files = await Promise.all((await missingAssets(needed)).map(async (id) => {
    // The entry may outlive the contents, and knows the name of the file itself.
    const { name, where } = usesOf(p, id), info = await getAsset(id).catch(() => undefined);
    return { id, name: info?.name ?? name, where };
  }));
  return { files, effects };
}

/** How many files each version of a song lacks, for those that lack any. */
export async function lackingSounds(versions: readonly { id: string; project: Project }[]): Promise<Map<string, number>> {
  const needs = versions.map((v) => ({ id: v.id, files: [...assetsOf(withoutFreezes(v.project))] }));
  const gone = new Set(await missingAssets(new Set(needs.flatMap((n) => n.files))));
  return new Map(needs.map((n): [string, number] => [n.id, n.files.filter((f) => gone.has(f)).length]).filter(([, n]) => n > 0));
}

/** The same song with `from` replaced by `to` wherever it is used. The song itself when it is not used at all. */
export function relinkAsset(p: Project, from: string, to: string): Project { return relinkAssets(p, new Map([[from, to]])); }

/** Replace several files at once, so that two that change places are not mixed up. */
export function relinkAssets(p: Project, map: ReadonlyMap<string, string>): Project {
  const changed = (id: string | undefined) => id !== undefined && map.has(id) && map.get(id) !== id;
  const ref = (s: string) => (s.startsWith(REF) && changed(s.slice(REF.length)) ? REF + map.get(s.slice(REF.length))! : s);
  let touched = false;
  /** Keep the old list when nothing in it changed, so the song stays the same object too. */
  const each = <T,>(items: T[], fn: (x: T) => T): T[] => { let own = false; const next = items.map((x) => { const y = fn(x); if (y !== x) own = true; return y; }); if (own) touched = true; return own ? next : items; };
  const clips = each(p.clips, (c: AudioClip) => (changed(c.asset) ? { ...c, asset: map.get(c.asset)! } : c));
  const tracks = each(p.tracks, (t) => {
    const patch = t.patch;
    if (patch?.type === 'sampler' && ref(patch.sound) !== patch.sound) return { ...t, patch: { ...patch, sound: ref(patch.sound) } };
    if (patch?.type === 'pads' && patch.pads.some((x) => ref(x.sound) !== x.sound)) return { ...t, patch: { ...patch, pads: patch.pads.map((x) => ({ ...x, sound: ref(x.sound) })) } };
    if (patch?.type === 'zones' && patch.zones.some((x) => ref(x.sound) !== x.sound)) return { ...t, patch: { ...patch, zones: patch.zones.map((x) => ({ ...x, sound: ref(x.sound) })) } };
    return t;
  });
  const strips = Object.fromEntries(Object.entries(p.strips).map(([id, s]) => {
    const inserts = each(s.inserts, (i) => (changed(i.asset) ? { ...i, asset: map.get(i.asset!)! } : i));
    return [id, inserts === s.inserts ? s : { ...s, inserts }];
  }));
  return touched ? { ...p, clips, tracks, strips } : p;
}

/** Clips that would run past the end of a shorter file. They are kept, and are silent there. */
export function clipsTooLong(p: Project, asset: string, seconds: number): number {
  return p.clips.filter((c) => c.asset === asset && !c.loopLength && c.offset + c.length > seconds * c.stretch + 0.05).length;
}
