import { folder, held, named, plucked, short, tones, vsco } from '../orchestra.mjs';

export default {
  rev: 1, channels: 'right', even: 0.7,
  files: [
    ...tones(folder('V', 'Strings/Solo Contrabass/SusVib', named(12)), { 3: [64, 127, 1], 1: [1, 63, 2] }),
    ...tones(folder('V', 'Strings/Solo Contrabass/Spic', named(12)), { 1: [1, 127, 1] }, { art: 'spiccato' }),
    ...tones(folder('V', 'Strings/Solo Contrabass/Pizz', named(12)), { 1: [1, 127, 1] }, { art: 'pizzicato' }),
  ],
  defaults: { bits: 14 },
  arts: { sustain: held(), spiccato: short(0.7), pizzicato: plucked(2) },
  info: {
    name: 'Double bass, bowed', short: 'Contrabass', family: 'strings', about: 'One orchestral double bass: long bows, a bouncing bow, and plucked.',
    tags: ['solo', 'acoustic', 'classical', 'cinematic'], range: [28, 63], home: 43, like: 'strings', gm: 43,
  },
  source: vsco('The stronger of two microphones.'),
  sound: { level: -7, borrow: true, release: 0.28, sense: 18, legato: [0.14, 0.06], voices: 12 },
};
