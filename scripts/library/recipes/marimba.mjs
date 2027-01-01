const base = 'https://theremin.music.uiowa.edu/sound%20files/MIS/Percussion/Marimba/Marimba.yarn';
/** Each file is a run up the keys: its name, its lowest and its highest key. */
const RUNS = [['C2B2', 36, 47], ['C3B3', 48, 59], ['C4B4', 60, 71], ['C5B5', 72, 83], ['C6B6', 84, 95], ['C7', 96, 96]];
const KEYS = Array.from({ length: 21 }, (_, i) => 36 + i * 3);

export default {
  rev: 1, channels: 1, even: true,
  files: [['mf', [48, 95], 1], ['ff', [96, 127], 2], ['pp', [1, 47], 3]].flatMap(([d, vel, tier]) => RUNS.map(([n, lo, hi]) => ({ url: `${base}.${d}.${n}.aif`, run: [lo, hi], struck: true, only: KEYS, vel, tier }))),
  defaults: { calm: 11, seconds: 3.5, fadeOut: 0.8, tuneAt: 0.06 },
  info: {
    name: 'Marimba', family: 'mallet', about: 'A five octave marimba played with yarn mallets, at three loudnesses. Its rosewood bars ring for a moment whatever the key does.',
    tags: ['acoustic', 'orchestral', 'latin', 'minimal'], range: [36, 98], home: 60, like: 'vibraphone', gm: 12,
  },
  source: { title: 'University of Iowa Musical Instrument Samples: Marimba, yarn mallets', author: 'Lawrence Fritts, Electronic Music Studios, University of Iowa', url: 'https://theremin.music.uiowa.edu/MIS.html', version: 'pre-2012', licence: 'Iowa MIS', credit: 'Marimba from the University of Iowa Electronic Music Studios', changes: 'Every third key cut out of runs, tuned, evened out and stored as 16-bit FLAC.' },
  sound: { level: -8, borrow: true, release: 0.4, rings: true, sense: 28, voices: 32 },
};
