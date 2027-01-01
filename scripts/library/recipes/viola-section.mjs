import { folder, held, named, plucked, short, tones, vsco } from '../orchestra.mjs';

export default {
  rev: 1, channels: 'left', even: 0.7,
  files: [
    ...tones(folder('V', 'Strings/Viola Section/susvib', named(12)), { 2: [64, 127, 1], 1: [1, 63, 2] }),
    ...tones(folder('V', 'Strings/Viola Section/spic', named(12)), { 2: [1, 127, 1] }, { art: 'spiccato' }),
    ...tones(folder('V', 'Strings/Viola Section/pizz', named(12)), { 2: [1, 127, 2] }, { art: 'pizzicato' }),
  ],
  defaults: { bits: 14 },
  arts: { sustain: held({ speak: 0.08, loop: { hold: true, from: 0.7, most: 2.8, to: 4, solo: false } }), spiccato: short(0.6), pizzicato: plucked(1.1) },
  info: {
    name: 'Viola section', short: 'Violas', family: 'strings', about: 'A group of violas with vibrato, with a bouncing bow, and plucked.',
    tags: ['ensemble', 'acoustic', 'classical', 'cinematic', 'vibrato'], range: [48, 87], home: 62, like: 'strings', gm: 41,
  },
  source: vsco('One of two microphones.'),
  sound: { level: -9.5, borrow: true, release: 0.3, sense: 18, legato: [0.16, 0.09], voices: 24 },
};
