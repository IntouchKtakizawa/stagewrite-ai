const base = 'https://theremin.music.uiowa.edu/sound%20files/MIS/Percussion/Bells/bells.plastic';
/** Each file is a run up the keys: its name, its lowest and its highest key. */
const RUNS = [['C5B5', 72, 83], ['C6B6', 84, 95], ['C7B7', 96, 107], ['C8E8', 108, 112]];
/** How many semitones too high each bar sounds, measured where it is clearest: it is the same bar at every loudness. */
const SHARP = { 72: 0.11, 75: 0.11, 78: 0.09, 81: 0.10, 84: 0.14, 87: 0.14, 90: 0.15, 93: 0.15, 96: 0.19, 99: 0.19, 102: 0.19, 105: 0.20, 108: 0.27, 111: 0.29 }, TUNES = Object.fromEntries(Object.entries(SHARP).map(([k, v]) => [k, -v]));

export default {
  rev: 1, channels: 1, even: true,
  files: [['mf', [48, 95], 1], ['ff', [96, 127], 2], ['pp', [1, 47], 3]].flatMap(([d, vel, tier]) => RUNS.map(([n, lo, hi]) => ({ url: `${base}.${d}.${n}.aif`, run: [lo, hi], struck: true, only: Object.keys(SHARP).map(Number), vel, tier, tunes: TUNES }))),
  defaults: { seconds: 5, fadeOut: 2 },
  info: {
    name: 'Glockenspiel', family: 'bell', about: 'Orchestra bells: steel bars played with plastic mallets, at three loudnesses, left to ring.',
    tags: ['acoustic', 'orchestral', 'christmas', 'bright'], range: [70, 112], home: 91, like: 'vibraphone', gm: 9,
  },
  source: { title: 'University of Iowa Musical Instrument Samples: Bells, plastic mallets', author: 'Lawrence Fritts, Electronic Music Studios, University of Iowa', url: 'https://theremin.music.uiowa.edu/MIS.html', version: 'pre-2012', licence: 'Iowa MIS', credit: 'Orchestra bells from the University of Iowa Electronic Music Studios', changes: 'Every third key cut out of runs, tuned, cut after five seconds, in mono, evened out and stored as 16-bit FLAC.' },
  sound: { level: -6, borrow: true, release: 0.8, rings: true, sense: 28, voices: 32 },
};
