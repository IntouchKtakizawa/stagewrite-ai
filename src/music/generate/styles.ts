// What makes each style what it is, in one table: tempo, keys, form, harmony, sounds, grooves and mix. The
// writers in this folder read it and hold no style of their own apart from the drum grammars in drums.ts.
import type { GenreId, ModeId } from '../theory';
import type { FigureId, PickingId } from './comp';
import type { Tune } from './motif';
import type { GenMood, GenSettings, Role, SectionKind, StyleId } from './types';

/** An effect with the settings that differ from its defaults. */
export type Fx = [type: string, params?: Record<string, number>];
/** How much energy a part needs to join in, 0..1. A part that is not named stays out of that kind of section. */
export type Plays = Partial<Record<Role, number>>;
export type BassGrammar = 'boom' | 'slide' | 'live' | 'offbeat' | 'rolling' | 'pulse' | 'bounce' | 'driven' | 'odd';

export interface Style {
  label: string;
  about: string;
  genre: GenreId;
  bpm: [low: number, high: number, usual: number];
  tonics: readonly number[];
  /** For moods that are heavy, and for light ones. The first is the usual one. */
  dark: readonly ModeId[];
  light: readonly ModeId[];
  usual: Pick<GenSettings, 'mood' | 'energy' | 'complexity' | 'swing' | 'seconds' | 'bassWeight' | 'drumVariation' | 'melodyComplexity'>;
  roles: readonly Role[];
  /** 'id:mood,mood id id:mood'. A sound fits the moods that are named, or any when none is. */
  sounds: Record<Role, string>;
  /** Whole songs as sections and bars, from short to long, and what is put in again for a longer one. */
  forms: readonly string[];
  cycle: string;
  plays: Partial<Record<SectionKind, Plays>>;
  harmony: {
    /** Progressions, as harmony.ts reads them. */
    minor: readonly string[];
    major: readonly string[];
    /** Bars for each chord. */
    bars: number;
    /** 0 triads, 1 sevenths, 2 ninths. */
    rich: number;
    /** The verse goes another way than the hook. Otherwise one loop carries the song. */
    contrast?: boolean;
    /** Ways into the hook, and somewhere else for the bridge. Without them there are common ones. */
    pre?: { minor: readonly string[]; major: readonly string[] };
    bridge?: { minor: readonly string[]; major: readonly string[] };
    /** A real dominant may lead back to the beginning. */
    dominant?: boolean;
  };
  /** Sixteenths of two bars on which the backbeat falls. */
  backbeat: readonly number[];
  /** How loosely the drummer plays, 0..1, and how many ticks behind the beat the snare and the hats are. */
  loose: number;
  late: { snare: number; hat: number };
  bass: BassGrammar;
  /** Figures that the chords are played with, by their names in comp.ts. */
  comp: { verse: readonly (FigureId | PickingId)[]; hook: readonly (FigureId | PickingId)[] };
  /** Shapes that a guitar holds: 0 with open strings, 1 barre, 2 small, 3 power chords. */
  shapes?: number;
  /** Ticks from one note of the arpeggio to the next. */
  arp: number;
  lead: {
    /** Family of rhythms in motif.ts. */
    tune: Tune;
    /** Sings on the five notes of the key and not on all seven. */
    five: boolean;
    /** Middle of the range, and the share of its time that a note sounds. */
    middle: number;
    gate: number;
    /** How readily a strong note is reached from a step below, 0..1. */
    grace: number;
  };
  /** How far chords and pads give way to the kick, 0..1. */
  duck: number;
  /** Parts whose filter opens and closes with the song. */
  sweep: readonly Role[];
  reverb: Record<string, number>;
  /** Length of an echo in sixteenths, and how much of it comes back. */
  delay: { steps: number; feedback: number };
  fx: Partial<Record<Role | 'master', readonly Fx[]>>;
}

// ---------- what most styles of a kind share ----------

const SONG: Style['plays'] = {
  intro: { chords: 0, texture: 0, pad: 0.15, lead: 0.35, arp: 0.55, drums: 0.8, transitions: 0 },
  verse: { drums: 0, bass: 0, chords: 0, texture: 0, pad: 0.55, percussion: 0.5, arp: 0.65, transitions: 0 },
  pre: { drums: 0, bass: 0.3, chords: 0, pad: 0.1, counter: 0.5, arp: 0.35, lead: 0.45, percussion: 0.45, texture: 0, transitions: 0 },
  hook: { drums: 0, bass: 0, chords: 0, lead: 0, texture: 0, pad: 0.1, counter: 0.2, percussion: 0.2, arp: 0.25, transitions: 0 },
  bridge: { chords: 0, pad: 0, lead: 0.3, counter: 0, texture: 0, bass: 0.4, drums: 0.55, arp: 0.5, transitions: 0 },
  breakdown: { chords: 0, pad: 0, texture: 0, lead: 0.3, arp: 0.5, transitions: 0 },
  build: { drums: 0, chords: 0, pad: 0.2, bass: 0.85, arp: 0.3, texture: 0, transitions: 0 },
  drop: { drums: 0, bass: 0, chords: 0, lead: 0, pad: 0.3, counter: 0.3, percussion: 0.2, arp: 0.25, texture: 0, transitions: 0 },
  outro: { chords: 0, pad: 0, texture: 0, lead: 0.5, drums: 0.45, bass: 0.6, transitions: 0 },
};
/** Made to be mixed: drums carry it in and out. */
const CLUB: Style['plays'] = {
  ...SONG,
  intro: { drums: 0, percussion: 0.25, texture: 0, pad: 0.6, arp: 0.6, bass: 0.75, transitions: 0 },
  verse: { drums: 0, bass: 0, percussion: 0.25, chords: 0.1, texture: 0, arp: 0.55, pad: 0.7, transitions: 0 },
  outro: { drums: 0, bass: 0.35, percussion: 0.2, texture: 0, pad: 0.4, transitions: 0 },
};

const RAP_FORMS = ['h4', 'h8', 'i4 h8', 'i4 v8 h8', 'i4 v8 h8 o4', 'i4 h8 v8 h8 o4', 'i4 v16 h8 v8 h8 o4', 'i4 v16 h8 v16 h8 o4', 'i4 h8 v16 h8 v16 b4 h8 o4', 'i8 v16 h8 v16 h8 k4 h8 o4', 'i8 v16 h8 v16 h8 b8 h8 o4', 'i8 h8 v16 h8 v16 h8 b8 h8 o8'] as const;
const SONG_FORMS = ['h4', 'h8', 'i4 h8', 'i4 v8 h8', 'i4 v8 h8 o4', 'i4 v8 p4 h8 o4', 'i4 v8 h8 v8 h8 o4', 'i4 v8 p4 h8 v8 h8 o4', 'i4 v8 p4 h8 v8 p4 h8 o4', 'i4 v8 p4 h8 v8 p4 h8 b8 h8 o4', 'i8 v16 p4 h8 v8 p4 h8 b8 h8 o4', 'i8 v16 p4 h8 v16 p4 h8 b8 h16 o8'] as const;
const DANCE_FORMS = ['d4', 'd8', 'u4 d8', 'i4 u4 d8', 'i4 v8 u4 d8 o4', 'i8 v8 u4 d16 o8', 'i8 v8 u8 d16 k8 u4 d16 o8', 'i16 v16 u8 d16 k16 u8 d16 o16'] as const;

const MINOR_LOOPS = ['1 6 3 7', '1 7 6 7', '1 6 4 5', '1 4 6 5', '1 3 7 6', '6 7 1 1', '1 5 6 4', '1 6 7 5'] as const;
const MAJOR_LOOPS = ['1 5 6 4', '6 4 1 5', '1 6 4 5', '4 5 3 6', '4 1 5 6', '1 3 4 5'] as const;

const ALL: Role[] = ['drums', 'percussion', 'bass', 'chords', 'pad', 'lead', 'counter', 'arp', 'texture', 'transitions'];
const without = (...out: Role[]) => ALL.filter((r) => !out.includes(r));

