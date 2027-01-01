// The parts of a mix as separate recordings that start together, last equally long and add up to it.
import { EMPTY_STRIP, type ChannelStrip } from '../state/daw';
import type { Project } from '../state/schema';
import { bandName } from '../state/project';
import type { Arrangement } from './arrange';
import { effectOf } from './fx/registry';
import type { ChannelMix } from './master';
import { mixLevels, withKeys } from './mix';

/** tracks: one for every track and band part. buses: one for every bus, and one for whatever reaches the master without one. */
export type StemKind = 'tracks' | 'buses';
export interface Stem {
  /** Channel it is taken from. */
  id: string;
  name: string;
  /** The song wired so that only this part comes out of the master. */
  project: Project;
  mix: Record<string, ChannelMix>;
  /** The bus this one goes into. That bus has it already, so the two are not added together. */
  inside: string | null;
}

const quiet = (m: ChannelMix | undefined): ChannelMix => ({ gain: 0, pan: m?.pan ?? 0, silent: true });

/** Levels at which these channels and the buses they get to are heard, and nothing else. */
function onlyThrough(p: Pick<Project, 'buses' | 'strips'>, keep: ReadonlySet<string>, mix: Record<string, ChannelMix>): Record<string, ChannelMix> {
  const open = throughOf(p, keep);
  return Object.fromEntries(Object.entries(mix).map(([id, m]) => [id, open.has(id) ? m : quiet(m)]));
}
/** These channels, and every bus their sound gets to. */
function throughOf(p: Pick<Project, 'buses' | 'strips'>, from: ReadonlySet<string>): Set<string> {
  const buses = new Set(p.buses.map((b) => b.id)), open = new Set<string>();
  const walk = (id: string) => { if (open.has(id)) return; open.add(id); const s = p.strips[id]; if (s) for (const to of [s.output, ...s.sends.map((x) => x.bus)]) if (buses.has(to)) walk(to); };
  from.forEach(walk);
  return open;
}
/** Every channel that is heard and has something to play. */
export function sourcesOf(p: Project, arr: Pick<Arrangement, 'notes' | 'clips'>, whole = mixLevels(p)): { id: string; name: string }[] {
  const sounding = new Set<string>([...arr.notes.map((n) => n.channel), ...(arr.clips ?? []).map((c) => c.trackId)]);
  return [...p.band.map((id) => ({ id: id as string, name: bandName(p, id) })), ...p.tracks.map(({ id, name }) => ({ id, name }))].filter((c) => sounding.has(c.id) && !whole[c.id]?.silent);
}

/**
 * Levels for a mix of some channels only, such as the song without its voices. It goes through the same buses,
 * sends and master as the whole song. What ducks under a channel that is left out goes on doing so, so that the
 * two halves of a song fit together.
 */
export function partMix(p: Project, keep: ReadonlySet<string>): { mix: Record<string, ChannelMix>; whole: Record<string, ChannelMix> } {
  const whole = mixLevels(p);
  return { mix: withKeys(p, onlyThrough(p, keep, whole), whole), whole };
}

/**
 * What to render for each stem. Every one goes past the master's effects, glue and limiter, because
 * those answer to the whole mix and cannot be shared out; the level of the master stays.
 */
export function stemsOf(p: Project, arr: Pick<Arrangement, 'notes' | 'clips'>, kind: StemKind, effects = true): Stem[] {
  const whole = mixLevels(p), sources = sourcesOf(p, arr, whole);
  const busIds = new Set(p.buses.map((b) => b.id));
  const strip = (id: string): ChannelStrip => p.strips[id] ?? EMPTY_STRIP;
  const outOf = (id: string) => (busIds.has(strip(id).output) ? strip(id).output : 'master');
  const open: Record<string, ChannelStrip> = { ...p.strips };
  if (open.master) open.master = { ...open.master, inserts: [] };
  const base: Project = { ...p, strips: open, master: { ...p.master, style: 'clean' } };
  const only = (keep: ReadonlySet<string>) => onlyThrough(p, keep, whole);

  if (kind === 'tracks') {
    const project = effects ? base : { ...base, strips: Object.fromEntries(Object.entries(open).map(([id, s]) => [id, { ...s, inserts: [], sends: [] }])) };
    return sources.map((c) => ({ id: c.id, name: c.name, project, mix: withKeys(project, only(new Set([c.id])), whole), inside: null }));
  }

  /** Channels whose sound arrives at a bus, straight or through others. */
  const feeding = (bus: string) => {
    const reaches = (id: string, seen: readonly string[]): boolean => !seen.includes(id) && [strip(id).output, ...strip(id).sends.map((x) => x.bus)].some((to) => to === bus || (busIds.has(to) && reaches(to, [...seen, id])));
    return new Set(sources.map((c) => c.id).filter((id) => reaches(id, [])));
  };
  /** Nothing but `id` goes to the master. */
  const alone = (id: string, mix: Record<string, ChannelMix>) => Object.fromEntries(Object.entries(mix).map(([k, m]) => [k, k === id || outOf(k) !== 'master' ? m : { ...m, dry: false }]));
  const out: Stem[] = [];
  for (const b of p.buses) {
    const from = feeding(b.id);
    if (!from.size || whole[b.id]?.silent) continue;
    const inside = outOf(b.id);
    const project = inside === 'master' ? base : { ...base, strips: { ...open, [b.id]: { ...strip(b.id), output: 'master' } } };
    out.push({ id: b.id, name: b.name, project, mix: withKeys(project, alone(b.id, only(from)), whole), inside: inside === 'master' ? null : inside });
  }
  for (const c of sources) if (outOf(c.id) === 'master' && whole[c.id]?.dry !== false) out.push({ id: c.id, name: c.name, project: base, mix: withKeys(base, alone(c.id, only(new Set([c.id]))), whole), inside: null });
  return out;
}

/** Effects of these kinds treat every sound alike, however much of it there is. */
const LINEAR: ReadonlySet<string> = new Set(['Utility', 'EQ and filters', 'Reverb and delay', 'Metering']);
/** Buses on which track stems, rendered one at a time, do not sound as they do together: a compressor there hears less. */
export function busesThatReact(p: Pick<Project, 'buses' | 'strips'>): string[] {
  return p.buses.filter((b) => reacts(p, b.id)).map((b) => b.name);
}
/** An effect that another channel moves does the same to every part, because that channel is always at work. */
const reacts = (p: Pick<Project, 'strips'>, id: string) => !!p.strips[id]?.inserts.some((i) => i.on && !i.side && (i.type === 'dynamiceq' || !LINEAR.has(effectOf(i.type)?.category ?? '')));
/** Why two parts of a song, each mixed by itself, are not the whole song when added together. */
export function partsDiffer(p: Pick<Project, 'buses' | 'strips' | 'master'>, one: ReadonlySet<string>, other: ReadonlySet<string>): { master: boolean; buses: string[] } {
  const a = throughOf(p, one), b = throughOf(p, other);
  return { master: p.master.style === 'classic' || reacts(p, 'master'), buses: p.buses.filter((x) => a.has(x.id) && b.has(x.id) && reacts(p, x.id)).map((x) => x.name) };
}

/** File names that are safe everywhere, in order and never the same twice. */
export function stemNames(stems: readonly Pick<Stem, 'name'>[], song: string, extension = '.wav'): string[] {
  const digits = Math.max(2, String(stems.length).length);
  return stems.map((s, i) => `${String(i + 1).padStart(digits, '0')} ${`${song} - ${s.name}`.normalize('NFKC').replace(/[^\p{L}\p{N} ()&+,'_-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 90)}${extension}`);
}
