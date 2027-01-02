// What the song generator is asked for and what it remembers. The generator is a pure function of these
// settings and its seeds: the same request always gives the same song.
import type { ModeId } from '../theory';

export const STYLES = [
  'rap', 'trap', 'drill', 'freestyle', 'boombap', 'hiphop', 'lofi',
  'edm', 'house', 'techno', 'electropop', 'synthwave', 'rnb', 'experimental',
  'melodicrap', 'neosoul', 'altrnb', 'indie', 'pop', 'cinematic',
] as const;
export type StyleId = (typeof STYLES)[number];

export const GEN_MOODS = ['dark', 'melancholic', 'chill', 'dreamy', 'romantic', 'uplifting', 'energetic', 'aggressive', 'cinematic', 'mysterious'] as const;
export type GenMood = (typeof GEN_MOODS)[number];

/** What a part does in the song. Each one that is used gets a track of its own. */
export const ROLES = ['drums', 'percussion', 'bass', 'chords', 'pad', 'lead', 'counter', 'arp', 'texture', 'transitions'] as const;
export type Role = (typeof ROLES)[number];

/** Shares are 0..1. */
export interface GenSettings {
  style: StyleId;
  bpm: number;
  tonic: number;
  mode: ModeId;
  mood: GenMood;
  energy: number;
  complexity: number;
  /** 0 is straight, 1 is a full triplet swing. */
  swing: number;
  /** Length that is aimed for, in seconds. The song ends on a whole section, so it may differ. */
  seconds: number;
  bassWeight: number;
  drumVariation: number;
  melodyComplexity: number;
  /** From synthesisers at 0 to recorded instruments at 1. In the middle the style decides. */
  acoustic: number;
  /** Room that is left for a voice. At 0 the tune plays on through the verses, at 1 it only answers in the hooks. */
  space: number;
  /** From exactly in time at 0 to a loose band at 1. In the middle it is played as the style usually is. */
  groove: number;
  /** Kind of the style, such as guitar trap, by its id in palettes.ts. Without one the mood and the seed choose. */
  palette?: string;
  /** Parts to write. Order does not matter. */
  roles: Role[];
  /** Sound chosen for a part: the id of a synth preset, or of a kit for drums and percussion. Without one the style chooses. */
  sounds: Partial<Record<Role, string>>;
  /** Kinds of section that were asked for by name, such as a cinematic intro. */
  wants: { section: SectionKind; manner?: 'cinematic' | 'sparse' | 'long' }[];
}

export type SectionKind = 'intro' | 'verse' | 'pre' | 'hook' | 'bridge' | 'build' | 'drop' | 'breakdown' | 'outro';

/** Kept in the song, so that one part can be written anew and fit the others. */
export interface GenRecipe {
  /** Version of the writers that made the song. Songs of version 1 were made before 6.1. */
  v: 1 | 2;
  seed: number;
  settings: GenSettings;
  /** The track of each part, its own seed, and a mark of the notes as they were written, which tells whether a hand changed them. */
  /** `groove` and `palette` are there when a take of this part was made with others than the song. */
  parts: { role: Role; trackId: string; seed: number; mark: string; groove?: number; palette?: string }[];
  /** Kind of each generated section, by section id. */
  sections: Record<string, SectionKind>;
}
