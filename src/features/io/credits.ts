// Whose recordings are in a song, as far as the app can know. The facts about the recordings that come with the
// app are those of SAMPLE-LICENSES.md: change both together. It says what a licence asks for the recordings, and
// never what somebody has to do with a finished song.
import type { Arrangement } from '../../audio/arrange';
import { effectOf } from '../../audio/fx/registry';
import { zonesFor } from '../../audio/instruments/zones';
import { originOf } from '../../audio/instruments/origins';
import { getSet } from '../../audio/instruments/sets';
import { infoOf } from '../../audio/library/catalogue';
import { LICENCE_NAMES, mustCredit } from '../../audio/library/facts';
import type { LibraryInfo } from '../../audio/library/types';
import type { ChannelMix } from '../../audio/master';
import { mixLevels } from '../../audio/mix';
import { pathsFor } from '../../audio/samples';
import type { AssetInfo } from '../../state/assets';
import type { Patch, SoundRef } from '../../state/daw';
import type { Project } from '../../state/schema';

/** A file of the user that an export plays. */
export interface Use { asset: string; /** Of the region, instrument or effect that plays it. */ name: string; kind: 'region' | 'instrument' | 'effect' }
type OldId = 'fluid' | 'dwsd' | 'rhodes' | 'cc0';
export interface Bundled { id: OldId | `lib-${string}`; /** What of it is heard. */ parts: string[]; about: string; /** Ready to copy. None where none is asked for. */ line: string | null }
export interface Credits {
  bundled: Bundled[];
  /** Files and instruments that came from outside, each once. Nothing says under which licence. */
  imported: string[];
  /** Mixed down in the app from sounds that are no longer known. */
  bounced: string[];
  /** Recorded in the app. */
  recorded: string[];
}

type Infos = ReadonlyMap<string, Pick<AssetInfo, 'name' | 'source'>>;
type Parts = Pick<Arrangement, 'notes' | 'clips' | 'patches'>;

/** Channels whose sound reaches the file, and with `keys` those that only move an effect, whose files are needed too. */
function playing(p: Project, mix: Record<string, ChannelMix>, keys = false): (id: string) => boolean {
  return (id) => { const m = mix[id]; return !m || (m.key && keys) || (!m.silent && !m.only && (m.gain > 0 || !!p.strips[id]?.sends.some((s) => s.pre))); };
}

/** Sounds of a patch that these notes play. */
function refsPlayed(patch: Patch, notes: readonly { pitch: number; vel: number }[]): SoundRef[] {
  if (patch.type === 'sampler') return [patch.sound];
  if (patch.type === 'pads') { const struck = new Set(notes.map((n) => n.pitch)); return patch.pads.filter((x) => struck.has(x.note) && !x.mute).map((x) => x.sound); }
  return patch.type === 'zones' ? notes.flatMap((n) => zonesFor(patch, n.pitch, n.vel).map((z) => z.sound)) : [];
}
function byChannel(arr: Parts, on: (id: string) => boolean) {
  const out = new Map<string, { pitch: number; vel: number }[]>(), patches = arr.patches ?? {};
  for (const n of arr.notes) if (patches[n.channel] && on(n.channel)) { const list = out.get(n.channel); if (list) list.push(n); else out.set(n.channel, [n]); }
  return [...out].map(([id, notes]) => ({ patch: patches[id], refs: [...new Set(refsPlayed(patches[id], notes))] }));
}

/** Files of the user that an export at these levels needs. */
export function usesOf(p: Project, arr: Parts, mix: Record<string, ChannelMix> = mixLevels(p), keys = true): Use[] {
  const on = playing(p, mix, keys), found = new Map<string, Use>(), add = (u: Use) => { const key = `${u.kind} ${u.asset}`; if (!found.has(key)) found.set(key, u); };
  const sounding = new Set([...arr.notes.map((n) => n.channel), ...(arr.clips ?? []).map((c) => c.trackId)]);
  for (const c of arr.clips ?? []) if (on(c.trackId)) add({ asset: c.asset, name: c.name, kind: 'region' });
  for (const { patch, refs } of byChannel(arr, on)) for (const r of refs) if (r.startsWith('asset:')) add({ asset: r.slice(6), name: patch.name || 'Instrument', kind: 'instrument' });
  const bus = new Set(['master', ...p.buses.map((b) => b.id)]);
  for (const [id, s] of Object.entries(p.strips)) if ((bus.has(id) || sounding.has(id)) && on(id)) for (const i of s.inserts) if (i.on && i.asset) add({ asset: i.asset, name: effectOf(i.type)?.name ?? 'Effect', kind: 'effect' });
  return [...found.values()];
}

