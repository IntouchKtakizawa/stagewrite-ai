import { folder, pad, shaOf } from '../orchestra.mjs';

/** `sn_b_vl3_rr2.wav`, always from the pair of microphones above the kit. */
const above = (path, most = 3) => folder('R', `Samples/${path}/oh`, (n) => { const m = n.match(/_[vd]l(\d+)_rr(\d)\./); return m && Number(m[2]) <= most ? { v: Number(m[1]), rr: Number(m[2]) } : null; });
const HATS = 1, STIR = 2;

export default {
  rev: 1, channels: 2, keepLevels: true, balance: { key: 38, share: 0.5 },
  files: [
    ...pad(36, above('kick_24/kick', 2), [[3], [7], [10], [13]], { seconds: 0.9, also: { 35: -1 } }),
    ...pad(38, above('snare_14/brush', 4), [[2], [4], [6], [8]], { seconds: 0.7 }),
    ...pad(39, above('snare_14/bdig', 2), [[3], [5]], { seconds: 0.6, now: 1 }),
    ...pad(40, above('snare_14/bstir', 2), [[2], [3]], { seconds: 2, now: 1, fadeOut: 0.9, choke: STIR }),
    ...pad(37, above('snare_14/sidestick', 2), [[2], [4]], { seconds: 0.6, now: 1 }),
    ...pad(42, above('hihat_14/cl_brush'), [[1], [3], [5]], { seconds: 0.5, choke: HATS, also: { 54: 0 } }),
    ...pad(44, above('hihat_14/chik', 2), [[1], [3], [5]], { seconds: 0.5, choke: HATS, now: 1 }),
    ...pad(46, above('hihat_14/open_brush', 2), [[1], [3], [4]], { seconds: 1.8, choke: HATS, now: 1, fadeOut: 1.2 }),
    ...pad(41, above('tom_22/brush', 2), [[2], [4], [5]], { seconds: 1.2, now: 1 }),
    ...pad(43, above('tom_18/brush', 2), [[2], [4], [5]], { seconds: 1.1, now: 1 }),
    ...pad(45, above('tom_15/brush', 2), [[2], [4], [5]], { seconds: 1, now: 1, also: { 47: 1 } }),
    ...pad(48, above('tom_14/brush', 2), [[2], [4], [5]], { seconds: 1, now: 1, also: { 50: 2 } }),
    ...pad(51, above('ride_22/brush', 2), [[1], [2], [4]], { seconds: 2.5, now: 1, fadeOut: 1.8, also: { 59: 0 } }),
    ...pad(53, above('ride_22/bl', 1), [[1], [2], [3]], { seconds: 2, now: 1, fadeOut: 1.2, also: { 56: 0 } }),
    ...pad(49, above('crash_17/brush', 1), [[1], [3], [4]], { seconds: 2.8, now: 1, fadeOut: 1.8, also: { 52: -2, 55: 3 } }),
    ...pad(57, above('crash_sizzle_17/brush', 1), [[1], [3], [4]], { seconds: 2.5, now: 1, fadeOut: 1.7, also: { 58: 0 } }),
  ],
  defaults: { unpitched: true, fadeOut: 0.25, floor: -60, bits: 14 },
  info: {
    name: 'Brush kit', short: 'Brushes', family: 'drums', about: 'A large old kit played with brushes, heard from above. The key above the snare stirs the brushes round on the head.',
    tags: ['acoustic', 'jazz', 'ballad', 'brushes'], range: [35, 59], home: 38, like: 'drums', gm: 0,
    limits: 'The side stick and the bell of the ride are played with sticks. There are no hand claps or cowbell: their keys play the nearest thing in the kit.',
  },
  source: { title: 'Big Rusty Drums', author: 'Karoryfer Samples', url: 'https://github.com/sfzinstruments/karoryfer.big-rusty-drums', version: shaOf('R').slice(0, 12), licence: 'CC0-1.0', credit: 'Big Rusty Drums by Karoryfer Samples', changes: 'The brushes from the pair of microphones above the kit. Shortened, evened out and stored as FLAC with 14 bits.' },
  sound: { level: 0, release: 0.25, rings: true, sense: 24, voices: 32 },
};
