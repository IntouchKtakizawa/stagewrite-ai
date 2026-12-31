// The parts of a mix as separate recordings that start together, last equally long and add up to it.
import { EMPTY_STRIP, type ChannelStrip } from '../state/daw';
import { BAND_CHANNELS, type Project } from '../state/schema';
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

const BAND_NAMES = { chords: 'Chords', bass: 'Bass', drums: 'Drums' };
const quiet = (m: ChannelMix | undefined): ChannelMix => ({ gain: 0, pan: m?.pan ?? 0, silent: true });

/**
 * What to render for each stem. Every one goes past the master's effects, glue and limiter, because
 * those answer to the whole mix and cannot be shared out; the level of the master stays.
 */
export function stemsOf(p: Project, arr: Pick<Arrangement, 'notes' | 'clips'>, kind: StemKind, effects = true): Stem[] {
  const whole = mixLevels(p), sounding = new Set<string>([...arr.notes.map((n) => n.channel), ...(arr.clips ?? []).map((c) => c.trackId)]);
  const sources = [...BAND_CHANNELS.map((id) => ({ id: id as string, name: BAND_NAMES[id] })), ...p.tracks]
    .filter((c) => sounding.has(c.id) && !whole[c.id]?.silent);
  const busIds = new Set(p.buses.map((b) => b.id));
  const strip = (id: string): ChannelStrip => p.strips[id] ?? EMPTY_STRIP;
  const outOf = (id: string) => (busIds.has(strip(id).output) ? strip(id).output : 'master');
  const open: Record<string, ChannelStrip> = { ...p.strips };
  if (open.master) open.master = { ...open.master, inserts: [] };
  const base: Project = { ...p, strips: open, master: { ...p.master, style: 'clean' } };
  /** These channels and the buses they get to. */
  const only = (keep: ReadonlySet<string>, mix = whole) => {
    const open = new Set<string>(), walk = (id: string) => { if (open.has(id)) return; open.add(id); for (const to of [strip(id).output, ...strip(id).sends.map((x) => x.bus)]) if (busIds.has(to)) walk(to); };
    keep.forEach(walk);
    return Object.fromEntries(Object.entries(mix).map(([id, m]) => [id, open.has(id) ? m : quiet(m)]));
  };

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
const LINEAR: ReadonlySet<string> = new Set(['Utility', 'EQ and filters', 'Reverb and delay']);
/** Buses on which track stems, rendered one at a time, do not sound as they do together: a compressor there hears less. */
export function busesThatReact(p: Pick<Project, 'buses' | 'strips'>): string[] {
  return p.buses.filter((b) => p.strips[b.id]?.inserts.some((i) => i.on && !LINEAR.has(effectOf(i.type)?.category ?? ''))).map((b) => b.name);
}

/** File names that are safe everywhere, in order and never the same twice. */
export function stemNames(stems: readonly Stem[], song: string): string[] {
  const digits = Math.max(2, String(stems.length).length);
  return stems.map((s, i) => `${String(i + 1).padStart(digits, '0')} ${`${song} - ${s.name}`.normalize('NFKC').replace(/[^\p{L}\p{N} ()&+,'_-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 90)}.wav`);
}
