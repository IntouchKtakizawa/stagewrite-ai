import { from, keyOf } from '../karoryfer.mjs';
const SHA = 'ac9e859564bda286ab5ec672d00ff1aa2fef2895', at = from('meatbass', SHA);
const KEYS = ['c1', 'eb1', 'gb1', 'a1', 'c2', 'eb2', 'gb2', 'a2', 'c3', 'eb3', 'gb3', 'a3', 'c4'];
/** The layer that was recorded, the loudness it answers to, and the quality each of its takes belongs to. */
const LAYERS = [[1, [1, 32], [2, 3, 3]], [2, [33, 64], [3, 3, 3]], [3, [65, 96], [1, 2, 3, 3]], [4, [97, 127], [2, 3, 3]]];

export default {
  rev: 1, channels: 1, keepOdd: 0.4,
  files: LAYERS.flatMap(([v, vel, tiers]) => KEYS.flatMap((n) => tiers.map((tier, i) => ({ url: at(`pizz/${n}_vl${v}_rr${i + 1}`), midi: keyOf(n), vel, tier, ...(n === 'c4' && v > 2 ? { tune: 'sustain' } : { tuneAt: keyOf(n) < 48 ? 0.5 : 0.15 }) })))),
  // The attack of a low string is sharp, so its pitch is taken where it has settled. High notes have died
  // away by then, and hard strokes on the highest have no clear pitch: they get that of the soft ones.
  defaults: { lowStart: true, seconds: 4.6, fadeOut: 0.6 },
  info: {
    name: 'Upright bass', short: 'Upright', family: 'bass', about: 'An Otto Rubner double bass from 1958, plucked with the fingers. It is tuned in fifths, like a cello an octave lower.',
    tags: ['acoustic', 'jazz', 'folk', 'swing', 'blues'], range: [24, 62], home: 36, strings: [24, 31, 38, 45], like: 'bass', gm: 32,
  },
  source: { title: 'Meatbass', author: 'Karoryfer Lecolds, played by D. Smolken, recorded by Ludwik Zamenhof', url: 'https://github.com/sfzinstruments/karoryfer.meatbass', version: SHA.slice(0, 12), licence: 'CC0-1.0', changes: 'The plucked notes, up to four takes, tuned, shortened, evened out and stored as 16-bit FLAC.' },
  sound: { level: -4.5, release: 0.16, sense: 24, voices: 8, mono: 'all' },
};
