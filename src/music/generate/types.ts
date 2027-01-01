// What the song generator is asked for and what it remembers. The generator is a pure function of these
// settings and its seeds: the same request always gives the same song.
import type { ModeId } from '../theory';

export const STYLES = [
  'rap', 'trap', 'drill', 'freestyle', 'boombap', 'hiphop', 'lofi',
  'edm', 'house', 'techno', 'electropop', 'synthwave', 'rnb', 'experimental',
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
  /** Parts to write. Order does not matter. */
  roles: Role[];
  /** Sound chosen for a part: the id of a synth preset, or of a kit for drums and percussion. Without one the style chooses. */
  sounds: Partial<Record<Role, string>>;
  /** Kinds of section that were asked for by name, such as a cinematic intro. */
  wants: { section: SectionKind; manner?: 'cinematic' | 'sparse' | 'long' }[];
}

export type SectionKind = 'intro' | 'verse' | 'hook' | 'bridge' | 'build' | 'drop' | 'breakdown' | 'outro';

/** Kept in the song, so that one part can be written anew and fit the others. */
export interface GenRecipe {
  /** Version of the writers. */
  v: 1;
  seed: number;
  settings: GenSettings;
  /** The track of each part, its own seed, and a mark of the notes as they were written, which tells whether a hand changed them. */
  parts: { role: Role; trackId: string; seed: number; mark: string }[];
  /** Kind of each generated section, by section id. */
  sections: Record<string, SectionKind>;
}
