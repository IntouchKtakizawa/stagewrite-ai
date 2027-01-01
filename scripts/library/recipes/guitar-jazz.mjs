import { archtop } from '../karoryfer.mjs';

export default {
  ...archtop('electric', 2, 'The sound of the pickup'),
  info: {
    name: 'Jazz guitar', short: 'Jazz', family: 'guitar', about: 'An archtop guitar heard through its magnetic pickup, without an amplifier. The same strokes as the steel-string archtop, which is the sound of the microphone.',
    tags: ['electric', 'jazz', 'soul', 'lofi', 'clean'], range: [40, 84], home: 52,
    strings: [40, 45, 50, 55, 59, 64], like: 'guitar-jazz', gm: 26, limits: 'Palm mutes were not recorded.',
  },
  sound: { level: -9, release: 0.14, sense: 22, releaseLevel: 4, voices: 24, mono: 'string' },
};
