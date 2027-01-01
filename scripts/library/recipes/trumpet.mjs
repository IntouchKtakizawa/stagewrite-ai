import { folder, held, named, short, tones, vsco } from '../orchestra.mjs';

export default {
  rev: 1, channels: 'left', even: 0.7,
  files: [
    ...tones(folder('V', 'Brass/Trumpet/susvib', named(12)), { 2: [64, 127, 1], 1: [1, 63, 2] }),
    ...tones(folder('V', 'Brass/Trumpet/stac', named(12)), { 2: [1, 84, 1], 3: [85, 127, 2] }, { art: 'staccato' }),
  ],
  defaults: { bits: 14 },
  arts: { sustain: held({ loop: { hold: true, from: 0.6, most: 3, to: 5 } }), staccato: short() },
  info: {
    name: 'Trumpet', short: 'Trumpet', family: 'brass', about: 'One trumpet without a mute, with a light vibrato on long notes, and short tongued notes.',
    tags: ['solo', 'acoustic', 'classical', 'cinematic', 'jazz', 'vibrato'], range: [53, 86], home: 67, like: 'lead', gm: 56,
  },
  source: vsco('One of two microphones.'),
  sound: { level: -9, release: 0.14, sense: 20, legato: [0.08, 0.04], voices: 12 },
};
