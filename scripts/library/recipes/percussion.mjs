import { folder, pad, shaOf } from '../orchestra.mjs';

/** `BongoH_Hit1_v2_rr3_Mid.wav`. Layers named by strengths (`1_70`) count by where they end. */
const hits = (place, what, name, most = 2) => folder('D', `Samples/perc/${place}/${what}`, (n) => { const m = n.match(new RegExp(`^${name}(?:_(?:v|vl)(\\d)|_\\d+_(\\d+))?_rr(\\d+)[_.]`)); return m && Number(m[3]) <= most ? { v: Number(m[1] ?? m[2] ?? 1), rr: Number(m[3]) } : null; });
const mid = (...a) => hits('mid', ...a), above = (...a) => hits('oh', ...a), one = { now: 2, fadeOut: 0.3 };
const whistle = (kind) => folder('D', 'Samples/perc/mid/whistle', (n) => { const m = n.match(new RegExp(`BallWhistle_${kind}-00([12])`)); return m && { v: 1, rr: Number(m[1]) }; });
const MUTED = 1, GUIRO = 2, CUICA = 3, WHISTLE = 4;

export default {
  rev: 1, channels: 2, keepLevels: true, balance: { key: 60, share: 0.35 },
  files: [
    ...pad(54, mid('tambourine', 'Tamb1_Shake', 4), [[1]], { ...one, seconds: 0.7, strike: 0.012, also: { 55: 0 } }),
    ...pad(56, mid('cowbell', 'Cowbell1_Normal'), [[1], [2], [3]], { ...one, seconds: 0.6, also: { 57: 0 } }),
    ...pad(58, mid('vibraslap', 'Vibraslap1_1_Hit'), [[127]], { ...one, seconds: 1.6, also: { 59: 0 } }),
    ...pad(60, mid('bongoh', 'BongoH_Hit1', 4), [[1], [2], [3]], { ...one, seconds: 0.5 }),
    ...pad(61, mid('bongol', 'BongoL_Hit1', 4), [[1], [2], [3]], { ...one, seconds: 0.55 }),
    ...pad(62, mid('conga', 'Conga_17_HitHM1', 3), [[70], [127]], { ...one, seconds: 0.4 }),
    ...pad(63, mid('conga', 'Conga_22_HitN', 4), [[50], [100], [127]], { ...one, seconds: 0.7 }),
    ...pad(64, mid('tumba', 'Tumba_24_HitN', 4), [[70], [100], [127]], { ...one, seconds: 0.7 }),
    ...pad(65, above('timbales', 'timb13'), [[1], [3], [5]], { ...one, seconds: 0.9 }),
    ...pad(66, above('timbales', 'timb14'), [[1], [3], [4]], { ...one, seconds: 0.9 }),
    ...pad(67, mid('agogo', 'Agogo_High'), [[2], [3]], { ...one, seconds: 0.8 }),
    ...pad(68, mid('agogo', 'Agogo_Low'), [[1], [2]], { ...one, seconds: 0.9 }),
    ...pad(69, mid('cabasa', 'Cabasa1_Rub', 3), [[1], [2]], { ...one, seconds: 0.5 }),
    ...pad(71, whistle('Short'), [[1]], { ...one, seconds: 0.6, choke: WHISTLE }),
    ...pad(72, whistle('Long'), [[1]], { ...one, seconds: 1.5, choke: WHISTLE }),
    ...pad(73, mid('guiro', 'Guiro_Fast'), [[1]], { ...one, seconds: 0.7, choke: GUIRO }),
    ...pad(74, mid('guiro', 'Guiro_Med'), [[1]], { ...one, seconds: 1.2, choke: GUIRO }),
    ...pad(75, mid('claves', 'Claves1_Hit'), [[1], [2], [3]], { ...one, seconds: 0.4 }),
    ...pad(76, above('woodblock', 'woodblock_hi'), [[2], [4], [6]], { ...one, seconds: 0.4 }),
    ...pad(77, above('woodblock', 'woodblock_lo'), [[2], [4], [6]], { ...one, seconds: 0.4 }),
    ...pad(78, above('cuica', 'Long_p7_Main'), [[1]], { ...one, seconds: 0.5, choke: CUICA }),
    ...pad(79, above('cuica', 'Long_p2_Main'), [[1]], { ...one, seconds: 1, choke: CUICA }),
    ...pad(80, mid('triangle', 'Triangle1_HitM'), [[1]], { ...one, seconds: 0.5, choke: MUTED }),
    ...pad(81, mid('triangle', 'Triangle1_Hit'), [[1], [2]], { ...one, seconds: 2.4, fadeOut: 1.4, choke: MUTED }),
    // There and back: with two takes the engine plays them in turn, as the hand does.
    ...pad(82, [...mid('shaker', 'LShaker_Shake1D', 1), ...mid('shaker', 'LShaker_Shake1U', 1).map((f) => ({ ...f, rr: 2 }))], [[1]], { ...one, seconds: 0.5, also: { 70: 0 } }),
    ...pad(83, mid('sleighbells', 'Sleighbells_Hit', 3), [[1]], { ...one, seconds: 1 }),
    ...pad(84, mid('belltree', 'BellTree_Stroke'), [[1]], { ...one, seconds: 2.6, fadeOut: 1.2 }),
  ],
  defaults: { unpitched: true, floor: -60, bits: 14 },
  info: {
    name: 'Hand percussion', short: 'Percussion', family: 'percussion', about: 'Bongos, congas, timbales, shaker, tambourine, claves, cowbell, triangle and more, one on each key as General MIDI has them, all played in one room.',
    tags: ['acoustic', 'latin', 'pop', 'world'], range: [54, 84], home: 60, like: 'drums', gm: 0,
    limits: 'The key of the maracas plays the shaker, because no maracas were recorded.',
  },
  source: { title: 'Virtuosity Drums', author: 'Virtuosity Musical Instruments', url: 'https://github.com/sfzinstruments/virtuosity_drums', version: shaOf('D').slice(0, 12), licence: 'CC0-1.0', credit: 'Percussion of Virtuosity Drums', changes: 'The middle pair of microphones, and the pair above the kit for the timbales, wood blocks and cuica. Shortened, evened out and stored as FLAC with 14 bits.' },
  sound: { level: -2, release: 0.2, rings: true, sense: 24, voices: 32 },
};
