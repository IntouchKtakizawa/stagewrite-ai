import { folder, held, named, short, tones, vsco } from '../orchestra.mjs';

export default {
  rev: 1, channels: 'left', even: 0.7, reach: 4,
  files: [
    ...tones(folder('V', 'Brass/F Horn/sus', named(12)), { 2: [51, 92, 1], 1: [1, 50, 1], 3: [93, 127, 2] }),
    ...tones(folder('V', 'Brass/F Horn/stac', named(12)), { 2: [1, 127, 1] }, { art: 'staccato' }),
  ],
  defaults: { bits: 14 },
  arts: { sustain: held({ speak: 0.06 }), staccato: short() },
  info: {
    name: 'French horn', short: 'Horn', family: 'brass', about: 'One horn in F, with long notes held straight and short tongued ones.',
    tags: ['solo', 'acoustic', 'classical', 'cinematic'], range: [33, 79], home: 53, like: 'lead', gm: 60,
    limits: 'Nothing was recorded between middle C and the D more than an octave above it, so the keys between are tuned from up to seven semitones away. The highest keys were recorded at one loudness only.',
  },
  source: vsco('One of two microphones.'),
  sound: { level: 0, release: 0.18, sense: 20, legato: [0.08, 0.04], voices: 12 },
};
