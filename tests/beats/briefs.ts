// The beats that the generator is judged by. Each is one request with a fixed seed, so that two versions of the
// generator can be compared on the same one. Ids name the files: never rename one, or it cannot be compared.
import type { GenMood, GenSettings } from '../../src/music/generate/types';
import type { ModeId } from '../../src/music/theory';

export interface Brief {
  id: string;
  style: string;
  /** What version 6.0 is asked for, where it did not have the style yet: the nearest one it had. */
  was?: string;
  mood: GenMood;
  bpm: number;
  tonic: number;
  mode: ModeId;
  seed: number;
  seconds?: number;
}
const b = (id: string, style: string, mood: GenMood, bpm: number, tonic: number, mode: ModeId, seed: number, more: Partial<Brief> = {}): Brief => ({ id, style, mood, bpm, tonic, mode, seed, ...more });

export const BRIEFS: readonly Brief[] = [
  b('trap-dark', 'trap', 'dark', 142, 1, 'minor', 101), b('trap-melancholic', 'trap', 'melancholic', 136, 5, 'minor', 102), b('trap-cinematic', 'trap', 'cinematic', 150, 2, 'harmonic', 103),
  b('melodicrap-dreamy', 'melodicrap', 'dreamy', 144, 4, 'minor', 111, { was: 'trap' }), b('melodicrap-melancholic', 'melodicrap', 'melancholic', 138, 9, 'minor', 112, { was: 'trap' }), b('melodicrap-uplifting', 'melodicrap', 'uplifting', 150, 7, 'major', 113, { was: 'trap' }),
  b('drill-dark', 'drill', 'dark', 142, 6, 'minor', 121), b('drill-mysterious', 'drill', 'mysterious', 144, 0, 'harmonic', 122), b('drill-melancholic', 'drill', 'melancholic', 140, 3, 'minor', 123),
  b('hiphop-chill', 'hiphop', 'chill', 92, 2, 'dorian', 131), b('hiphop-uplifting', 'hiphop', 'uplifting', 96, 5, 'major', 132), b('rap-aggressive', 'rap', 'aggressive', 94, 7, 'minor', 133),
  b('boombap-chill', 'boombap', 'chill', 90, 9, 'minor', 141), b('boombap-dark', 'boombap', 'dark', 88, 4, 'minor', 142), b('boombap-romantic', 'boombap', 'romantic', 86, 3, 'major', 143),
  b('neosoul-chill', 'neosoul', 'chill', 82, 3, 'dorian', 151, { was: 'rnb' }), b('neosoul-romantic', 'neosoul', 'romantic', 76, 8, 'major', 152, { was: 'rnb' }), b('neosoul-uplifting', 'neosoul', 'uplifting', 92, 5, 'major', 153, { was: 'rnb' }),
  b('altrnb-mysterious', 'altrnb', 'mysterious', 68, 6, 'minor', 161, { was: 'rnb' }), b('altrnb-melancholic', 'altrnb', 'melancholic', 74, 11, 'minor', 162, { was: 'rnb' }), b('rnb-romantic', 'rnb', 'romantic', 80, 1, 'major', 163),
  b('lofi-chill', 'lofi', 'chill', 78, 0, 'major', 171), b('lofi-melancholic', 'lofi', 'melancholic', 74, 9, 'minor', 172),
  b('indie-dreamy', 'indie', 'dreamy', 104, 4, 'major', 181, { was: 'electropop' }), b('indie-melancholic', 'indie', 'melancholic', 96, 2, 'major', 182, { was: 'electropop' }),
  b('house-uplifting', 'house', 'uplifting', 124, 9, 'minor', 191), b('synthwave-dreamy', 'synthwave', 'dreamy', 100, 2, 'minor', 192), b('edm-energetic', 'edm', 'energetic', 128, 5, 'minor', 193),
  b('cinematic-cinematic', 'cinematic', 'cinematic', 80, 2, 'minor', 201, { was: 'experimental' }), b('cinematic-uplifting', 'cinematic', 'uplifting', 92, 7, 'major', 202, { was: 'experimental' }),
  b('pop-uplifting', 'pop', 'uplifting', 112, 0, 'major', 211, { was: 'electropop' }), b('pop-romantic', 'pop', 'romantic', 88, 5, 'major', 212, { was: 'electropop' }),
];
/** The settings of a brief, with what the style usually has for the rest. */
export function settingsOf(x: Brief, old: boolean, defaultsFor: (style: never, mood: GenMood) => GenSettings): GenSettings {
  return { ...defaultsFor((old ? x.was ?? x.style : x.style) as never, x.mood), bpm: x.bpm, tonic: x.tonic, mode: x.mode, seconds: x.seconds ?? 120 };
}
