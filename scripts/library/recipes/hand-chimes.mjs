const SHA = '7f9e4b50cf48d03092cbcb8091c77bc67cd81409', base = `https://raw.githubusercontent.com/sgossner/VCSL/${SHA}/Idiophones/Struck%20Idiophones/Hand%20Chimes/`;
// Its names are an octave below the usual ones.
const KEYS = [['C3', 60], ['D3', 62], ['E3', 64], ['F#3', 66], ['G#3', 68], ['A#3', 70], ['C4', 72], ['D4', 74], ['E4', 76], ['F#4', 78], ['G#4', 80], ['A4', 81], ['C5', 84], ['D5', 86], ['E5', 88], ['F#5', 90], ['G#5', 92], ['A#5', 94], ['C6', 96]];

export default {
  rev: 1, channels: 2, even: true,
  files: KEYS.map(([n, midi]) => ({ url: `${base}sus_${encodeURIComponent(n)}_r01_main.wav`, midi, seconds: midi < 72 ? 10 : midi < 84 ? 8 : 6 })),
  defaults: { fadeOut: 1.5 },
  info: {
    name: 'Hand chimes', family: 'bell', about: 'Square metal tubes with a clapper, held in the hand. They are close to handbells but softer, almost a pure tone.',
    tags: ['acoustic', 'choir', 'christmas', 'ambient'], range: [57, 98], home: 72, like: 'vibraphone', gm: 14,
    limits: 'One loudness was recorded.',
  },
  source: { title: 'Versilian Community Sample Library: Hand Chimes', author: 'Versilian Studios', url: 'https://github.com/sgossner/VCSL', version: SHA.slice(0, 12), licence: 'CC0-1.0', credit: 'Hand chimes from the Versilian Community Sample Library', changes: 'Tuned, shortened, evened out and stored as 16-bit FLAC.' },
  sound: { level: -7.5, borrow: true, release: 0.6, rings: true, sense: 24, voices: 32 },
};