const BASE: Record<Exclude<StyleId, 'melodicrap' | 'neosoul' | 'altrnb' | 'indie' | 'pop' | 'cinematic'>, Style> = {
  rap: {
    label: 'Rap', about: 'Hard drums on two and four, short stabs and a heavy sub, with the middle left free for a voice.', genre: 'rnb',
    bpm: [80, 105, 92], tonics: [0, 2, 5, 7, 9, 11], dark: ['minor', 'phrygian', 'harmonic'], light: ['dorian', 'mixolydian'],
    usual: { mood: 'aggressive', energy: 0.7, complexity: 0.4, swing: 0.12, seconds: 150, bassWeight: 0.7, drumVariation: 0.5, melodyComplexity: 0.35 },
    roles: without('arp', 'texture'),
    sounds: {
      drums: 'deepboom:dark,mysterious,chill hardtrap:aggressive,energetic boombap studio', percussion: 'hands', bass: 'bass-boom-knock bass-boom-punch:aggressive,energetic bass-sub-warm:chill,romantic,dreamy bass-boom-fuzz:aggressive bass-boom-short',
      chords: 'strings-marcato:dark,cinematic,aggressive brass-menace:dark,aggressive stab-orchestra:energetic,uplifting,aggressive piano-night:dark,mysterious,melancholic keys-poly', pad: 'strings-night:dark,mysterious,melancholic strings-low:dark,cinematic choir-night:dark,mysterious pad-hollow strings-warm:uplifting,romantic',
      lead: 'strings-pluck:dark,mysterious,cinematic piano-upright brass-eighties:energetic,uplifting lead-buzz:aggressive pluck-night:dark,mysterious lead-square', counter: 'horn:cinematic,uplifting cello bell-night:dark,mysterious', arp: 'harpsi-single pluck-square', texture: 'pad-tremble fx-wind', transitions: 'kit-motion kit-orchestra:cinematic,uplifting',
    },
    forms: RAP_FORMS, cycle: 'v16 h8', plays: SONG,
    harmony: { minor: ['1 1 6 5', '1 6 1 5', '1 1 4 5', '1:m b6 b2:maj7 5', '1 b6:maj7 4:m 5:7'], major: ['1 1 4 5', '1 7 4 1', '6 4 1 5'], bars: 1, rich: 0 },
    backbeat: [4, 12, 20, 28], loose: 0.08, late: { snare: 0, hat: 0 }, bass: 'boom',
    comp: { verse: ['riff', 'lonely', 'hits'], hook: ['stabs', 'quarters', 'riff'] }, arp: 120,
    lead: { tune: 'night', five: true, middle: 69, gate: 0.8, grace: 0 },
    duck: 0, sweep: ['chords'], reverb: { size: 70, decay: 1.1, damp: 5000 }, delay: { steps: 3, feedback: 22 },
    fx: { drums: [['compressor', { threshold: -16, ratio: 2.5, attack: 22, release: 90, makeup: 1.5 }]], chords: [['tube', { drive: 6, mix: 40 }]], master: [['compressor', { threshold: -14, ratio: 1.6, attack: 30, release: 180 }]] },
  },
  trap: {
    label: 'Trap', about: 'Half-time snare on three, rolling hi-hats and a long 808 that moves with the kick.', genre: 'rnb',
    bpm: [125, 170, 142], tonics: [0, 1, 2, 4, 5, 6, 7], dark: ['minor', 'harmonic', 'phrygian'], light: ['minor', 'dorian', 'major'],
    usual: { mood: 'dark', energy: 0.65, complexity: 0.45, swing: 0, seconds: 150, bassWeight: 0.75, drumVariation: 0.6, melodyComplexity: 0.45 },
    roles: without('arp'),
    sounds: {
      drums: 'trap hardtrap:aggressive,energetic,dark deepboom:chill,dreamy,melancholic,romantic', percussion: 'hands trap', bass: 'bass-boom bass-boom-clean:dreamy,chill,melancholic,romantic bass-boom-deep:cinematic,mysterious,dark bass-boom-knock:dark,energetic bass-boom-fuzz:aggressive,energetic',
      chords: 'piano-felt:melancholic,dreamy,chill,cinematic piano-night:dark,mysterious,melancholic piano-drone:dark,mysterious,cinematic ep-glass:dreamy,chill,romantic strings-night:cinematic,dark strings-warm:uplifting ep-bell-keys', pad: 'pad-night:dark,aggressive,mysterious pad-dark:dark,aggressive pad-hollow choir-night:mysterious,cinematic,dark pad-air:chill,dreamy,romantic',
      lead: 'bell-night:dark,mysterious bell-haunt:dark,mysterious,melancholic pluck-night:dark,chill lead-buzz:aggressive,energetic music-box:dreamy,melancholic flute:chill,mysterious,romantic gtr-nylon:melancholic,romantic pluck-glass celesta:cinematic', counter: 'strings-ensemble:cinematic,uplifting lead-whistle:aggressive,energetic choir-ee:mysterious,dark bell-tiny',
      arp: 'harp pluck-fm-soft', texture: 'fx-wind:dark,mysterious,cinematic pad-space fx-surf:chill,dreamy', transitions: 'kit-motion kit-trap',
    },
    forms: RAP_FORMS, cycle: 'v16 h8', plays: SONG,
    harmony: { minor: ['1 6 1 5', '1 6', '1 4 6 5', '1 3 6 5', '1 b6:maj7 b3 5', '1 4 b6:maj7 5:7', '4 1 6 5', '6 7 1 1'], major: ['1 6 4 5', '4 5 6 6', '6 4 1 5', '4:maj7 3 6 6'], bars: 2, rich: 0 },
    backbeat: [8, 24], loose: 0, late: { snare: 0, hat: 0 }, bass: 'boom',
    comp: { verse: ['riff', 'drift', 'bells'], hook: ['three', 'drift', 'bells'] }, arp: 240,
    lead: { tune: 'night', five: true, middle: 76, gate: 0.92, grace: 0 },
    duck: 0, sweep: ['chords', 'pad'], reverb: { size: 130, decay: 2.6, predelay: 24, damp: 5200 }, delay: { steps: 6, feedback: 34 },
    fx: { bass: [['tube', { drive: 8, mix: 35 }]], lead: [['chorus', { mix: 18 }]], master: [['compressor', { threshold: -13, ratio: 1.5, attack: 35, release: 150 }]] },
  },
  drill: {
    label: 'Drill', about: 'Gliding 808s, hats in threes that never sit on the beat, and a second snare that comes late.', genre: 'rnb',
    bpm: [136, 150, 142], tonics: [0, 1, 2, 3, 5, 7, 8], dark: ['phrygian', 'minor', 'harmonic'], light: ['minor', 'dorian'],
    usual: { mood: 'dark', energy: 0.75, complexity: 0.5, swing: 0, seconds: 150, bassWeight: 0.8, drumVariation: 0.6, melodyComplexity: 0.45 },
    roles: without('arp'),
    sounds: {
      drums: 'drill', percussion: 'hands trap', bass: 'bass-boom-slide bass-boom-hold',
      chords: 'piano-night piano-warm:romantic,uplifting,chill strings-marcato:dark,aggressive,cinematic,energetic choir-stab:dark,mysterious,aggressive piano-staccato:aggressive,energetic gtr-nylon:melancholic,romantic', pad: 'choir-night:dark,mysterious,aggressive strings-night:cinematic,dark,melancholic pad-night pad-voices:melancholic,dreamy',
      lead: 'pluck-drill strings-spiccato:dark,aggressive,cinematic piano-glassy bell-haunt:dark,mysterious violin:melancholic,cinematic kalimba:chill,mysterious', counter: 'choir-ee cello:melancholic,cinematic,romantic bell-night:dark,mysterious', arp: 'harpsi-single pluck-glass', texture: 'fx-wind pad-tremble:dark,mysterious', transitions: 'kit-motion kit-drill',
    },
    forms: RAP_FORMS, cycle: 'v16 h8', plays: SONG,
    harmony: { minor: ['1 6 1 2', '1 2 1 7', '1 6 4 5', '1 4 1 5', '1 1 6 7', '1 6'], major: ['6 4 1 5', '1 6 4 5'], bars: 2, rich: 0 },
    backbeat: [8, 28], loose: 0, late: { snare: 0, hat: 0 }, bass: 'slide',
    comp: { verse: ['riff', 'nocturne', 'lonely'], hook: ['three', 'bells', 'riff'] }, arp: 240,
    lead: { tune: 'night', five: false, middle: 74, gate: 0.8, grace: 0 },
    duck: 0, sweep: ['chords', 'pad'], reverb: { size: 110, decay: 2, damp: 4800 }, delay: { steps: 3, feedback: 28 },
    fx: { bass: [['tube', { drive: 10, mix: 40 }]], master: [['compressor', { threshold: -13, ratio: 1.5, attack: 35, release: 150 }]] },
  },
  freestyle: {
    label: 'Freestyle', about: 'One steady loop that changes little, with plenty of room to rap or sing over.', genre: 'rnb',
    bpm: [78, 104, 88], tonics: [0, 2, 3, 5, 7, 9, 10], dark: ['minor', 'dorian'], light: ['dorian', 'mixolydian', 'major'],
    usual: { mood: 'chill', energy: 0.5, complexity: 0.35, swing: 0.3, seconds: 180, bassWeight: 0.6, drumVariation: 0.25, melodyComplexity: 0.25 },
    roles: ['drums', 'percussion', 'bass', 'chords', 'pad', 'lead', 'texture'],
    sounds: {
      drums: 'seventies studio:energetic,uplifting boombap:aggressive,chill deepboom:dark,mysterious', percussion: 'hands', bass: 'bass-finger bass-round:dark,mysterious bass-boom-warm:chill,dreamy',
      chords: 'ep-tine ep-reed:dark,aggressive ep-velvet:chill,romantic,dreamy piano-warm:melancholic,romantic,uplifting gtr-jazzbox:chill,mysterious', pad: 'strings-machine pad-warm organ-flutes:uplifting,chill',
      lead: 'gtr-clean vibraphone:chill,dreamy trumpet-muted:mysterious,dark,melancholic flute:uplifting,romantic', counter: 'sax-tenor ep-mellow', arp: 'pluck-fm-soft', texture: 'fx-room fx-hiss fx-surf', transitions: 'kit-seventies kit-studio',
    },
    forms: ['v4', 'v8', 'i4 v8', 'i4 v16', 'i4 v16 h4', 'i4 v16 h4 v16 h4', 'i4 v16 h4 v16 h4 v16 o4', 'i4 v16 h8 v16 h8 v16 h8 v16 o4'], cycle: 'v16 h4',
    plays: { ...SONG, intro: { chords: 0, texture: 0, drums: 0.35, lead: 0.7 }, verse: { drums: 0, bass: 0, chords: 0, texture: 0, pad: 0.6, percussion: 0.45 }, hook: { drums: 0, bass: 0, chords: 0, lead: 0, pad: 0.2, counter: 0.5, percussion: 0.3, texture: 0, transitions: 0 }, outro: { chords: 0, drums: 0.2, texture: 0, bass: 0.5 } },
    harmony: { minor: ['1 4', '1 7', '1 6 4 5', '1 4 1 7'], major: ['1 4', '2 5', '1 6 2 5'], bars: 1, rich: 1 },
    backbeat: [4, 12, 20, 28], loose: 0.2, late: { snare: 6, hat: 2 }, bass: 'live',
    comp: { verse: ['pocket', 'chop'], hook: ['chop', 'rhodes'] }, arp: 240,
    lead: { tune: 'jazz', five: true, middle: 70, gate: 0.85, grace: 0.1 },
    duck: 0, sweep: [], reverb: { size: 60, decay: 1, damp: 5000 }, delay: { steps: 6, feedback: 24 },
    fx: { drums: [['tape', { drive: 6, mix: 60 }]], master: [['compressor', { threshold: -14, ratio: 1.6, attack: 30, release: 200 }]] },
  },
  boombap: {
    label: 'Boom bap', about: 'Swung sixteenths on a dusty kit, chopped keys and an upright bass.', genre: 'rnb',
    bpm: [82, 98, 90], tonics: [0, 2, 3, 5, 7, 9, 10], dark: ['minor', 'dorian'], light: ['dorian', 'mixolydian'],
    usual: { mood: 'chill', energy: 0.6, complexity: 0.5, swing: 0.55, seconds: 160, bassWeight: 0.55, drumVariation: 0.5, melodyComplexity: 0.4 },
    roles: without('arp', 'pad'),
    sounds: {
      drums: 'boombap dusty:chill,melancholic,dreamy,mysterious seventies:uplifting,romantic', percussion: 'hands', bass: 'bass-dust bass-upright bass-mute:dark,aggressive bass-finger:uplifting,energetic',
      chords: 'piano-dust ep-dust:chill,mysterious,dreamy,melancholic piano-upright ep-bark:energetic,aggressive organ-jazz:uplifting,chill strings-dust:cinematic,dark,melancholic vibraphone-dry:mysterious,dreamy', pad: 'strings-machine strings-muted:dark,melancholic',
      lead: 'flute-dust trumpet-muted:mysterious,melancholic,dark sax-tenor:romantic,chill vibraphone:chill,dreamy brass-dust:energetic,uplifting,aggressive gtr-dust:chill,melancholic', counter: 'brass-dust:energetic,uplifting bell-dust strings-pluck:dark,mysterious', arp: 'harp', texture: 'fx-hiss fx-room fx-static:dark,mysterious', transitions: 'kit-boombap kit-motion',
    },
    forms: RAP_FORMS, cycle: 'v16 h8', plays: SONG,
    harmony: { minor: ['1:m9 4:9 1:m9 b6:maj7', '1:m9 b7:9 b6:maj9 5:7#9', '2:m7b5,5:7b9 1:m9', '1:m7 1:m7 4:m7 5:7', 'b6:maj9 5:7#9 1:m9 1:m9', '4:m9 b7:13 b3:maj9 5:7b9'], major: ['1:maj9 6:m9 2:m9 5:13', '2:m9 5:13 1:maj9 6:7b9', '4:maj9 3:m7 2:m9 1:maj9', '1:9 4:9'], bars: 1, rich: 1, dominant: true },
    backbeat: [4, 12, 20, 28], loose: 0.25, late: { snare: 8, hat: 2 }, bass: 'live',
    comp: { verse: ['chop', 'pocket'], hook: ['pocket', 'chop', 'comping'] }, arp: 240,
    lead: { tune: 'jazz', five: true, middle: 71, gate: 0.82, grace: 0.15 },
    duck: 0, sweep: ['chords'], reverb: { size: 45, decay: 0.8, damp: 4000, early: 65 }, delay: { steps: 4, feedback: 18 },
    fx: { drums: [['tape', { drive: 12, mix: 80 }], ['compressor', { threshold: -20, ratio: 3, attack: 18, release: 110, makeup: 3 }]], chords: [['lofi', { mix: 45, hiss: 12, crackle: 20, wow: 25, highcut: 8500 }]], master: [['tape', { drive: 4, mix: 50 }], ['compressor', { threshold: -14, ratio: 1.7, attack: 30, release: 180 }]] },
  },
  hiphop: {
    label: 'Hip-hop', about: 'Warm electric keys, a live bass and a groove with ghost notes.', genre: 'rnb',
    bpm: [84, 110, 95], tonics: [0, 2, 3, 5, 7, 8, 10], dark: ['minor', 'dorian'], light: ['major', 'dorian', 'mixolydian'],
    usual: { mood: 'uplifting', energy: 0.6, complexity: 0.5, swing: 0.32, seconds: 160, bassWeight: 0.6, drumVariation: 0.5, melodyComplexity: 0.45 },
    roles: without('texture'),
    sounds: {
      drums: 'seventies studio:uplifting,energetic rnb:chill,romantic,dreamy deepboom:dark,mysterious', percussion: 'hands', bass: 'bass-funk-synth:energetic,aggressive bass-finger bass-round:dark,chill,mysterious',
      chords: 'ep-bark ep-tine:chill,romantic,dreamy clav-funk:energetic,aggressive organ-jazz:uplifting piano-warm:melancholic,cinematic', pad: 'strings-warm organ-flutes:uplifting,chill pad-warm',
      lead: 'brass-section:energetic,uplifting,aggressive lead-saw-high:dark,chill,mysterious gtr-funk flute:dreamy,romantic,melancholic', counter: 'sax-tenor strings-pluck gtr-neck:chill,romantic', arp: 'ep-glass pluck-tropical:uplifting', texture: 'fx-surf', transitions: 'kit-seventies kit-studio',
    },
    forms: RAP_FORMS, cycle: 'v16 h8', plays: SONG,
    harmony: { minor: ['1 6 4 5', '1:m9 b6:maj9', '1 4 7 3', '4:m7 1:m7 b6:maj7 5:7', 'b6:maj7 b7 1:m7 1:m7', '1:m7 b3:maj7 4:m7 b6:maj7'], major: ['1 6 2 5', '4:maj7 3:m7 6:m7 6:m7', '1:maj7 4:maj7', '2:m7 5:7 1:maj7 6:m7'], bars: 1, rich: 1, dominant: true },
    backbeat: [4, 12, 20, 28], loose: 0.18, late: { snare: 4, hat: 0 }, bass: 'live',
    comp: { verse: ['window', 'chop', 'riff'], hook: ['rhodes', 'push', 'chop'] }, arp: 240,
    lead: { tune: 'soul', five: true, middle: 72, gate: 0.85, grace: 0.1 },
    duck: 0, sweep: ['chords'], reverb: { size: 60, decay: 1.2, damp: 6000 }, delay: { steps: 6, feedback: 24 },
    fx: { drums: [['compressor', { threshold: -18, ratio: 2.5, attack: 22, release: 110, makeup: 2 }]], chords: [['phaser', { mix: 16, rate: 0.2 }]], master: [['compressor', { threshold: -14, ratio: 1.6, attack: 30, release: 180 }]] },
  },
  lofi: {
    label: 'Lo-fi', about: 'Jazzy sevenths, lazy drums behind the beat, and the wear of an old tape.', genre: 'lofi',
    bpm: [66, 92, 78], tonics: [0, 2, 3, 5, 7, 8, 10], dark: ['dorian', 'minor'], light: ['major', 'dorian', 'lydian'],
    usual: { mood: 'chill', energy: 0.35, complexity: 0.55, swing: 0.45, seconds: 130, bassWeight: 0.5, drumVariation: 0.35, melodyComplexity: 0.35 },
    roles: without('arp', 'counter'),
    sounds: {
      drums: 'lofi dusty brushes:romantic,dreamy', percussion: 'hands', bass: 'bass-dust bass-upright bass-boom-warm:dark,dreamy',
      chords: 'ep-dust piano-dust:melancholic,romantic,cinematic ep-lofi ep-velvet:chill,romantic gtr-dust:chill,melancholic', pad: 'pad-dust pad-tape strings-dust:melancholic,cinematic',
      lead: 'bell-dust flute-dust vibraphone:dreamy,chill kalimba:chill,mysterious gtr-nylon:romantic,melancholic piano-felt:melancholic', counter: 'clarinet ep-toy', arp: 'arp-dust', texture: 'fx-hiss fx-rain:chill,melancholic,dreamy,romantic fx-room:mysterious,dark bowl-drone:dreamy', transitions: 'kit-lofi',
    },
    forms: SONG_FORMS, cycle: 'v8 h8', plays: { ...SONG, verse: { drums: 0, bass: 0, chords: 0, texture: 0, pad: 0.55, percussion: 0.45 }, outro: { chords: 0, texture: 0, pad: 0, lead: 0.2, drums: 0.5 } },
    harmony: { minor: ['1:m9 4:m9 b7:13 b3:maj9', '4:m9 b7:13 b3:maj9 b6:maj9', 'b6:maj9 5:m7 4:m9 b3:maj9', '1:m9 b6:maj9 2:m7b5 5:7b9'], major: ['2:m9 5:13 1:maj9 6:m9', '4:maj9 3:m7 2:m9 1:maj9', '4:maj9 5:7sus4 3:m7 6:m9', '1:maj9 3:7#9 6:m9 2:9', '2:m9 3:m7 4:maj9 5:7sus4'], bars: 1, rich: 2, dominant: true },
    backbeat: [4, 12, 20, 28], loose: 0.4, late: { snare: 16, hat: 6 }, bass: 'live',
    comp: { verse: ['window', 'latenight'], hook: ['rhodes', 'window', 'velvet'] }, arp: 240,
    lead: { tune: 'soul', five: true, middle: 72, gate: 0.92, grace: 0.15 },
    duck: 0.25, sweep: ['chords'], reverb: { size: 50, decay: 1.3, damp: 3800 }, delay: { steps: 6, feedback: 30 },
    fx: { drums: [['tape', { drive: 12, mix: 85 }], ['eq3', { high: -4, highHz: 7000 }]], chords: [['lofi', { mix: 70, hiss: 14, crackle: 30, wow: 40, flutter: 22 }]], lead: [['vibrato', { depth: 0.12, rate: 3.6 }]], master: [['tape', { drive: 7, speed: 0, mix: 65 }], ['compressor', { threshold: -16, ratio: 1.8, attack: 25, release: 220 }], ['eq3', { high: -2.5, highHz: 9000 }]] },
  },
  edm: {
    label: 'EDM', about: 'Wide synths, a build with a speeding snare and a riser, and a drop that pumps.', genre: 'edm',
    bpm: [122, 132, 128], tonics: [0, 2, 4, 5, 6, 7, 9], dark: ['minor', 'harmonic'], light: ['major', 'minor', 'mixolydian'],
    usual: { mood: 'energetic', energy: 0.85, complexity: 0.45, swing: 0, seconds: 170, bassWeight: 0.65, drumVariation: 0.5, melodyComplexity: 0.55 },
    roles: ALL,
    sounds: {
      drums: 'festival house:chill,romantic,dreamy electro:mysterious', percussion: 'house hands', bass: 'bass-wide bass-growl:aggressive bass-trance:uplifting,dreamy,energetic',
      chords: 'lead-super pluck-saw:uplifting,energetic chords-future-soft:dreamy,romantic,chill stab-rave:aggressive,energetic lead-super-dark:dark,aggressive,cinematic', pad: 'pad-super pad-gloss:uplifting,dreamy,romantic pad-sweep:cinematic,mysterious,dark pad-glass:dreamy,chill',
      lead: 'lead-super:uplifting,energetic lead-octave lead-future:uplifting,energetic,dreamy lead-sync:aggressive,dark pluck-trance:dreamy,romantic,melancholic lead-gloss:energetic', counter: 'pluck-glass lead-voice:mysterious,energetic strings-octaves:cinematic,uplifting', arp: 'arp-crystal pluck-trance pluck-comb:aggressive,dark', texture: 'pad-gate fx-surf pad-space:dark,mysterious', transitions: 'fx-riser-noise fx-riser',
    },
    forms: DANCE_FORMS, cycle: 'k8 u4 d16',
    plays: { ...CLUB, intro: { drums: 0.3, chords: 0, pad: 0.2, arp: 0.2, texture: 0, transitions: 0 }, verse: { drums: 0, bass: 0, chords: 0, arp: 0.35, texture: 0, pad: 0.4, percussion: 0.5 }, build: { ...SONG.build, arp: 0.1, lead: 0.6 } },
    harmony: { minor: ['6 7 1 1', '1 6 3 7', '6 4 1 7', '1 3 7 6', '4 6 1 7'], major: ['6 4 1 5', '1 5 6 4', '4 5 6 6', '4 1 5 6'], bars: 1, rich: 0 },
    backbeat: [4, 12, 20, 28], loose: 0, late: { snare: 0, hat: 0 }, bass: 'driven',
    comp: { verse: ['drift', 'held'], hook: ['anthem', 'push'] }, arp: 120,
    lead: { tune: 'dance', five: true, middle: 76, gate: 0.8, grace: 0 },
    duck: 0.9, sweep: ['chords', 'pad', 'arp'], reverb: { size: 140, decay: 2.8, damp: 8000, lowcut: 250 }, delay: { steps: 3, feedback: 38 },
    fx: { bass: [['tube', { drive: 6, mix: 30 }]], chords: [['imager', { width: 130, bassTo: 200 }]], master: [['compressor', { threshold: -13, ratio: 1.8, attack: 20, release: 100 }]] },
  },
  house: {
    label: 'House', about: 'Four on the floor, open hats between the beats, a bass off the beat and chord stabs.', genre: 'edm',
    bpm: [118, 128, 123], tonics: [0, 2, 4, 5, 7, 9, 10], dark: ['minor', 'dorian'], light: ['dorian', 'major', 'mixolydian'],
    usual: { mood: 'uplifting', energy: 0.7, complexity: 0.5, swing: 0.18, seconds: 190, bassWeight: 0.6, drumVariation: 0.5, melodyComplexity: 0.4 },
    roles: without('counter'),
    sounds: {
      drums: 'house deephouse:chill,dark,mysterious,dreamy,melancholic', percussion: 'hands', bass: 'bass-house bass-deep:chill,dark,mysterious,dreamy bass-garage:uplifting,romantic bass-sub-short:dark,melancholic,chill',
      chords: 'keys-house-stab chords-deep:dark,mysterious,chill,dreamy,melancholic organ-house:uplifting,energetic ep-bell-keys:chill,dreamy,romantic organ-nineties:energetic,aggressive piano-dance:uplifting,energetic', pad: 'pad-haze strings-machine pad-warm:romantic,uplifting pad-hollow:dark,mysterious',
      lead: 'pluck-square voice-cut:mysterious,energetic,dark,uplifting lead-octave:energetic,uplifting,aggressive flute:chill,romantic,dreamy vibraphone:chill', counter: 'strings-pluck ep-glass', arp: 'pluck-fm-ping pluck-tropical:uplifting,chill,romantic', texture: 'fx-surf pad-air', transitions: 'fx-riser-noise fx-sweep',
    },
    forms: ['d4', 'd8', 'i4 d8', 'i8 d16', 'i8 v8 d16 o8', 'i8 v8 k8 d16 o8', 'i8 v16 d16 k8 u4 d16 o8', 'i16 v16 d16 k16 u8 d16 o16'], cycle: 'v16 k8 d16', plays: CLUB,
    harmony: { minor: ['1 4', '1 7 4 1', '1 6 4 5', '1 1 4 7', '4 5 1 1'], major: ['1 6 2 5', '4 3 2 1', '1 4', '6 4 1 5'], bars: 2, rich: 1 },
    backbeat: [4, 12, 20, 28], loose: 0.05, late: { snare: 0, hat: 0 }, bass: 'offbeat',
    comp: { verse: ['offbeat', 'deep'], hook: ['house', 'offbeat'] }, arp: 120,
    lead: { tune: 'dance', five: true, middle: 73, gate: 0.65, grace: 0 },
    duck: 0.6, sweep: ['chords', 'pad', 'arp'], reverb: { size: 80, decay: 1.5, damp: 7000, lowcut: 220 }, delay: { steps: 3, feedback: 36 },
    fx: { drums: [['compressor', { threshold: -16, ratio: 2, attack: 25, release: 90, makeup: 1 }]], master: [['compressor', { threshold: -14, ratio: 1.7, attack: 25, release: 110 }]] },
  },
  techno: {
    label: 'Techno', about: 'A driven kick, a rolling bass and hardly any chords, changing slowly over long sections.', genre: 'edm',
    bpm: [126, 145, 133], tonics: [0, 2, 4, 5, 7, 9, 11], dark: ['phrygian', 'minor'], light: ['minor', 'dorian'],
    usual: { mood: 'dark', energy: 0.8, complexity: 0.3, swing: 0, seconds: 220, bassWeight: 0.65, drumVariation: 0.45, melodyComplexity: 0.3 },
    roles: without('counter'),
    sounds: {
      drums: 'techno hardtechno:aggressive,energetic,dark deephouse:chill,dreamy', percussion: 'techno industrial:dark,aggressive hands:chill,uplifting,mysterious', bass: 'bass-techno bass-hard:aggressive,energetic,dark bass-acid-saw:aggressive,energetic bass-sub-short:chill,mysterious,dreamy',
      chords: 'stab-techno stab-hard:aggressive,dark,energetic', pad: 'pad-dark pad-space:mysterious,dreamy,cinematic pad-fm-metal:dark,aggressive', lead: 'pluck-fm-ping lead-acid:energetic,aggressive,dark pluck-resonant:energetic,uplifting,chill lead-growl:aggressive lead-resonant', counter: 'fx-sonar bell-fm-dark',
      arp: 'arp-dark pluck-fm-ping pluck-comb:dark,aggressive', texture: 'pad-fm-metal:dark,aggressive fx-wind bowl-drone:mysterious,dreamy', transitions: 'fx-riser-pulse fx-sweep fx-riser-noise',
    },
    forms: ['d4', 'd8', 'i8 d8', 'i8 d16', 'i16 v16 u8 d16', 'i16 v16 k8 u8 d16 o8', 'i16 v16 u8 d16 k16 u8 d16 o16', 'i16 v16 v16 u8 d16 k16 u16 d16 d16 o16'], cycle: 'k16 u8 d16',
    plays: { ...CLUB, verse: { drums: 0, bass: 0, percussion: 0.2, texture: 0, arp: 0.6, transitions: 0 }, drop: { drums: 0, bass: 0, percussion: 0.1, chords: 0, lead: 0.15, arp: 0.35, texture: 0, pad: 0.75, transitions: 0 }, build: { drums: 0, chords: 0.3, texture: 0, bass: 0.9, arp: 0.3, pad: 0.4, transitions: 0 }, breakdown: { pad: 0, chords: 0.1, texture: 0, arp: 0.3, lead: 0.5, transitions: 0 } },
    harmony: { minor: ['1', '1 1 1 2', '1 1 1 7', '1 1 6 6'], major: ['1', '1 1 7 7', '1 1 1 2'], bars: 4, rich: 0 },
    backbeat: [4, 12, 20, 28], loose: 0, late: { snare: 0, hat: 0 }, bass: 'rolling',
    comp: { verse: ['dub'], hook: ['dub', 'deep'] }, arp: 120,
    lead: { tune: 'dance', five: true, middle: 64, gate: 0.5, grace: 0 },
    duck: 0.6, sweep: ['chords', 'pad', 'arp', 'lead'], reverb: { size: 180, decay: 3.6, damp: 4200, lowcut: 300 }, delay: { steps: 3, feedback: 52 },
    fx: { drums: [['tube', { drive: 8, mix: 35 }]], lead: [['overdrive', { drive: 8, mix: 25, level: -2 }]], master: [['compressor', { threshold: -13, ratio: 1.8, attack: 25, release: 100 }]] },
  },
  electropop: {
    label: 'Electropop', about: 'Bright synths, a bouncing bass and a tune you can sing, in verses and choruses.', genre: 'pop',
    bpm: [98, 126, 112], tonics: [0, 2, 4, 5, 7, 9, 11], dark: ['minor', 'dorian'], light: ['major', 'mixolydian', 'lydian'],
    usual: { mood: 'uplifting', energy: 0.7, complexity: 0.45, swing: 0, seconds: 180, bassWeight: 0.55, drumVariation: 0.45, melodyComplexity: 0.5 },
    roles: without('texture'),
    sounds: {
      drums: 'electro rnb:romantic,chill,dreamy festival:energetic,uplifting', percussion: 'house hands', bass: 'bass-pulse bass-funk-synth:energetic,uplifting bass-rubber:chill,mysterious',
      chords: 'keys-poly keys-square:dreamy,mysterious,melancholic stab-synthwave:energetic,aggressive,dark ep-ballad:romantic,melancholic', pad: 'pad-gloss pad-pulse pad-warm:romantic,chill pad-polar:dreamy,melancholic,mysterious',
      lead: 'lead-square lead-gloss:uplifting,energetic,dreamy lead-saw:energetic,aggressive lead-fm-clean:uplifting,dreamy lead-soft:romantic,chill,melancholic', counter: 'pluck-glass keys-digital lead-whistle:dreamy,romantic', arp: 'pluck-square pluck-fm-string keys-chip:energetic,uplifting', texture: 'pad-air', transitions: 'fx-riser-noise fx-sweep',
    },
    forms: SONG_FORMS, cycle: 'v8 h8', plays: { ...SONG, verse: { ...SONG.verse, arp: 0.35 } },
    harmony: { minor: MINOR_LOOPS, major: MAJOR_LOOPS, bars: 1, rich: 0, contrast: true },
    backbeat: [4, 12, 20, 28], loose: 0, late: { snare: 0, hat: 0 }, bass: 'bounce',
    comp: { verse: ['eighths', 'drift', 'held'], hook: ['push', 'anthem', 'eighths'] }, arp: 120,
    lead: { tune: 'pop', five: true, middle: 74, gate: 0.88, grace: 0 },
    duck: 0.4, sweep: ['chords', 'arp'], reverb: { size: 90, decay: 1.7, damp: 8500, lowcut: 220 }, delay: { steps: 6, feedback: 30 },
    fx: { chords: [['chorus', { mix: 24 }]], lead: [['doubler', { mix: 18 }]], master: [['compressor', { threshold: -14, ratio: 1.7, attack: 25, release: 120 }]] },
  },
  synthwave: {
    label: 'Synthwave', about: 'A pulsing bass in eighths, a huge gated snare and glowing analogue chords.', genre: 'edm',
    bpm: [80, 118, 100], tonics: [0, 2, 4, 5, 6, 7, 9], dark: ['minor', 'phrygian'], light: ['minor', 'major', 'dorian'],
    usual: { mood: 'dreamy', energy: 0.65, complexity: 0.4, swing: 0, seconds: 190, bassWeight: 0.6, drumVariation: 0.4, melodyComplexity: 0.5 },
    roles: without('percussion', 'texture'),
    sounds: {
      drums: 'synthwave gated', percussion: 'hands', bass: 'bass-neon bass-pulse bass-three-osc:dark,aggressive,cinematic bass-fm-solid:uplifting,energetic',
      chords: 'chords-neon stab-synthwave pad-super:dreamy,cinematic,uplifting keys-digital:romantic,chill brass-neon:energetic,aggressive,uplifting', pad: 'pad-neon pad-pulse pad-sweep:dark,mysterious,cinematic',
      lead: 'lead-neon lead-solo lead-fm-bite:energetic,aggressive lead-saw:energetic lead-brassy:uplifting,cinematic,romantic', counter: 'bell-neon pad-polar:dreamy', arp: 'arp-neon pluck-fm-string keys-square:dark,mysterious', texture: 'pad-space fx-wind', transitions: 'fx-sweep fx-riser',
    },
    forms: SONG_FORMS, cycle: 'v8 h8', plays: { ...SONG, intro: { chords: 0, pad: 0, arp: 0, bass: 0.5, texture: 0, drums: 0.75, transitions: 0 }, verse: { ...SONG.verse, arp: 0.25, pad: 0.3 } },
    harmony: { minor: ['1 6 3 7', '1 7 6 7', '6 7 1 1', '1 6 7 5', '4 6 1 7'], major: ['1 5 6 4', '4 5 6 6', '1 3 4 5'], bars: 2, rich: 0, contrast: true },
    backbeat: [4, 12, 20, 28], loose: 0, late: { snare: 0, hat: 0 }, bass: 'pulse',
    comp: { verse: ['held', 'three'], hook: ['anthem', 'gate', 'push'] }, arp: 120,
    lead: { tune: 'pop', five: false, middle: 74, gate: 0.95, grace: 0 },
    duck: 0.35, sweep: ['arp', 'pad', 'chords'], reverb: { size: 150, decay: 2.9, damp: 7500, lowcut: 200 }, delay: { steps: 3, feedback: 40 },
    fx: { bass: [['chorus', { mix: 12, width: 30 }]], chords: [['chorus', { mix: 40 }]], lead: [['chorus', { mix: 25 }]], master: [['tape', { drive: 4, mix: 50 }], ['compressor', { threshold: -14, ratio: 1.7, attack: 25, release: 140 }]] },
  },
  rnb: {
    label: 'R&B', about: 'Ninth chords on soft keys, a deep bass and light, late drums.', genre: 'rnb',
    bpm: [62, 98, 76], tonics: [1, 3, 5, 6, 8, 10, 0], dark: ['minor', 'dorian'], light: ['major', 'dorian', 'lydian'],
    usual: { mood: 'romantic', energy: 0.45, complexity: 0.65, swing: 0.28, seconds: 170, bassWeight: 0.6, drumVariation: 0.5, melodyComplexity: 0.5 },
    roles: without('texture', 'arp'),
    sounds: {
      drums: 'rnb deepboom:dark,mysterious', percussion: 'hands', bass: 'bass-silk bass-sub-warm bass-boom-clean:dark,dreamy,mysterious bass-fretless:romantic,chill',
      chords: 'ep-silk ep-velvet:romantic,chill,mysterious ep-ballad ep-glass:dreamy,chill ep-phase:mysterious,dark piano-warm:romantic,melancholic,uplifting', pad: 'pad-silk strings-warm:romantic,cinematic,melancholic choir-oo:dreamy,mysterious pad-air',
      lead: 'lead-silk gtr-neck lead-soft:dreamy,chill sax-soprano:romantic lead-whistle:mysterious,dark ep-bell-keys gtr-nylon:romantic,melancholic', counter: 'vibraphone strings-pluck flute-alto:romantic,chill', arp: 'arp-silk harp', texture: 'fx-surf', transitions: 'kit-rnb kit-motion',
    },
    forms: SONG_FORMS, cycle: 'v8 h8', plays: SONG,
    harmony: { minor: ['1:m9 4:9 b7:maj9 b3:maj9', 'b6:maj9 5:7#9 1:m9 1:m11', '4:m9 5:7#9 1:m9 1:m9', '1:m9 b6:maj9 4:m9 5:7b9', 'b6:maj9 b7:9 1:m11 b3:maj9'], major: ['4:maj9 3:m7 2:m9 1:maj9', '2:m9 5:13 1:maj9 6:7b9', '4:maj9 5:7sus4 3:m7 6:m9', '4:maj9 3:7#9 6:m9 5:m9,1:13', '1:maj9 3:m7 4:maj9 4:m6'], bars: 1, rich: 2, contrast: true, dominant: true },
    backbeat: [4, 12, 20, 28], loose: 0.2, late: { snare: 10, hat: 0 }, bass: 'live',
    comp: { verse: ['rhodes', 'latenight'], hook: ['velvet', 'rhodes'] }, arp: 120,
    lead: { tune: 'soul', five: true, middle: 73, gate: 0.94, grace: 0.25 },
    duck: 0.15, sweep: ['pad'], reverb: { size: 110, decay: 2.1, predelay: 30, damp: 6000 }, delay: { steps: 6, feedback: 30 },
    fx: { chords: [['tremolo', { rate: 3.2, depth: 18, pan: 60 }], ['chorus', { mix: 20 }]], master: [['compressor', { threshold: -15, ratio: 1.6, attack: 30, release: 200 }]] },
  },
  experimental: {
    label: 'Experimental', about: 'Uneven rhythms, odd sounds and unexpected chords around one steady pulse.', genre: 'cinematic',
    bpm: [84, 150, 108], tonics: [0, 1, 3, 4, 6, 8, 10, 11], dark: ['phrygian', 'harmonic', 'minor'], light: ['lydian', 'dorian'],
    usual: { mood: 'mysterious', energy: 0.6, complexity: 0.7, swing: 0, seconds: 160, bassWeight: 0.55, drumVariation: 0.7, melodyComplexity: 0.6 },
    roles: ALL,
    sounds: {
      drums: 'glitch industrial:dark,aggressive electro chip:uplifting,energetic deepboom:chill,dreamy,melancholic', percussion: 'orchestra:cinematic,mysterious industrial chip:energetic hands', bass: 'bass-noise bass-boom-tear:aggressive,energetic bass-reese-notch:dark,aggressive bass-log:chill,mysterious bass-pwm',
      chords: 'glass-harp bell-fm-ice:cinematic,dark gtr-harmonics:chill,dreamy,romantic ep-hollow stab-techno:dark,aggressive', pad: 'pad-fm-metal:dark,aggressive pad-space pad-notch pad-voices:dreamy,romantic,cinematic',
      lead: 'gamelan lead-theremin:mysterious,dreamy,cinematic pluck-reversed kalimba-buzz:chill,mysterious lead-chip-arp:energetic,aggressive', counter: 'singing-bowl pluck-resonant voice-solo:dreamy,cinematic', arp: 'pluck-wood pluck-comb:aggressive,dark glockenspiel', texture: 'fx-robot:energetic,aggressive bowl-drone fx-static:dark,aggressive fx-sonar', transitions: 'fx-drop fx-sweep',
    },
    forms: SONG_FORMS, cycle: 'v8 h8', plays: { ...SONG, verse: { ...SONG.verse, arp: 0.35, pad: 0.35 } },
    harmony: { minor: ['1 2', '1 4 2 1', '1 7 2 6', '1 6 2 5', '1 3 2 6'], major: ['1 2', '1 2 7 2', '1 3 2 6', '1 7 2 5'], bars: 2, rich: 1, contrast: true },
    backbeat: [12, 28], loose: 0.1, late: { snare: 0, hat: 0 }, bass: 'odd',
    comp: { verse: ['uneven', 'lonely'], hook: ['uneven', 'ostinato'] }, arp: 120,
    lead: { tune: 'night', five: false, middle: 75, gate: 0.85, grace: 0 },
    duck: 0.3, sweep: ['pad', 'arp', 'texture'], reverb: { size: 190, decay: 4.5, damp: 6000, lowcut: 200 }, delay: { steps: 5, feedback: 48 },
    fx: { percussion: [['bitcrusher', { bits: 10, rate: 16000, mix: 30 }]], arp: [['phaser', { mix: 35, rate: 0.15 }]], chords: [['flanger', { mix: 25, rate: 0.08 }]], master: [['compressor', { threshold: -14, ratio: 1.6, attack: 30, release: 160 }]] },
  },
};

