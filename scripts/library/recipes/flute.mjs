import { folder, held, named, short, tones, vsco } from '../orchestra.mjs';

export default {
  rev: 1, channels: 'left', even: 0.7, reach: 4,
  files: [
    ...tones(folder('V', 'Woodwinds/Flute/susvib', named(12)), { 1: [1, 127, 1] }),
    // No short notes were recorded below A. There the beginnings of the long ones stand in.
    ...tones(folder('V', 'Woodwinds/Flute/susvib', named(12)).filter((f) => f.midi < 69 && !f.rr), { 1: [1, 127, 1] }, { art: 'staccato', seconds: 0.4, fadeOut: 0.25 }),
    ...tones(folder('V', 'Woodwinds/Flute/stac', named(12)), { 2: [1, 84, 1], 3: [85, 127, 2] }, { art: 'staccato' }),
  ],
  defaults: { bits: 14 },
  arts: { sustain: held({ loop: { hold: true, from: 0.6, most: 3.2, to: 5.5 } }), staccato: short() },
  info: {
    name: 'Flute', short: 'Flute', family: 'woodwind', about: 'One concert flute, with long notes and short tongued ones.',
    tags: ['solo', 'acoustic', 'classical', 'cinematic', 'vibrato'], range: [60, 99], home: 76, like: 'lead', gm: 73,
    limits: 'Long notes were recorded at one loudness. Short notes below the A above middle C are the beginnings of long ones.',
  },
  source: vsco('One of two microphones.'),
  sound: { level: 0, release: 0.14, sense: 16, legato: [0.08, 0.04], voices: 12 },
};
