const SHA = '7f9e4b50cf48d03092cbcb8091c77bc67cd81409', base = `https://raw.githubusercontent.com/sgossner/VCSL/${SHA}/Idiophones/Struck%20Idiophones/Tubular%20Bells%202/`;
// The note that is heard is not in the sound of a tubular bell: the ear puts it an octave below the fourth partial.
// How far that one is from its place, in semitones, was measured in each recording.
const KEYS = [['C4', 60, 0.05, 1], ['D4', 62, 0.03, 2], ['E4', 64, 0.06, 1], ['F4', 65, 0.06, 1], ['G4', 67, 0.04, 1], ['A4', 69, 0.03, 1], ['B4', 71, 0.09, 1], ['C5', 72, 0.08, 1], ['D5', 74, 0.08, 1], ['E5', 76, 0.13, 2], ['F5', 77, 0.07, 1]];
const SOFT = { D5: 2, F4: 2, F5: 2 };

export default {
  rev: 1, channels: 1, even: true,
  files: KEYS.flatMap(([n, midi, sharp, take]) => [
    { url: `${base}TB_hit_${n}_v4_${take}.wav`, midi, vel: [70, 127], tier: [60, 64, 67, 71, 74, 77].includes(midi) ? 1 : 2, tune: -sharp },
    { url: `${base}TB_hit_${n}_v2_${SOFT[n] ?? 1}.wav`, midi, vel: [1, 69], tier: [60, 64, 67, 71, 74, 77].includes(midi) ? 2 : 3, tune: -sharp },
  ]),
  defaults: { seconds: 10, fadeOut: 3 },
  info: {
    name: 'Tubular bells', short: 'Tubular', family: 'bell', about: 'Orchestral chimes struck with a mallet, left to ring.',
    tags: ['orchestral', 'cinematic', 'christmas', 'acoustic'], range: [57, 80], home: 67, like: 'vibraphone', gm: 14,
  },
  source: { title: 'Versilian Community Sample Library: Tubular Bells 2', author: 'Versilian Studios', url: 'https://github.com/sgossner/VCSL', version: SHA.slice(0, 12), licence: 'CC0-1.0', credit: 'Tubular bells from the Versilian Community Sample Library', changes: 'Tuned by their strike note, cut after ten seconds, in mono, evened out and stored as 16-bit FLAC.' },
  sound: { level: -7.5, borrow: true, release: 1.2, rings: true, sense: 28, voices: 24 },
};
