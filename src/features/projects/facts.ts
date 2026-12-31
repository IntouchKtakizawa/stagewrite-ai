// What the project browser knows about a song without opening it. Songs are immutable, so each one is
// worked out once and remembered for as long as it is in memory.
import { layoutSong } from '../../audio/arrange';
import { chordSymbol } from '../../music/theory';
import { barsUntil, metresLabel } from '../../music/metre';
import { tempoOf } from '../../music/tempo';
import { clipEnd } from '../../state/clips';
import { assetsOf } from '../../state/daw';
import { channelCount } from '../../state/project';
import type { Project } from '../../state/schema';
import { keyLabelOf } from './diff';

export interface Block { name: string; start: number; length: number; repeat: number; colour: number }
/** Stretches of the song in which a track has written notes, recordings or patterns. */
export interface Lane { colour: number; spans: { start: number; length: number }[] }
export interface Facts {
  key: string;
  metre: string;
  bars: number;
  seconds: number;
  total: number;
  blocks: Block[];
  lanes: Lane[];
  /** Sound files the song uses. */
  files: number;
  /** Lower-case text to search, by where it comes from. */
  text: { name: string; folder: string; chords: string; lyrics: string; notes: string };
}

/** The same kind of section has the same colour in every song, so forms can be compared at a glance. */
const KINDS: [RegExp, number][] = [
  [/pre.?chorus|lift|build|rise/, 2], [/chorus|refrain|drop|hook|peak|head/, 4], [/verse|^a\b|^a\d|first|loop|theme/, 1],
  [/bridge|middle|^b\b|trio|turn/, 3], [/solo|break/, 6], [/intro|opening/, 5], [/outro|coda|end/, 7],
];
export function sectionColour(name: string): number {
  const n = name.trim().toLowerCase();
  const kind = KINDS.find(([re]) => re.test(n));
  if (kind) return kind[1];
  let h = 0;
  for (const ch of n.replace(/\d+/g, '').trim()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 8;
}

/** Nothing in it would make a sound. */
export const isSilent = (p: Project) => !p.clips.some((c) => !c.mute) && !p.blocks.length && !p.sections.some((s) => s.chords.length || Object.values(s.notes).some((n) => n.length));

const MAX_LANES = 3;
const known = new WeakMap<Project, Facts>();
export function factsOf(p: Project): Facts {
  const hit = known.get(p);
  if (hit) return hit;
  const { segments, total, metres } = layoutSong(p);
  const blocks: Block[] = [];
  for (const s of segments) {
    if (s.pass === 0) blocks.push({ name: p.sections[s.sectionIndex].name, start: s.start, length: s.length, repeat: p.sections[s.sectionIndex].repeat, colour: sectionColour(p.sections[s.sectionIndex].name) });
  }
  const lanes: Lane[] = [];
  p.tracks.forEach((t, i) => {
    if (lanes.length === MAX_LANES) return;
    const spans = [
      ...blocks.filter((_, k) => p.sections[k].notes[t.id]?.length).map((b) => ({ start: b.start, length: b.length * b.repeat })),
      ...p.clips.filter((c) => c.trackId === t.id && !c.mute).map((c) => ({ start: c.start, length: Math.max(1, clipEnd(p, c) - c.start) })),
      ...p.blocks.filter((b) => b.trackId === t.id).map((b) => ({ start: b.start, length: b.length })),
    ].sort((a, b) => a.start - b.start);
    if (spans.length) lanes.push({ colour: i % 8, spans });
  });
  const symbols = new Set<string>();
  // Both spellings, because the writer may think of either.
  for (const s of p.sections) for (const c of s.chords) { symbols.add(chordSymbol(c, false)); symbols.add(chordSymbol(c, true)); }
  const facts: Facts = {
    key: keyLabelOf(p), metre: metresLabel(metres), bars: barsUntil(metres, total), seconds: tempoOf(p).seconds(total), total, blocks, lanes, files: assetsOf(p).size,
    text: { name: p.name.toLowerCase(), folder: p.folder.toLowerCase(), chords: [...symbols].join(' ').toLowerCase(), lyrics: p.notes.toLowerCase(), notes: p.memo.toLowerCase() },
  };
  known.set(p, facts);
  return facts;
}

export const clock = (s: number) => {
  const t = Math.round(s), h = Math.floor(t / 3600);
  return h ? `${h}:${String(Math.floor((t % 3600) / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}` : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

const DAY = 86_400_000;
/** Today as a time, the past week as a weekday, and anything older as a date. */
export function when(at: number, now = Date.now()): string {
  const d = new Date(at), today = new Date(now);
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (at >= midnight) return `Today ${time}`;
  if (at >= midnight - DAY) return `Yesterday ${time}`;
  if (at >= midnight - 6 * DAY) return `${d.toLocaleDateString('en-GB', { weekday: 'long' })} ${time}`;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

// ---------- which songs, in which order ----------

export type Place = { kind: 'all' | 'favourites' | 'recent' | 'trash' } | { kind: 'folder'; name: string };
export type SortKey = 'name' | 'key' | 'tempo' | 'metre' | 'length' | 'parts' | 'edited';
export interface Sort { by: SortKey; down: boolean }
/** The direction a column starts with: newest, longest and fastest first; names from A. */
export const startsDown: Record<SortKey, boolean> = { name: false, key: false, metre: false, tempo: true, length: true, parts: true, edited: true };

const RECENT = 20;
export type FoundIn = 'folder' | 'chords' | 'lyrics' | 'notes' | null;

/** Every word has to be found somewhere in the song. Says where, when it is not in the name. */
export function findIn(p: Project, query: string): { found: boolean; where: FoundIn } {
  const words = query.toLowerCase().replace(/♯/g, '#').replace(/♭/g, 'b').split(/\s+/).filter(Boolean);
  const { text } = factsOf(p);
  let where: FoundIn = null;
  for (const w of words) {
    if (text.name.includes(w)) continue;
    const place = (['folder', 'chords', 'lyrics', 'notes'] as const).find((k) => (k === 'chords' ? ` ${text.chords}`.includes(` ${w}`) : text[k].includes(w)));
    if (!place) return { found: false, where: null };
    where ??= place;
  }
  return { found: true, where };
}

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
export const byName = (a: string, b: string) => collator.compare(a, b);

export function sortSongs(songs: Project[], { by, down }: Sort): Project[] {
  const compare: Record<SortKey, (a: Project, b: Project) => number> = {
    name: (a, b) => byName(a.name, b.name),
    key: (a, b) => a.tonic - b.tonic || byName(factsOf(a).key, factsOf(b).key),
    tempo: (a, b) => a.bpm - b.bpm,
    metre: (a, b) => a.timeSig.den - b.timeSig.den || a.timeSig.num - b.timeSig.num,
    length: (a, b) => factsOf(a).seconds - factsOf(b).seconds,
    parts: (a, b) => a.sections.length - b.sections.length || channelCount(a) - channelCount(b),
    edited: (a, b) => a.updatedAt - b.updatedAt,
  };
  // Equal songs keep a fixed order, whichever way the column runs.
  return [...songs].sort((a, b) => (down ? -1 : 1) * compare[by](a, b) || byName(a.name, b.name) || (a.id < b.id ? -1 : 1));
}

/** Songs in a place. `opened` tells when each song was last opened here. */
export function songsIn(songs: Project[], place: Place, opened: Record<string, number> = {}): Project[] {
  switch (place.kind) {
    case 'all': return songs;
    case 'favourites': return songs.filter((p) => p.favourite);
    case 'folder': return songs.filter((p) => p.folder === place.name);
    case 'recent': {
      const at = (p: Project) => Math.max(p.updatedAt, opened[p.id] ?? 0);
      return [...songs].sort((a, b) => at(b) - at(a)).slice(0, RECENT);
    }
    case 'trash': return [];
  }
}

export const folderNames = (made: string[], songs: Project[]): string[] => [...new Set([...made, ...songs.map((p) => p.folder).filter(Boolean)])].sort(byName);
