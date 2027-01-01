import { folder, held, named, short, tones, vsco } from '../orchestra.mjs';

export default {
  rev: 1, channels: 'right', even: 0.7, reach: 4,
  files: [
    ...tones(folder('V', 'Brass/Tenor Trombone/sus', named(12)), { 2: [51, 92, 1], 1: [1, 50, 2], 3: [93, 127, 2] }),
    ...tones(folder('V', 'Brass/Tenor Trombone/stac', named(12)), { 2: [1, 84, 1], 4: [85, 127, 2] }, { art: 'staccato' }),
  ],
  defaults: { bits: 14 },
  arts: { sustain: held(), staccato: short() },
  info: {
    name: 'Trombone', short: 'Trombone', family: 'brass', about: 'One tenor trombone, with long notes held straight and short tongued ones.',
    tags: ['solo', 'acoustic', 'classical', 'cinematic', 'jazz'], range: [34, 69], home: 53, like: 'lead', gm: 57,
  },
  source: vsco('The stronger of two microphones.'),
  sound: { level: -8.5, release: 0.15, sense: 20, legato: [0.08, 0.04], voices: 12 },
};
