const base = 'https://theremin.music.uiowa.edu/sound%20files/MIS/Percussion/Xylophone/xylophone.hardrubber';
/** Each file is a run up the keys: its name, its lowest and its highest key. */
const RUNS = [['F4B4', 65, 71], ['C5B5', 72, 83], ['C6B6', 84, 95], ['C7B7', 96, 107], ['C8', 108, 108]];
/** How many semitones too high each bar sounds. It was measured by its lowest partial, because the next ones are strong and not in tune with it. */
const SHARP = { 66: 0.07, 69: 0.08, 72: 0.09, 75: 0.11, 78: 0.09, 81: 0.09, 84: 0.12, 87: 0.09, 90: 0.13, 93: 0.10, 96: 0.10, 99: 0.05, 102: 0.09, 105: 0.12, 108: 0.17 }, TUNES = Object.fromEntries(Object.entries(SHARP).map(([k, v]) => [k, -v]));

export default {
  rev: 1, channels: 2, even: true,
  files: [['mf', [48, 95], 1], ['ff', [96, 127], 2], ['pp', [1, 47], 3]].flatMap(([d, vel, tier]) => RUNS.map(([n, lo, hi]) => ({ url: `${base}.${d}.${n}.aif`, run: [lo, hi], struck: true, only: Object.keys(SHARP).map(Number), tunes: TUNES, vel, tier }))),
  defaults: { calm: 8, seconds: 2, fadeOut: 0.3 },
  info: {
    name: 'Xylophone', family: 'mallet', about: 'An orchestral xylophone played with hard rubber mallets, at three loudnesses. Short and bright.',
    tags: ['acoustic', 'orchestral', 'playful'], range: [64, 108], home: 79, like: 'vibraphone', gm: 13,
  },
  source: { title: 'University of Iowa Musical Instrument Samples: Xylophone, hard rubber mallets', author: 'Lawrence Fritts, Electronic Music Studios, University of Iowa', url: 'https://theremin.music.uiowa.edu/MIS.html', version: 'pre-2012', licence: 'Iowa MIS', credit: 'Xylophone from the University of Iowa Electronic Music Studios', changes: 'Every third key cut out of runs, tuned, evened out and stored as 16-bit FLAC.' },
  sound: { level: -9, borrow: true, release: 0.3, rings: true, sense: 28, voices: 32 },
};
