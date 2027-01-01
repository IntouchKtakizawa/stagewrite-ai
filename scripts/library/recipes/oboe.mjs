import { folder, held, named, short, tones, vsco } from '../orchestra.mjs';

export default {
  rev: 1, channels: 'right', even: 0.7,
  files: [
    ...tones(folder('V', 'Woodwinds/Oboe/Vib', named(12)), { 3: [64, 127, 1], 1: [1, 63, 2] }),
    ...tones(folder('V', 'Woodwinds/Oboe/Stacc', named(12)), { 3: [64, 127, 1], 1: [1, 63, 2] }, { art: 'staccato' }),
  ],
  defaults: { bits: 14 },
  arts: { sustain: held({ loop: { hold: true, from: 0.6, most: 3.2, to: 5.5 } }), staccato: short(0.6) },
  info: {
    name: 'Oboe', short: 'Oboe', family: 'woodwind', about: 'One oboe, with long notes and short tongued ones.',
    tags: ['solo', 'acoustic', 'classical', 'cinematic', 'vibrato'], range: [58, 91], home: 70, like: 'lead', gm: 68,
  },
  source: vsco('The stronger of two microphones.'),
  sound: { level: 0, release: 0.13, sense: 16, legato: [0.08, 0.04], voices: 12 },
};