export const STYLE: Record<StyleId, Style> = {
  ...BASE,
  melodicrap: {
    ...BASE.trap, label: 'Melodic rap', about: 'A guitar or piano loop that sings, soft pads and trap drums that stay behind the voice.',
    bpm: [120, 165, 140], tonics: [1, 3, 5, 6, 8, 10, 0], light: ['major', 'minor', 'dorian'],
    usual: { ...BASE.trap.usual, mood: 'melancholic', energy: 0.55, bassWeight: 0.65, drumVariation: 0.5, melodyComplexity: 0.5 },
    harmony: { minor: ['6 7 1 5', '1 6 3 7', 'b6:maj7 b7 1:m7 b3', '6 3 7 1', '4:m7 b6:maj7 b3 b7', '1 5 6 4'], major: ['4:maj7 1 5 6', '6 4 1 5', '4:maj7 5 6:m7 1', '1 5 6 4'], bars: 2, rich: 1 },
    comp: { verse: ['riff', 'drift', 'three'], hook: ['three', 'ballad', 'drift'] }, lead: { ...BASE.trap.lead, middle: 74, grace: 0.1 },
    sweep: ['pad'], fx: { ...BASE.trap.fx, bass: [['tube', { drive: 5, mix: 30 }]] },
  },
  neosoul: {
    ...BASE.rnb, label: 'Neo-soul', about: 'Extended chords in the hands of a player, a round bass and drums that lean behind the beat.',
    bpm: [68, 102, 84], tonics: [1, 3, 5, 6, 8, 10, 11], light: ['dorian', 'major', 'mixolydian'],
    usual: { mood: 'chill', energy: 0.5, complexity: 0.68, swing: 0.42, seconds: 170, bassWeight: 0.55, drumVariation: 0.5, melodyComplexity: 0.5 },
    roles: without('texture', 'arp'),
    sounds: {
      ...BASE.rnb.sounds, drums: 'rnb seventies dusty:chill,melancholic', bass: 'bass-finger bass-fretless:romantic,dreamy bass-silk:dark,mysterious', chords: 'ep-velvet ep-bark ep-silk:romantic,dreamy',
      lead: 'gtr-neck lead-silk:dreamy,mysterious flute', counter: 'vibraphone strings-warm flute-alto', transitions: 'kit-rnb kit-motion',
    },
    harmony: {
      minor: ['1:m9 4:13 1:m9 4:13', 'b6:maj9 5:7#9 1:m9 1:m11', '4:m9 b7:13 b3:maj9 5:7b9', '1:m11 b3:maj9 b6:maj9 5:7#9', '2:m7b5 5:7b9 1:m9 4:9', 'b6:maj9 b7:13 5:m7 1:m11'],
      major: ['2:m9 5:13 3:m7 6:7b9', '4:maj9 3:7#9 6:m9 5:m9,1:13', '1:maj9 4:9 3:m7 6:m11', '4:maj9 4:m6 3:m7 6:m9', '2:m11 3:m7 4:maj9 5:7sus4'],
      bars: 1, rich: 2, contrast: true,
      pre: { minor: ['4:m9 5:7#9 b6:maj9 b7:13', 'b6:maj9 b6:maj9 5:7sus4 5:7b9'], major: ['2:m9 3:m7 4:maj9 5:7sus4', '4:maj9 4:m6 2:m9 5:13'] },
      bridge: { minor: ['b3:maj9 b6:maj9 2:m7b5 5:7#9', '4:m9 4:m9 b6:maj9 5:7b9'], major: ['b6:maj9 b7:13 1:maj9 1:maj9', '6:m9 2:9 2:m9 5:13'] },
    },
    loose: 0.24, late: { snare: 12, hat: 4 }, comp: { verse: ['rhodes', 'latenight'], hook: ['velvet', 'rhodes', 'comping'] }, shapes: 2, lead: { tune: 'soul', five: true, middle: 71, gate: 0.94, grace: 0.35 },
    reverb: { size: 80, decay: 1.4, predelay: 18, damp: 5600 }, delay: { steps: 6, feedback: 24 }, sweep: [],
    fx: { master: [['tape', { drive: 3, mix: 40 }], ['compressor', { threshold: -15, ratio: 1.6, attack: 30, release: 200 }]] },
  },
  altrnb: {
    ...BASE.rnb, label: 'Alternative R&B', about: 'Dark chords with a lot of air, a deep sub and sparse, wet drums.',
    bpm: [58, 140, 70], tonics: [0, 1, 3, 4, 6, 8, 10], dark: ['minor', 'phrygian', 'dorian'], light: ['minor', 'dorian', 'major'],
    usual: { mood: 'mysterious', energy: 0.42, complexity: 0.5, swing: 0.1, seconds: 180, bassWeight: 0.7, drumVariation: 0.4, melodyComplexity: 0.35 },
    roles: without('arp'),
    sounds: {
      ...BASE.rnb.sounds, drums: 'deepboom rnb', bass: 'bass-sub-warm bass-boom-clean bass-boom-deep:dark,cinematic', chords: 'ep-hollow ep-glass:dreamy,mysterious keys-poly:dark ep-phase', pad: 'pad-night pad-voices:mysterious,melancholic pad-haze pad-tape:chill,romantic',
      lead: 'lead-whistle lead-silk voice-cut:dark,mysterious pluck-reversed:mysterious', counter: 'choir-night pad-polar', texture: 'pad-space fx-surf:chill fx-wind', transitions: 'kit-motion',
    },
    harmony: {
      minor: ['1:m9 1:m9 b6:maj7 b6:maj7', '1:m9 b6:maj9 4:m9 4:m9', 'b6:maj7 1:m9 b7 4:m9', '1:m9 b3:maj7 b6:maj9 b2:maj7', '4:m9 1:m9 b6:maj9 5:m7'],
      major: ['4:maj9 6:m9 1:maj7 3:m7', '6:m9 4:maj9 2:m9 3:m7', '4:maj7 4:m6 1:maj7 1:maj7'], bars: 1, rich: 2, contrast: true,
    },
    backbeat: [8, 24], loose: 0.12, late: { snare: 6, hat: 0 }, bass: 'live', comp: { verse: ['lonely', 'latenight', 'riff'], hook: ['drift', 'velvet', 'latenight'] }, shapes: 2, lead: { tune: 'soul', five: true, middle: 73, gate: 0.96, grace: 0.1 },
    duck: 0.2, sweep: ['pad'], reverb: { size: 170, decay: 3.4, predelay: 36, damp: 4600, lowcut: 220 }, delay: { steps: 6, feedback: 42 },
    fx: { chords: [['chorus', { mix: 26 }]], master: [['compressor', { threshold: -15, ratio: 1.5, attack: 35, release: 200 }]] },
  },
  indie: {
    ...BASE.electropop, label: 'Indie', about: 'Strummed and picked guitars, an upright piano and a live kit in a small room.', genre: 'indie',
    bpm: [78, 140, 108], tonics: [0, 2, 4, 7, 9], dark: ['minor', 'dorian'], light: ['major', 'mixolydian'],
    usual: { mood: 'dreamy', energy: 0.55, complexity: 0.35, swing: 0, seconds: 180, bassWeight: 0.45, drumVariation: 0.5, melodyComplexity: 0.45 },
    roles: without('arp', 'texture'),
    sounds: {
      drums: 'studio seventies:chill,melancholic,dreamy rock:energetic,aggressive dusty:dark,mysterious', percussion: 'hands', bass: 'bass-finger bass-pick:energetic,aggressive', chords: 'gtr-steel gtr-clean', pad: 'strings-warm pad-tape', lead: 'gtr-clean gtr-chorus:dreamy', counter: 'cello glockenspiel', arp: 'gtr-nylon', texture: 'fx-room', transitions: 'kit-studio',
    },
    harmony: {
      minor: ['1 7 6 7', '1:m7 b3 b7 4', '6 3 7 1', '1 b6:maj7 b3 b7', '4:m7 1 b7 b3'], major: ['1 5 6 4', '1:add9 4:maj7', '1 3 4 4', '4:maj7 1 2:m7 5', '1 6 4 5', '1 1:maj7 6 4:add9', '1 4 6 5'], bars: 1, rich: 0, contrast: true,
      bridge: { minor: ['b6 b7 4:m7 5:m7', 'b3 b7 4 4:m'], major: ['6 5 4 4', '2 4 6 5', '4 4:m6 1 5'] },
    },
    loose: 0.16, late: { snare: 0, hat: 0 }, bass: 'live', comp: { verse: ['roll', 'duet', 'campfire'], hook: ['strum', 'campfire'] }, shapes: 0, lead: { tune: 'pop', five: true, middle: 71, gate: 0.95, grace: 0.15 },
    duck: 0, sweep: [], reverb: { size: 95, decay: 1.6, predelay: 12, damp: 6200 }, delay: { steps: 3, feedback: 22 },
    fx: { master: [['tape', { drive: 3, mix: 45 }], ['compressor', { threshold: -15, ratio: 1.7, attack: 25, release: 160 }]] },
  },
  pop: {
    ...BASE.electropop, label: 'Pop', about: 'Piano or guitar under a clear tune, a pre-chorus that lifts and a wide chorus.', genre: 'pop',
    bpm: [84, 128, 104], tonics: [0, 2, 4, 5, 7, 9, 10], dark: ['minor'], light: ['major', 'mixolydian'],
    usual: { mood: 'uplifting', energy: 0.62, complexity: 0.38, swing: 0, seconds: 180, bassWeight: 0.55, drumVariation: 0.45, melodyComplexity: 0.5 },
    harmony: {
      minor: ['6 3 7 1', '1 6 3 7', '4:m7 b6 b3 b7', '1 b7 b6:maj7 b7'], major: ['1 5 6 4', '6 4 1 5', '4 1 5 6', '1 5/7 6:m7 4', '4:add9 5 6:m7 1/3', '1 2:m7 6 4:add9'], bars: 1, rich: 0, contrast: true,
      pre: { minor: ['4 5 6 7', 'b6 b7 4:m7 5:m7'], major: ['2:m7 1/3 4 5', '4 5/7 6 5', '6 5 4 5'] }, bridge: { minor: ['b6 b7 1 b3', '4 1 b6 b7'], major: ['6 3 4 1/3', '2:m7 6 4 5:7sus4', 'b6 b7 1 1'] },
    },
    comp: { verse: ['ballad', 'nocturne', 'window'], hook: ['push', 'quarters', 'anthem'] }, lead: { tune: 'pop', five: true, middle: 73, gate: 0.92, grace: 0 }, shapes: 0, sweep: ['arp'], duck: 0.18,
  },
  cinematic: {
    ...BASE.experimental, label: 'Cinematic', about: 'Piano, strings and horns that build from almost nothing to a wide finish.', genre: 'cinematic',
    bpm: [60, 120, 84], tonics: [0, 2, 3, 5, 7, 9], dark: ['minor', 'harmonic', 'phrygian'], light: ['major', 'lydian', 'dorian'],
    usual: { mood: 'cinematic', energy: 0.62, complexity: 0.4, swing: 0, seconds: 170, bassWeight: 0.5, drumVariation: 0.4, melodyComplexity: 0.3 },
    roles: without('arp'),
    sounds: {
      drums: 'deepboom orchestra:cinematic,uplifting', percussion: 'orchestra', bass: 'bass-sub-warm bass-sub', chords: 'piano-concert piano-felt', pad: 'strings-ensemble strings-night:dark,mysterious', lead: 'violin horn', counter: 'cello horn', arp: 'harp', texture: 'pad-space fx-wind:dark,mysterious', transitions: 'kit-motion kit-orchestra',
    },
    forms: ['h8', 'i4 h8', 'i8 h8', 'i8 v8 h8 o4', 'i8 v8 p4 h8 o8', 'i8 v8 p4 h8 k8 h8 o8', 'i8 v16 p8 h8 k8 p4 h16 o8'], cycle: 'v8 p4 h8',
    plays: {
      intro: { chords: 0, texture: 0, pad: 0.45, lead: 0.5, transitions: 0 }, verse: { chords: 0, pad: 0, counter: 0.35, bass: 0.35, percussion: 0.55, texture: 0, transitions: 0, drums: 0.72 }, pre: { chords: 0, pad: 0, counter: 0.3, lead: 0.5, drums: 0.3, percussion: 0.2, bass: 0, transitions: 0 },
      hook: { drums: 0, percussion: 0.1, bass: 0, chords: 0, pad: 0, lead: 0, counter: 0.1, texture: 0, transitions: 0 }, bridge: { chords: 0, pad: 0, lead: 0, counter: 0, texture: 0, transitions: 0 }, breakdown: { chords: 0, lead: 0.3, texture: 0, pad: 0.5, transitions: 0 }, outro: { chords: 0, pad: 0, texture: 0, lead: 0.4, transitions: 0 },
    },
    harmony: {
      minor: ['1 6 3 7', '1 b6 4:m 5', '1 b3/5 b6 4:m', '1 7 6 4', '1 5:m/b7 b6 b3', '6 4 1 5'], major: ['1 5/7 6 4', '4 1/3 2:m7 5:sus4', '1 3 4 4:m', '6 4 1 5', '1:add9 b7 4/6 4'], bars: 2, rich: 0, contrast: true,
      pre: { minor: ['b6 b7 b6 5:sus4,5:', '4:m b6 b7 5:'], major: ['4 5 6 5:sus4', '2:m7 4 5:sus4 5'] },
    },
    backbeat: [8, 24], loose: 0.05, bass: 'live', comp: { verse: ['drift', 'ballad', 'nocturne'], hook: ['ostinato', 'quarters', 'eighths'] }, lead: { tune: 'long', five: false, middle: 73, gate: 1, grace: 0 },
    duck: 0, sweep: [], reverb: { size: 190, decay: 3.6, predelay: 30, damp: 5600, lowcut: 180 }, delay: { steps: 4, feedback: 26 },
    fx: { master: [['compressor', { threshold: -15, ratio: 1.5, attack: 40, release: 220 }]] },
  },
};

