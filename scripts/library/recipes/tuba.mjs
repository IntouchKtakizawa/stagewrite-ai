import { folder, held, named, short, tones, vsco } from '../orchestra.mjs';

export default {
  rev: 1, channels: 'right', even: 0.7, reach: 4,
  files: [
    // One loud note was not held long enough.
    ...tones(folder('V', 'Brass/Tuba/sus', named(12)), { 2: [51, 92, 1], 1: [1, 50, 1], 3: [93, 127, 2] }, { skip: /F1_v3/ }),
    // The lowest short note is the beginning of a long one.
    ...tones(folder('V', 'Brass/Tuba/sus', named(12)).filter((f) => f.midi === 29 && f.v === 1), { 1: [1, 127, 1] }, { art: 'staccato', seconds: 0.4, fadeOut: 0.25 }),
    ...tones(folder('V', 'Brass/Tuba/stac', named(12)).filter((f) => f.rr < 2), { 2: [1, 127, 1] }, { art: 'staccato' }),
  ],
  defaults: { bits: 14 },
  arts: { sustain: held({ loop: { hold: true, from: 0.5, least: 1, most: 3.2, to: 5.5 } }), staccato: short() },
  info: {
    name: 'Tuba', short: 'Tuba', family: 'brass', about: 'One tuba, with long notes held straight and short tongued ones.',
    tags: ['solo', 'acoustic', 'classical', 'cinematic'], range: [29, 64], home: 41, like: 'lead', gm: 58,
    limits: 'The lowest and the highest keys were recorded at one loudness only.',
  },
  source: vsco('The stronger of two microphones.'),
  sound: { level: -7.5, release: 0.16, sense: 18, legato: [0.08, 0.04], voices: 12 },
};
