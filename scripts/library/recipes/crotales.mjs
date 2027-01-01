const base = 'https://theremin.music.uiowa.edu/sound%20files/MIS/Percussion/crotales/crotale.';
/** Key, and how many semitones too high its lowest partial was measured. */
const KEYS = [['C6', 84, 0.13], ['Eb6', 87, 0.23], ['Gb6', 90, 0.14], ['A6', 93, 0.14], ['C7', 96, 0.07], ['Eb7', 99, 0.14], ['Gb7', 102, 0.21], ['A7', 105, 0.20], ['C8', 108, 0.32]];

export default {
  rev: 1, channels: 1, even: true,
  files: [['ff', [72, 127], 1], ['pp', [1, 71], 2]].flatMap(([d, vel, tier]) => KEYS.map(([n, midi, sharp]) => ({ url: `${base}${n}.${d}.aif`, midi, vel, tier, tune: -sharp }))),
  defaults: { seconds: 9, fadeOut: 2.5 },
  info: {
    name: 'Crotales', family: 'bell', about: 'Small thick discs of bronze, tuned and struck with a hard mallet, at two loudnesses. They ring for a long time.',
    tags: ['acoustic', 'orchestral', 'cinematic', 'bright'], range: [82, 110], home: 96, like: 'vibraphone', gm: 112,
  },
  source: { title: 'University of Iowa Musical Instrument Samples: Crotales', author: 'Lawrence Fritts, Electronic Music Studios, University of Iowa', url: 'https://theremin.music.uiowa.edu/MIS.html', version: 'pre-2012', licence: 'Iowa MIS', credit: 'Crotales from the University of Iowa Electronic Music Studios', changes: 'Every third key, tuned, cut after nine seconds, in mono, evened out and stored as 16-bit FLAC.' },
  sound: { level: -4.5, borrow: true, release: 1, rings: true, sense: 28, voices: 24 },
};
