import type { Engine } from '../synth/params';

export const PRESET_CATEGORIES = ['Keyboards', 'Guitars', 'Bass', 'Orchestral', 'Modern Synths', 'Drums and Percussion'] as const;
export type PresetCategory = (typeof PRESET_CATEGORIES)[number];

/** A preset as it is written down. Ids are saved in songs: never rename one. */
export interface PresetData {
  id: string;
  /** Says what it is: a synthesised imitation is called one. */
  name: string;
  category: PresetCategory;
  tags: readonly string[];
  engine: Engine;
  /** Only what differs from the default of the control. */
  params: Readonly<Record<string, number>>;
  /** The note it is shown off with, in the middle of where it sounds best. */
  home: number;
}
export interface Preset extends PresetData { /** dB that bring it to the loudness of all the others, as measured. */ trim: number }

type Row = [id: string, name: string, tags: string, params: Record<string, number>, home?: number];
/** Write many presets of one kind down without repeating what they share. */
export const family = (category: PresetCategory, engine: Engine, tags: string, base: Record<string, number>, home: number, rows: Row[]): PresetData[] =>
  rows.map(([id, name, more, params, at = home]) => ({ id, name, category, engine, tags: [...new Set(`${tags} ${more}`.split(' ').filter(Boolean))].map((t) => t.replace(/_/g, ' ')), params: { ...base, ...params }, home: at }));

type Op = [ratio: number, level: number, decay: number, hold?: number];
/** Four operators as rows of ratio, level, decay and hold. */
export const ops = (algo: number, ...list: Op[]): Record<string, number> => Object.fromEntries([['algo', algo] as const, ...list.flatMap(([r, l, d, h = 0], i) => [[`ratio${i + 1}`, r], [`level${i + 1}`, l], [`decay${i + 1}`, d], [`hold${i + 1}`, h]] as const)]);

/** Places in the lists of waves, materials and bodies, by name. */
export const W = { sine: 0, tri: 1, saw: 2, square: 3, pulse25: 4, pulse10: 5, soft: 6, hollow: 7, bars: 8, mellow: 9, pipe: 10, mixture: 11, reed: 12, brass: 13, clarinet: 14, ah: 15, oo: 16, ee: 17, bowed: 18, glass: 19, bells: 20, grit: 21, fifths: 22, octaves: 23, comb: 24, oboe: 25, bassoon: 26, sax: 27 } as const;
export const M = { marimba: 0, vibes: 1, xylo: 2, glock: 3, tubular: 4, church: 5, thumb: 6, pan: 7, glass: 8, bowl: 9, kettle: 10, box: 11, toy: 12, bronze: 13, upright: 14, grand: 15, harpsi: 16, tangent: 17, dulcimer: 18, tines: 19, log: 20, gong: 21 } as const;
export const B = { none: 0, classical: 1, steel: 2, arched: 3, small: 4, skin: 5, harp: 6, upright: 7, gourd: 8 } as const;
/** Kinds of filter. */
export const F = { lp24: 0, lp12: 1, hp: 2, bp: 3, notch: 4 } as const;
