// Kinds of a style, each with instruments that belong together. Choosing every sound by itself gives a band that
// never met. A kind may also have its own figures for the chords and its own shapes for a guitar. Recorded
// instruments are named only when their licence asks for nothing, because nobody chose them by hand.
import { pickWeighted } from '../compose/random';
import { rand } from './place';
import type { Style } from './styles';
import type { GenMood, GenSettings, Role, StyleId } from './types';

export interface Palette {
  /** Saved in songs. Never rename one. */
  id: string;
  name: string;
  /** Moods it suits most. It can be used with all of them. */
  moods: readonly GenMood[];
  /** From synthesisers at 0 to recorded instruments at 1. */
  real: number;
  /** Written as in the styles: 'id:mood,mood id'. What is missing comes from the style. */
  sounds: Partial<Record<Role, string>>;
  comp?: Style['comp'];
  shapes?: number;
}

const DARK: GenMood[] = ['dark', 'mysterious', 'aggressive'], SOFT: GenMood[] = ['chill', 'romantic', 'dreamy'], BRIGHT: GenMood[] = ['uplifting', 'energetic', 'romantic'], GRAND: GenMood[] = ['cinematic', 'dark', 'aggressive', 'uplifting'];
const PICKED: Style['comp'] = { verse: ['slowroll', 'lament', 'riff'], hook: ['tresillo', 'slowroll'] };
const SMOOTH: Style['comp'] = { verse: ['neo', 'duet'], hook: ['neo', 'chank', 'duet'] };
const BOWED: Style['comp'] = { verse: ['hits', 'held'], hook: ['march', 'stabs'] };

