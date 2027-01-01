import { folder, held, named, plucked, short, tones, trembling, vsco } from '../orchestra.mjs';

/** Who plays which keys. Each key belongs to one group only, or its colour would change from note to note. */
const GROUPS = [
  { at: 'Strings/Solo Contrabass', sus: 'SusVib', spic: 'Spic', pizz: 'Pizz', trem: 'Trem', from: 28, to: 34, loud: 3, short: 3 },
  { at: 'Strings/Cello Section', sus: 'susvib', spic: 'spic', pizz: 'pizzT', trem: 'trem', from: 36, to: 53, loud: 3, short: 2 },
  { at: 'Strings/Viola Section', sus: 'susvib', spic: 'spic', pizz: 'pizz', trem: 'trem', from: 55, to: 59, loud: 2, short: 2 },
  { at: 'Strings/Violin Section', sus: 'susVib', spic: 'Spic', pizz: 'Pizz', trem: 'Trem', from: 62, to: 90, loud: 2, short: 2 },
];
const SOFT = [1, 63], LOUD = [64, 127];
/** Files of one way of playing from all groups. */
const all = (way, layers, art) => GROUPS.flatMap((g) => tones(folder('V', `${g.at}/${g[way]}`, named(12)).filter((f) => f.midi >= g.from && f.midi <= g.to), layers(g), { part: g.at, ...(art ? { art } : {}) }));

export default {
  rev: 1, channels: 2, even: 0.7,
  files: [
    ...all('sus', (g) => ({ [g.loud]: [...LOUD, 1], 1: [...SOFT, 2] })),
    ...all('spic', (g) => ({ [g.short]: [...LOUD, 2], 1: [...SOFT, 3] }), 'spiccato'),
    ...all('pizz', (g) => ({ [g.short]: [1, 127, 2] }), 'pizzicato'),
    // The lowest notes the double bass trembles on have no clear pitch.
    ...all('trem', () => ({ 2: [1, 127, 3] }), 'tremolo').filter((f) => f.midi >= 36),
  ],
  defaults: { bits: 14 },
  arts: {
    sustain: held({ speak: 0.08, loop: { hold: true, from: 0.7, most: 3, to: 4.4, solo: false } }), tremolo: trembling({ speak: 0.06, loop: { hold: true, from: 0.6, most: 2.4, to: 3.4, solo: false } }),
    spiccato: short(0.6), pizzicato: plucked(1.1),
  },
  info: {
    name: 'String section', short: 'Strings', family: 'strings', about: 'The cello, viola and violin sections of one library, each on the keys where it is at home. The lowest keys are a single double bass, because no bass section was recorded.',
    tags: ['ensemble', 'acoustic', 'classical', 'cinematic', 'pop', 'vibrato'], range: [28, 90], home: 64, like: 'strings', gm: 48,
    limits: 'Trembling notes below the low C of the cellos are tuned down from it.',
  },
  source: vsco('Four instruments put together on one keyboard.'),
  sound: { level: -7, release: 0.35, sense: 18, legato: [0.16, 0.09], voices: 40 },
};