const DWSD = /^drums\/(kick|snare|hatClosed)/;
const partOf = (path: string) => (path.startsWith('piano/') ? 'piano' : path.startsWith('bass/') ? 'electric bass' : path.startsWith('guitar/') ? 'guitars' : path.startsWith('ukulele/') ? 'ukulele' : DWSD.test(path) ? 'kick, snare and closed hi-hat' : 'cymbals, toms and open hi-hat');
const ABOUT: Record<OldId, Pick<Bundled, 'about' | 'line'>> = {
  fluid: {
    about: 'Notes from the SoundFont FluidR3 GM by Frank Wen. The project they were taken from names CC BY 3.0 US, which asks for a credit. Its author released FluidR3 under MIT. To credit it is the careful choice.',
    line: 'Contains sounds from FluidR3 GM by Frank Wen, CC BY 3.0 US, https://creativecommons.org/licenses/by/3.0/us/',
  },
  dwsd: {
    about: 'The source of the drum kit lists some of the drum recordings as by DWSD, under Creative Commons Attribution, which asks for a credit. It was not checked file by file.',
    line: 'Contains drum sounds by DWSD (Deep House Drum Kit), CC BY 3.0, https://freesound.org/people/DWSD/packs/11575/',
  },
  rhodes: { about: 'The recorded electric piano is jRhodes3d by Jeffrey Learman. CC BY 4.0 covers the recordings themselves, and StageWrite credits them. Its author leaves music that is made with them free of that.', line: null },
  cc0: { about: 'Listed by their sources as CC0, which asks for no credit.', line: null },
};
/** An instrument of the library. Its own file says who recorded it and what the licence asks for. */
function libraryCredit(i: LibraryInfo): Bundled {
  const { title, author, url, licence, credit } = i.source;
  return { id: `lib-${i.id}`, parts: [i.name], about: `${title} by ${author}. ${LICENCE_NAMES[licence]}.`, line: mustCredit(i) ? `Contains sounds from ${credit ?? `${title} by ${author}`}, ${licence.replace(/^CC-BY-/, 'CC BY ')}, ${url}` : null };
}
const ORDER = ['fluid', 'dwsd', 'rhodes', 'cc0'] as const;
/** What the recorded instruments and drums are called, by the folder or set of origins.ts. */
const RECORDED_PARTS: Readonly<Record<string, string>> = { 'Electric Guitar FSBS by FreePats': 'recorded clean guitar', 'Virtuosity Drums': 'recorded drum kit', 'Versilian Community Sample Library': 'recorded claps and shaker' };

/**
 * What is heard in a song, or in the part of it that `mix` lets through. Muted and unused tracks do not count, and
 * neither do recordings of frozen tracks, because an export plays the originals. Without `infos` every file of the
 * user counts as one from outside.
 */
export function creditsOf(p: Project, arr: Parts, infos: Infos = new Map(), mix: Record<string, ChannelMix> = mixLevels(p)): Credits {
  const on = playing(p, mix), patches = arr.patches ?? {};
  // A track with a patch still names a built-in instrument, which is not what plays it.
  const paths = pathsFor(arr.notes.filter((n) => on(n.channel) && !patches[n.channel]));
  for (const { refs } of byChannel(arr, on)) for (const r of refs) if (r.startsWith('sample:') && !originOf(r)) paths.add(r.slice(7));
  const heard: Record<OldId, Set<string>> = { fluid: new Set(), dwsd: new Set(), rhodes: new Set(), cc0: new Set() };
  const listed = (ref: string) => {
    const from = originOf(ref);
    if (from) heard[from.licence.startsWith('CC0') ? 'cc0' : 'rhodes'].add(RECORDED_PARTS[from.name] ?? 'recorded electric piano');
    return !!from;
  };
  for (const { refs } of byChannel(arr, on)) refs.forEach(listed);
  for (const path of paths) heard[/^(piano|bass|guitar)\//.test(path) ? 'fluid' : DWSD.test(path) ? 'dwsd' : 'cc0'].add(partOf(path));
  const imported = new Set<string>(), bounced = new Set<string>(), recorded = new Set<string>();
  for (const u of usesOf(p, arr, mix, false)) {
    const info = infos.get(u.asset), from = info?.source;
    if (from === 'starter') continue;
    // An instrument of many files, such as a SoundFont, is one thing to the user.
    const name = u.kind === 'instrument' ? u.name : info?.name ?? u.name;
    (from === 'recording' ? recorded : from === 'bounce' ? bounced : imported).add(name);
  }
  const library = new Map<string, Bundled>();
  for (const id of new Set(arr.notes.map((n) => n.channel))) { const x = patches[id], i = x?.type === 'samples' && on(id) ? infoOf(x.set) : undefined; if (i) library.set(i.id, libraryCredit(i)); else if (x?.type === 'samples' && on(id) && !listed(`set:${x.set}`)) imported.add(getSet(x.set)?.name ?? x.name); }
  return { bundled: [...library.values(), ...ORDER.filter((id) => heard[id].size).map((id) => ({ id, parts: [...heard[id]], ...ABOUT[id] }))], imported: [...imported], bounced: [...bounced], recorded: [...recorded] };
}

/** Lines to copy into the notes of a release. Empty when no credit is asked for. */
export const creditLines = (c: Credits): string => c.bundled.flatMap((b) => b.line ?? []).join('\n');
/** Every sound was made by the app itself. */
export const onlyOwn = (c: Credits) => !c.bundled.length && !c.imported.length && !c.bounced.length && !c.recorded.length;
