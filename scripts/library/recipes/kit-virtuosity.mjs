import { folder, pad, shaOf } from '../orchestra.mjs';

const mid = (piece, what, most = 4) => folder('D', `Samples/mid/${piece}`, (n) => { const m = n.match(new RegExp(`^mid_${what}_vl(\\d+)(?:_rr(\\d))?\\.`)); return m && Number(m[2] ?? 1) <= most ? { v: Number(m[1]), rr: Number(m[2] ?? 1) } : null; });
const hand = (what, name) => folder('D', `Samples/perc/mid/${what}`, (n) => { const m = n.match(new RegExp(`^${name}(?:_v(\\d))?_rr(\\d+)_`)); return m && Number(m[2]) <= 3 ? { v: Number(m[1] ?? 1), rr: Number(m[2]) } : null; });
/** From four numbers in a row on: where every stroke has its own number, neighbours are the takes of one loudness. */
const run = (from, n = 4) => Array.from({ length: n }, (_, i) => from + i), ONE = [[1], [2], [3], [4]], HATS = 1;

export default {
  rev: 1, channels: 2, keepLevels: true, balance: { key: 38, share: 0.6 },
  files: [
    ...pad(36, mid('kick', 'kick_snon'), ONE, { seconds: 1.1, also: { 35: -1 } }),
    ...pad(38, mid('snare', 'snare_center'), [run(2), run(8), run(14), run(20), run(26), run(33)], { first: 3, seconds: 1.1, also: { 39: 0 } }),
    ...pad(37, mid('snare', 'snare_crossstick'), [run(2, 3), run(6, 3), run(10, 3), run(14, 3)], { seconds: 0.8 }),
    ...pad(40, mid('snare', 'snare_rimshot'), [run(1, 3), run(4, 3), run(7, 3), run(10, 3)], { seconds: 1.1, now: 1 }),
    ...pad(42, mid('hh', 'hh_closed'), ONE, { seconds: 0.6, choke: HATS }),
    ...pad(44, mid('hh', 'hh_pedal'), [[1], [2], [3]], { seconds: 0.6, choke: HATS, now: 1 }),
    ...pad(46, mid('hh', 'hh_open'), ONE, { seconds: 2.6, choke: HATS, now: 1, fadeOut: 1.2 }),
    ...pad(43, mid('ltom', 'ltom_center'), [run(2, 3), run(6, 3), run(10, 3), run(14, 3)], { seconds: 2.2, now: 1, also: { 41: -2 }, fadeOut: 0.8 }),
    ...pad(48, mid('htom', 'htom_center'), [run(2, 3), run(6, 3), run(10, 3), run(14, 3)], { seconds: 1.6, now: 1, also: { 45: -3, 47: -1, 50: 2 }, fadeOut: 0.6 }),
    ...pad(51, mid('ride', 'ride_ride', 3), [[1], [2], [3]], { seconds: 3.4, now: 1, fadeOut: 2 }),
    ...pad(53, mid('ride', 'ride_bell', 2), [[1], [2], [3]], { seconds: 2.8, now: 1, fadeOut: 1.5 }),
    ...pad(49, mid('crash', 'crash_crash', 2), [[1], [2], [3]], { seconds: 4.4, now: 1, fadeOut: 2.8 }),
    ...pad(57, mid('crash', 'crash_sizzle', 1), [[2], [3]], { seconds: 4, now: 1, fadeOut: 2.5, also: { 52: 0 } }),
    ...pad(59, mid('flatride', 'flatride_ride', 1), [[1], [2], [3]], { seconds: 2.6, now: 1, fadeOut: 1.5 }),
    ...pad(55, mid('flatride', 'flatride_crash'), [[2], [4]], { seconds: 2.4, now: 1, fadeOut: 1.8 }),
    ...pad(54, hand('tambourine', 'Tamb1_Shake'), [[1]], { seconds: 0.7, now: 1 }),
    ...pad(56, hand('cowbell', 'Cowbell1_Normal'), [[1], [2], [3]], { seconds: 0.7, now: 1 }),
    ...pad(58, hand('vibraslap', 'Vibraslap1_1_Hit_71_127'), [[1]], { seconds: 1.8, now: 1 }),
  ],
  defaults: { unpitched: true, fadeOut: 0.3, floor: -60, bits: 14 },
  info: {
    name: 'Studio kit', short: 'Studio', family: 'drums', about: 'The house kit of a music shop in Boston, played with sticks by Austin McMahon and heard in stereo from one place in front of it.',
    tags: ['acoustic', 'jazz', 'pop', 'rock', 'live'], range: [35, 59], home: 38, like: 'drums', gm: 0,
    limits: 'Two toms were recorded. The others are these two, tuned higher or lower. There is no hand clap: its key plays the snare.',
  },
  source: { title: 'Virtuosity Drums', author: 'Austin McMahon, Virtuosity Musical Instruments', url: 'https://github.com/sfzinstruments/virtuosity_drums', version: shaOf('D').slice(0, 12), licence: 'CC0-1.0', credit: 'Virtuosity Drums, played by Austin McMahon', changes: 'The middle pair of microphones. Strokes grouped by loudness, shortened, evened out and stored as FLAC with 14 bits.' },
  sound: { level: 3.5, release: 0.25, rings: true, sense: 28, voices: 32 },
};
