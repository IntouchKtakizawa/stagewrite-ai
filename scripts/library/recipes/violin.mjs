import { folder, named, shaOf, tones } from '../orchestra.mjs';

const at = (path) => `Strings/Solo Violin/${path}`, soft = (read) => (n) => read(n.replace('_f', '_v2').replace('_p', '_v1'));

export default {
  rev: 1, channels: 'left',
  files: [
    ...tones(folder('V', at('Arco Vib'), soft(named())), { 2: [64, 127, 1], 1: [1, 63, 2] }, {}),
    ...tones(folder('V', at('spic'), named(12)), { 2: [64, 127, 1], 1: [1, 63, 2] }, { art: 'spiccato' }),
    // The highest pizzicato has no clear pitch.
    ...tones(folder('V', at('Pizz'), soft(named())), { 2: [1, 127, 1] }, { art: 'pizzicato', skip: /C7/ }),
    ...tones(folder('V', at('Trem'), named(12)), { 2: [1, 127, 2] }, { art: 'tremolo' }),
  ],
  defaults: { bits: 14 },
  arts: {
    sustain: { slow: true, speak: 0.06, seconds: 12, tuneOver: [0.3, 3], loop: { hold: true, from: 0.7, most: 3.5, to: 6.5 }, heard: [0.25, 1] },
    tremolo: { slow: true, speak: 0.05, seconds: 7, tuneOver: [0.2, 3], loop: { hold: true, from: 0.6, to: 5, most: 3, solo: false }, heard: [0.25, 1] },
    spiccato: { seconds: 0.7, fadeOut: 0.2, tuneOver: [0.03, 0.3], heard: [0.005, 0.2] }, pizzicato: { seconds: 1.3, fadeOut: 0.5, tuneOver: [0.04, 0.4], heard: [0.005, 0.2] },
  },
  info: {
    name: 'Solo violin', short: 'Violin', family: 'strings', about: 'One violin, played with vibrato, with a bouncing bow, trembling, and plucked.',
    tags: ['solo', 'acoustic', 'classical', 'cinematic', 'vibrato'], range: [55, 100], home: 72, like: 'strings', gm: 40,
  },
  source: { title: 'VSCO 2 Community Edition', author: 'Versilian Studios, recorded by Sam Gossner and Simon Dalzell', url: 'https://github.com/sgossner/VSCO-2-CE', version: shaOf('V').slice(0, 12), licence: 'CC0-1.0', credit: 'VSCO 2 Community Edition by Versilian Studios', changes: 'One channel, shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits.' },
  sound: { level: 0, release: 0.22, sense: 18, legato: [0.12, 0.05], voices: 12 },
};
