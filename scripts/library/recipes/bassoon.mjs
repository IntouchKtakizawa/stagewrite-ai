import { folder, held, named, short, tones, vsco } from '../orchestra.mjs';

export default {
  rev: 1, channels: 'left', even: 0.7, reach: 4,
  files: [
    // Below the G of the bass stave only notes without vibrato were recorded.
    ...tones(folder('V', 'Woodwinds/Bassoon/sus', named(12)).filter((f) => f.midi < 43), { 2: [64, 127, 1], 1: [1, 63, 2] }),
    ...tones(folder('V', 'Woodwinds/Bassoon/vib', named(12)), { 2: [64, 127, 1], 1: [1, 63, 2] }),
    ...tones(folder('V', 'Woodwinds/Bassoon/stac', named(12)), { 2: [1, 127, 1] }, { art: 'staccato' }),
  ],
  defaults: { bits: 14 },
  arts: { sustain: held({ loop: { hold: true, from: 0.6, most: 3.2, to: 5.5 } }), staccato: short(0.6) },
  info: {
    name: 'Bassoon', short: 'Bassoon', family: 'woodwind', about: 'One bassoon, with long notes and short tongued ones.',
    tags: ['solo', 'acoustic', 'classical', 'cinematic', 'vibrato'], range: [34, 76], home: 50, like: 'lead', gm: 70,
  },
  source: vsco('One of two microphones.'),
  sound: { level: 0, release: 0.13, sense: 16, legato: [0.08, 0.04], voices: 12 },
};