export const PALETTES: Record<StyleId, readonly Palette[]> = {
  rap: [
    { id: 'rap-piano', name: 'Piano and strings', moods: [...DARK, 'melancholic'], real: 1, sounds: { chords: 'grand-salamander piano-upright', lead: 'celesta hand-chimes violin:melancholic', pad: 'string-section', counter: 'cello' } },
    { id: 'rap-orchestra', name: 'Orchestral', moods: GRAND, real: 1, sounds: { chords: 'string-section', lead: 'french-horn celesta:dark,mysterious', pad: 'choir-night', counter: 'cello' }, comp: BOWED },
    { id: 'rap-guitar', name: 'Guitar loop', moods: ['melancholic', 'chill', 'romantic', 'mysterious'], real: 1, sounds: { chords: 'guitar-nylon guitar-jazz', lead: 'flute vibraphone', pad: 'strings-warm', counter: 'cello' }, comp: PICKED },
    { id: 'rap-synth', name: 'Hard synths', moods: ['aggressive', 'energetic', 'dark'], real: 0, sounds: { chords: 'keys-poly stab-orchestra piano-night', lead: 'pluck-night lead-square' } },
  ],
  trap: [
    { id: 'trap-piano', name: 'Piano trap', moods: ['dark', 'melancholic', 'cinematic', 'aggressive'], real: 0.8, sounds: { chords: 'grand-salamander piano-upright:melancholic', lead: 'celesta hand-chimes bell-night:dark,aggressive', pad: 'pad-night strings-night:cinematic,melancholic', counter: 'cello choir-ee:dark' } },
    { id: 'trap-guitar', name: 'Guitar trap', moods: ['melancholic', 'romantic', 'chill', 'mysterious'], real: 0.9, sounds: { chords: 'guitar-nylon guitar-steel:melancholic,chill', lead: 'flute vibraphone:chill celesta', pad: 'pad-air choir-night:mysterious', counter: 'cello' }, comp: PICKED },
    { id: 'trap-orchestra', name: 'Orchestral trap', moods: ['cinematic', 'aggressive', 'dark'], real: 1, sounds: { chords: 'string-section', lead: 'celesta violin french-horn:aggressive,uplifting', pad: 'choir-night', counter: 'cello' }, comp: BOWED },
    { id: 'trap-bells', name: 'Bells and pads', moods: ['mysterious', 'dreamy', 'dark', 'energetic'], real: 0.3, sounds: { chords: 'ep-glass:dreamy,chill piano-night:dark,mysterious ep-bell-keys', lead: 'bell-night kalimba:chill,dreamy celesta', pad: 'pad-night:dark,mysterious pad-air', counter: 'pluck-glass' } },
  ],
  melodicrap: [
    { id: 'melodicrap-guitar', name: 'Guitar loop', moods: ['melancholic', 'romantic', 'chill', 'uplifting'], real: 0.9, sounds: { chords: 'guitar-steel guitar-nylon guitar-electric:uplifting,dreamy', lead: 'celesta:dreamy vibraphone flute', pad: 'pad-air strings-warm', counter: 'cello violin' }, comp: { verse: ['slowroll', 'riff', 'lament'], hook: ['tresillo', 'slowroll'] } },
    { id: 'melodicrap-piano', name: 'Piano ballad', moods: ['melancholic', 'cinematic', 'romantic', 'uplifting'], real: 0.9, sounds: { chords: 'grand-salamander piano-upright', lead: 'violin celesta vibraphone', pad: 'string-section strings-warm', counter: 'cello' } },
    { id: 'melodicrap-air', name: 'Airy synths', moods: ['dreamy', 'mysterious', 'energetic', 'dark'], real: 0.1, sounds: { chords: 'ep-glass chords-future-soft ep-velvet', lead: 'pluck-glass lead-silk bell-tiny', pad: 'pad-air pad-haze', counter: 'pad-polar' } },
  ],
  drill: [
    { id: 'drill-piano', name: 'Dark piano', moods: ['dark', 'melancholic', 'aggressive'], real: 0.9, sounds: { chords: 'grand-salamander piano-upright', lead: 'violin:melancholic celesta hand-chimes', pad: 'choir-night', counter: 'cello' } },
    { id: 'drill-strings', name: 'Strings and choir', moods: ['dark', 'cinematic', 'aggressive', 'mysterious'], real: 1, sounds: { chords: 'string-section', lead: 'violin celesta', pad: 'choir-night', counter: 'cello' }, comp: BOWED },
    { id: 'drill-guitar', name: 'Spanish guitar', moods: ['melancholic', 'romantic', 'mysterious', 'chill'], real: 0.9, sounds: { chords: 'guitar-nylon', lead: 'flute violin:romantic', pad: 'strings-night', counter: 'cello' }, comp: PICKED },
    { id: 'drill-synth', name: 'Cold synths', moods: ['dark', 'energetic', 'mysterious'], real: 0, sounds: { chords: 'piano-night choir-stab', lead: 'pluck-drill bell-haunt' } },
  ],
  freestyle: [
    { id: 'freestyle-soul', name: 'Soul keys', moods: [...SOFT, 'uplifting'], real: 0.6, sounds: { chords: 'ep-velvet piano-upright', lead: 'guitar-jazz vibraphone', pad: 'strings-machine organ-flutes', counter: 'flute' } },
    { id: 'freestyle-guitar', name: 'Live guitar', moods: ['chill', 'mysterious', 'melancholic', 'energetic'], real: 1, sounds: { chords: 'guitar-jazz guitar-electric', lead: 'vibraphone flute', pad: 'strings-warm', bass: 'bass-finger' }, comp: { verse: ['jazzcomp', 'neo'], hook: ['chank', 'jazzcomp'] }, shapes: 2 },
  ],
  boombap: [
    { id: 'boombap-piano', name: 'Chopped piano', moods: ['dark', 'melancholic', 'aggressive', 'chill'], real: 1, sounds: { chords: 'piano-upright grand-salamander', lead: 'vibraphone trumpet-muted:dark,mysterious flute', counter: 'cello', pad: 'strings-dust' } },
    { id: 'boombap-jazz', name: 'Jazz quartet', moods: ['chill', 'romantic', 'mysterious', 'uplifting'], real: 1, sounds: { chords: 'guitar-jazz vibraphone piano-upright', lead: 'sax-alto vibraphone flute', counter: 'flute cello' }, comp: { verse: ['comping', 'chop'], hook: ['pocket', 'comping'] }, shapes: 2 },
    { id: 'boombap-dust', name: 'Dusty keys', moods: ['dreamy', 'chill', 'energetic'], real: 0.2, sounds: { chords: 'ep-dust ep-bark', lead: 'vibraphone', counter: 'flute-dust' } },
  ],
  hiphop: [
    { id: 'hiphop-soul', name: 'Soul band', moods: ['uplifting', 'romantic', 'chill', 'energetic'], real: 1, sounds: { chords: 'piano-upright grand-salamander', lead: 'guitar-jazz vibraphone', pad: 'string-section', counter: 'sax-alto flute' } },
    { id: 'hiphop-guitar', name: 'Guitar and flute', moods: ['chill', 'melancholic', 'mysterious', 'dark'], real: 1, sounds: { chords: 'guitar-nylon guitar-jazz', lead: 'flute vibraphone', pad: 'strings-warm', counter: 'cello' }, comp: { verse: ['duet', 'slowroll'], hook: ['neo', 'duet'] }, shapes: 2 },
    { id: 'hiphop-keys', name: 'Electric keys', moods: ['dreamy', 'chill', 'dark'], real: 0.2, sounds: { chords: 'ep-velvet ep-bark', lead: 'vibraphone pluck-glass' } },
  ],
  lofi: [
    { id: 'lofi-piano', name: 'Upright piano', moods: ['melancholic', 'romantic', 'dreamy', 'chill'], real: 1, sounds: { chords: 'piano-upright', lead: 'vibraphone guitar-nylon', pad: 'strings-dust', counter: 'flute cello' } },
    { id: 'lofi-guitar', name: 'Bedroom guitar', moods: ['chill', 'romantic', 'uplifting', 'melancholic'], real: 1, sounds: { chords: 'guitar-nylon guitar-jazz', lead: 'vibraphone celesta kalimba:dreamy', pad: 'pad-dust', counter: 'flute' }, comp: { verse: ['duet', 'jazzcomp'], hook: ['neo', 'duet'] }, shapes: 2 },
    { id: 'lofi-keys', name: 'Dusty electric piano', moods: ['chill', 'dreamy', 'mysterious', 'dark'], real: 0.25, sounds: { chords: 'ep-dust ep-lofi ep-mellow', lead: 'vibraphone kalimba' } },
  ],
  edm: [
    { id: 'edm-synth', name: 'Big synths', moods: ['energetic', 'aggressive', 'uplifting', 'dark'], real: 0, sounds: {} },
    { id: 'edm-piano', name: 'Piano and strings', moods: ['uplifting', 'romantic', 'melancholic', 'dreamy', 'cinematic'], real: 0.5, sounds: { chords: 'grand-salamander', pad: 'string-section', counter: 'violin' } },
  ],
  house: [
    { id: 'house-piano', name: 'Piano house', moods: [...BRIGHT, 'dreamy'], real: 0.5, sounds: { chords: 'grand-salamander piano-dance:energetic', pad: 'strings-machine string-section', lead: 'vibraphone pluck-glass' } },
    { id: 'house-deep', name: 'Deep house', moods: ['chill', 'mysterious', 'dark', 'dreamy', 'melancholic'], real: 0.1, sounds: { chords: 'chords-deep ep-hollow', pad: 'pad-warm pad-haze', lead: 'vibraphone pluck-wood' }, comp: { verse: ['deep'], hook: ['deep', 'offbeat'] } },
    { id: 'house-organ', name: 'Garage organ', moods: ['energetic', 'uplifting'], real: 0, sounds: { chords: 'organ-house keys-house-stab' } },
  ],
  techno: [
    { id: 'techno-dub', name: 'Dub techno', moods: ['chill', 'dreamy', 'mysterious', 'melancholic'], real: 0, sounds: { chords: 'chords-deep stab-minor' } },
    { id: 'techno-hard', name: 'Warehouse', moods: ['dark', 'aggressive', 'energetic'], real: 0, sounds: {} },
  ],
  electropop: [
    { id: 'electropop-synth', name: 'Analogue synths', moods: ['energetic', 'dreamy', 'dark', 'uplifting'], real: 0, sounds: {} },
    { id: 'electropop-piano', name: 'Piano and synths', moods: ['uplifting', 'romantic', 'melancholic'], real: 0.5, sounds: { chords: 'grand-salamander', counter: 'violin glockenspiel:uplifting', pad: 'pad-warm' } },
  ],
  synthwave: [
    { id: 'synthwave-night', name: 'Night drive', moods: ['dark', 'mysterious', 'aggressive', 'cinematic'], real: 0, sounds: {} },
    { id: 'synthwave-sun', name: 'Sunset', moods: ['dreamy', 'romantic', 'uplifting', 'chill'], real: 0.2, sounds: { chords: 'chords-neon keys-digital', lead: 'guitar-electric lead-neon' } },
  ],
  rnb: [
    { id: 'rnb-keys', name: 'Electric piano', moods: [...SOFT, 'uplifting'], real: 0.3, sounds: { chords: 'ep-velvet ep-silk', lead: 'guitar-electric vibraphone', pad: 'strings-warm', counter: 'flute' } },
    { id: 'rnb-guitar', name: 'Guitar R&B', moods: ['romantic', 'melancholic', 'chill', 'mysterious'], real: 1, sounds: { chords: 'guitar-electric guitar-nylon:romantic,melancholic', lead: 'vibraphone flute', pad: 'strings-warm pad-silk', counter: 'cello' }, comp: SMOOTH, shapes: 2 },
    { id: 'rnb-piano', name: 'Piano and strings', moods: ['romantic', 'melancholic', 'cinematic', 'uplifting'], real: 1, sounds: { chords: 'grand-salamander', lead: 'guitar-nylon violin', pad: 'string-section', counter: 'cello' }, comp: { verse: ['ballad', 'latenight'], hook: ['velvet', 'rhodes'] } },
  ],
  neosoul: [
    { id: 'neosoul-keys', name: 'Electric piano', moods: ['chill', 'romantic', 'dreamy', 'uplifting'], real: 0.4, sounds: { chords: 'ep-velvet ep-bark:uplifting,energetic', lead: 'guitar-jazz vibraphone', pad: 'strings-warm', counter: 'flute' } },
    { id: 'neosoul-guitar', name: 'Guitar and Rhodes-style keys', moods: ['chill', 'romantic', 'melancholic', 'mysterious'], real: 0.9, sounds: { chords: 'guitar-electric guitar-jazz', pad: 'ep-mellow', lead: 'vibraphone flute', counter: 'flute cello' }, comp: SMOOTH, shapes: 2 },
    { id: 'neosoul-piano', name: 'Piano trio', moods: ['romantic', 'uplifting', 'melancholic', 'energetic'], real: 1, sounds: { chords: 'piano-upright grand-salamander', lead: 'sax-alto vibraphone guitar-jazz', pad: 'string-section', counter: 'flute cello' } },
  ],
  altrnb: [
    { id: 'altrnb-air', name: 'Dark synths', moods: ['dark', 'mysterious', 'dreamy', 'chill'], real: 0.05, sounds: {} },
    { id: 'altrnb-guitar', name: 'Reverb guitar', moods: ['melancholic', 'romantic', 'mysterious', 'dreamy'], real: 0.7, sounds: { chords: 'guitar-electric', lead: 'lead-silk vibraphone', counter: 'cello' }, comp: { verse: ['slowroll', 'duet'], hook: ['tresillo', 'duet'] }, shapes: 2 },
    { id: 'altrnb-piano', name: 'Lonely piano', moods: ['melancholic', 'cinematic', 'dark', 'romantic'], real: 0.7, sounds: { chords: 'piano-upright grand-salamander', lead: 'lead-whistle cello', counter: 'cello choir-night' } },
  ],
  indie: [
    { id: 'indie-folk', name: 'Acoustic guitar', moods: ['chill', 'melancholic', 'romantic', 'uplifting'], real: 1, sounds: { chords: 'guitar-steel', lead: 'guitar-electric glockenspiel:uplifting violin:melancholic', pad: 'string-section', counter: 'cello', bass: 'bass-finger' }, comp: { verse: ['travis', 'roll', 'duet'], hook: ['strum', 'campfire'] } },
    { id: 'indie-electric', name: 'Electric guitar', moods: ['dreamy', 'energetic', 'dark', 'mysterious', 'uplifting'], real: 0.9, sounds: { chords: 'guitar-electric', lead: 'guitar-electric glockenspiel', pad: 'pad-tape strings-warm', counter: 'cello' }, comp: { verse: ['slowroll', 'duet', 'tresillo'], hook: ['strum', 'straight'] }, shapes: 1 },
    { id: 'indie-piano', name: 'Upright piano', moods: ['melancholic', 'romantic', 'uplifting', 'dreamy'], real: 1, sounds: { chords: 'piano-upright', lead: 'guitar-electric glockenspiel', pad: 'string-section', counter: 'cello' }, comp: { verse: ['ballad', 'nocturne'], hook: ['quarters', 'push'] } },
  ],
  pop: [
    { id: 'pop-piano', name: 'Piano pop', moods: ['uplifting', 'romantic', 'melancholic', 'cinematic'], real: 0.9, sounds: { chords: 'grand-salamander', lead: 'pluck-glass vibraphone violin:romantic,melancholic', pad: 'string-section', counter: 'cello glockenspiel:uplifting' } },
    { id: 'pop-guitar', name: 'Guitar pop', moods: ['uplifting', 'chill', 'energetic', 'romantic'], real: 0.9, sounds: { chords: 'guitar-steel guitar-electric', lead: 'pluck-tropical vibraphone', pad: 'strings-warm pad-warm', counter: 'glockenspiel cello' }, comp: { verse: ['roll', 'duet', 'campfire'], hook: ['strum', 'campfire'] } },
    { id: 'pop-synth', name: 'Synth pop', moods: ['energetic', 'dreamy', 'dark', 'mysterious'], real: 0, sounds: {} },
  ],
  cinematic: [
    { id: 'cinematic-piano', name: 'Piano and strings', moods: ['cinematic', 'melancholic', 'romantic', 'dreamy', 'uplifting'], real: 1, sounds: { chords: 'grand-salamander', lead: 'violin cello', pad: 'string-section', counter: 'cello french-horn:uplifting,cinematic' } },
    { id: 'cinematic-orchestra', name: 'Orchestra', moods: ['cinematic', 'aggressive', 'energetic', 'uplifting', 'dark'], real: 1, sounds: { chords: 'string-section', lead: 'french-horn violin', pad: 'viola-section choir-night', counter: 'cello', percussion: 'orchestra' }, comp: { verse: ['held', 'swell'], hook: ['march'] } },
    { id: 'cinematic-dark', name: 'Dark textures', moods: ['dark', 'mysterious'], real: 0.5, sounds: { chords: 'piano-upright harp', lead: 'cello hand-chimes', pad: 'pad-dark strings-night', counter: 'choir-night' } },
  ],
  experimental: [
    { id: 'experimental-metal', name: 'Glass and metal', moods: ['mysterious', 'cinematic', 'dark', 'dreamy'], real: 0.5, sounds: { chords: 'harp hand-chimes glass-harp', lead: 'celesta kalimba gamelan', counter: 'cello' } },
    { id: 'experimental-synth', name: 'Strange machines', moods: ['aggressive', 'energetic', 'chill'], real: 0, sounds: {} },
  ],
};

/** The kind that was asked for, or one that goes with the mood and with how acoustic the song is to be. */
export function paletteFor(set: GenSettings, seed: number): Palette {
  const list = PALETTES[set.style], own = list.find((x) => x.id === set.palette);
  if (own) return own;
  const pull = Math.abs(set.acoustic - 0.5) * 12;
  return pickWeighted(list, (x) => (x.moods.includes(set.mood) ? 3 : 0.6) * Math.exp(-Math.abs(x.real - set.acoustic) * pull), rand(seed, 'palette'));
}
