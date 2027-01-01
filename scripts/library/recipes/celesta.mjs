const base = 'https://github.com/miskibin/synkopa/releases/download/samples-celesta-v1/';
// The maker's pack needs an account at Freesound. This copy holds the same files, and its licence file.
const KEYS = [4, 5, 6, 7].flatMap((o) => [['C', 0], ['E', 4], ['Gs', 8]].map(([n, s]) => [`${n}${o}`, 12 * (o + 1) + s]));

export default {
  rev: 1, channels: 2, even: true,
  files: [
    ...KEYS.flatMap(([n, midi]) => [['hard', [72, 127], 1], ['soft', [1, 71], 2]].map(([l, vel, tier]) => ({ url: `${base}celesta-${n}-${l}.wav`, midi, vel, tier, seconds: midi < 84 ? 5 : 3.5 }))),
    { url: `${base}celesta-mech.wav`, midi: 72, art: 'release', tier: 2, keys: [0, 127], channels: 1 },
  ],
  defaults: { fadeOut: 0.8 },
  info: {
    name: 'Celesta', family: 'bell', about: 'A keyboard whose hammers strike steel plates over wooden boxes. Every fourth key was recorded, at two loudnesses.',
    tags: ['orchestral', 'acoustic', 'christmas', 'cinematic'], range: [60, 108], home: 84, like: 'vibraphone', gm: 8,
  },
  source: { title: 'Celeste Samples (Freesound pack 6166)', author: 'stamperadam', url: 'https://freesound.org/people/stamperadam/packs/6166/', version: '6166', licence: 'CC0-1.0', credit: 'Celesta by stamperadam on Freesound', changes: 'Tuned, evened out and stored as 16-bit FLAC.' },
  sound: { level: -4, borrow: true, release: 0.3, sense: 22, releaseLevel: -14, voices: 32 },
};
