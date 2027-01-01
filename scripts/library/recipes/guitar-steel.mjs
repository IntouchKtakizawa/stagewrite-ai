import { archtop } from '../karoryfer.mjs';

export default {
  ...archtop('acoustic', 1, 'The sound of the microphone'),
  info: {
    name: 'Steel-string archtop', short: 'Archtop', family: 'guitar', about: 'An archtop guitar with steel strings, recorded with a microphone. It is not a flat-top guitar, and has less bass and a shorter ring than one.',
    tags: ['acoustic', 'folk', 'jazz', 'pop', 'singer-songwriter'], range: [40, 84], home: 52,
    strings: [40, 45, 50, 55, 59, 64], like: 'guitar-clean', gm: 25, limits: 'Palm mutes were not recorded.',
  },
  sound: { level: -6.5, release: 0.14, sense: 24, releaseLevel: 4, voices: 24, mono: 'string' },
};
