import { folder, held, named, plucked, short, tones, trembling, vsco } from '../orchestra.mjs';

const at = (path) => `Strings/Solo Violin/${path}`, lettered = (n) => named()(n.replace('_f', '_v2').replace('_p', '_v1'));

export default {
  rev: 1, channels: 'left', even: 0.7,
  files: [
    ...tones(folder('V', at('Arco Vib'), lettered), { 2: [64, 127, 1], 1: [1, 63, 2] }),
    ...tones(folder('V', at('spic'), named(12)), { 2: [64, 127, 1], 1: [1, 63, 2] }, { art: 'spiccato' }),
    // The highest pizzicato has no clear pitch.
    ...tones(folder('V', at('Pizz'), lettered), { 2: [1, 127, 1] }, { art: 'pizzicato', skip: /C7/ }),
    ...tones(folder('V', at('Trem'), named(12)), { 2: [1, 127, 2] }, { art: 'tremolo' }),
  ],
  defaults: { bits: 14 },
  arts: { sustain: held({ speak: 0.06, loop: { hold: true, from: 0.7, most: 3.5, to: 6 } }), tremolo: trembling(), spiccato: short(), pizzicato: plucked() },
  info: {
    name: 'Solo violin', short: 'Violin', family: 'strings', about: 'One violin, played with vibrato, with a bouncing bow, trembling, and plucked.',
    tags: ['solo', 'acoustic', 'classical', 'cinematic', 'vibrato'], range: [55, 100], home: 72, like: 'strings', gm: 40,
    limits: 'Plucked notes were recorded up to A6. Higher ones are tuned from there.',
  },
  source: vsco('One of two microphones.'),
  sound: { level: -9, borrow: true, release: 0.22, sense: 18, legato: [0.12, 0.05], voices: 12 },
};
