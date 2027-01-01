const base = 'https://theremin.music.uiowa.edu/sound%20files/MIS/Percussion/Vibraphone/Vibraphone.sustain';
/** Each file is a run up the keys: its name, its lowest and its highest key. */
const RUNS = [['C3B3', 48, 59], ['C4B4', 60, 71], ['C5B5', 72, 83], ['C6F6', 84, 89]];
// All bars sound a tenth of a semitone too high, measured at every loudness.
/** In the softest run the blows on two of these keys cannot be told from the notes beside them. */
const KEYS = Array.from({ length: 11 }, (_, i) => 48 + i * 4), LOST = [64, 84];

export default {
  rev: 1, channels: 1, even: true,
  files: [['mf', [48, 95], 1], ['ff', [96, 127], 2], ['pp', [1, 47], 3]].flatMap(([d, vel, tier]) => RUNS.map(([n, lo, hi]) => ({ url: `${base}.${d}.${n}.aif`, run: [lo, hi], struck: true, only: KEYS.filter((k) => d !== 'pp' || !LOST.includes(k)), vel, tier }))),
  defaults: { calm: 11, tune: -0.1, seconds: 5.5, fadeOut: 2 },
  info: {
    name: 'Vibraphone', short: 'Vibes', family: 'mallet', about: 'Metal bars over tubes, played with the pedal down and the fans still, at three loudnesses.',
    tags: ['acoustic', 'jazz', 'orchestral', 'lo-fi'], range: [47, 91], home: 65, like: 'vibraphone', gm: 11,
  },
  source: { title: 'University of Iowa Musical Instrument Samples: Vibraphone, sustained', author: 'Lawrence Fritts, Electronic Music Studios, University of Iowa', url: 'https://theremin.music.uiowa.edu/MIS.html', version: 'pre-2012', licence: 'Iowa MIS', credit: 'Vibraphone from the University of Iowa Electronic Music Studios', changes: 'Every fourth key cut out of runs, tuned, cut after five and a half seconds, in mono, evened out and stored as 16-bit FLAC.' },
  sound: { level: -9, borrow: true, release: 0.45, sense: 26, voices: 32 },
};
