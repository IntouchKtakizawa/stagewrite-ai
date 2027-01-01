import { folder, held, named, short, tones, vsco } from '../orchestra.mjs';

/** The highest long note is named F sharp, but an F was played. */
const read = (n) => { const f = named(12)(n); return f && (f.midi === 90 ? { ...f, midi: 89 } : f); };

export default {
  rev: 1, channels: 'left', even: 0.7,
  files: [
    ...tones(folder('V', 'Woodwinds/Clarinet/susLong', read), { 2: [51, 92, 1], 1: [1, 50, 2], 3: [93, 127, 2] }),
    ...tones(folder('V', 'Woodwinds/Clarinet/stac', named(12)), { 2: [1, 127, 1] }, { art: 'staccato' }),
  ],
  defaults: { bits: 14 },
  arts: { sustain: held(), staccato: short(0.6) },
  info: {
    name: 'Clarinet', short: 'Clarinet', family: 'woodwind', about: 'One clarinet, with long notes held straight and short tongued ones.',
    tags: ['solo', 'acoustic', 'classical', 'cinematic', 'jazz'], range: [50, 93], home: 67, like: 'lead', gm: 71,
  },
  source: vsco('One of two microphones.'),
  sound: { level: -6, release: 0.13, sense: 20, legato: [0.08, 0.04], voices: 12 },
};