// ---------- moods ----------

export interface MoodSound {
  /** Wants the chords of a dark or of a light key. */
  light: boolean;
  /** Semitones the tune lies above or below where the style has it. */
  lift: number;
  /** Octaves the filters are opened or closed by. */
  open: number;
  /** How much more or less goes to the reverb, as a factor. */
  space: number;
  /** Added to the loudness of every struck note. */
  touch: number;
  /** Share of major chords that is liked in a progression. */
  major: number;
  contour: 'arch' | 'rise' | 'fall' | 'wave' | 'level';
}
export const MOOD: Record<GenMood, MoodSound> = {
  dark: { light: false, lift: -4, open: -0.9, space: 1, touch: 0, major: 0.3, contour: 'fall' },
  melancholic: { light: false, lift: -1, open: -0.5, space: 1.2, touch: -7, major: 0.45, contour: 'fall' },
  chill: { light: true, lift: -2, open: -0.4, space: 1, touch: -9, major: 0.5, contour: 'wave' },
  dreamy: { light: true, lift: 3, open: -0.1, space: 1.7, touch: -8, major: 0.6, contour: 'wave' },
  romantic: { light: true, lift: 0, open: 0, space: 1.3, touch: -5, major: 0.6, contour: 'arch' },
  uplifting: { light: true, lift: 3, open: 0.5, space: 1.1, touch: 4, major: 0.9, contour: 'rise' },
  energetic: { light: true, lift: 2, open: 0.7, space: 0.8, touch: 8, major: 0.7, contour: 'rise' },
  aggressive: { light: false, lift: -3, open: 0.6, space: 0.55, touch: 12, major: 0.3, contour: 'level' },
  cinematic: { light: false, lift: 0, open: 0.1, space: 1.8, touch: 0, major: 0.55, contour: 'arch' },
  mysterious: { light: false, lift: 1, open: -0.4, space: 1.6, touch: -5, major: 0.4, contour: 'wave' },
};

/** What the interface says about a style. */
export const STYLE_INFO = Object.fromEntries(Object.entries(STYLE).map(([id, s]) => [id, { label: s.label, about: s.about, bpm: { low: s.bpm[0], high: s.bpm[1], usual: s.bpm[2] } }])) as Record<StyleId, { label: string; about: string; bpm: { low: number; high: number; usual: number } }>;

/** The settings a style starts with. Another mood also chooses another kind of key. */
export function defaultsFor(style: StyleId, mood: GenMood = STYLE[style].usual.mood): GenSettings {
  const s = STYLE[style];
  return { style, bpm: s.bpm[2], tonic: s.tonics[0], mode: (MOOD[mood].light ? s.light : s.dark)[0], ...s.usual, acoustic: 0.5, space: 0.5, groove: 0.5, mood, roles: [...s.roles], sounds: {}, wants: [] };
}
