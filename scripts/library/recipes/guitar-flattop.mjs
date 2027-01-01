const SHA = '7a9c478fe331f94f246d33332f0adedb25bbbe27', base = `https://raw.githubusercontent.com/sfzinstruments/Discord-SFZ-GM-Bank/${SHA}/Discord%20GM/Melodic/026-Acoustic%20Guitar%20(steel)/MartinGM2_`;
// The two highest recordings are much softer and last under a second, so they are left out.
const KEYS = { '040__E2': 40, '043__G2': 43, '046_Bb2': 46, '049_Db3': 49, '052__E3': 52, '055__G3': 55, '058_Bb3': 58, '061_Db4': 61, '064__E4': 64, '068_Ab4': 68, '071__B4': 71, '074__D5': 74, '077__F5': 77 };

export default {
  rev: 1, channels: 1, keepOdd: 0.4,
  // The maker lets the end of each recording go round under an envelope. Here it plays once and fades.
  files: Object.entries(KEYS).map(([n, midi]) => ({ url: `${base}${n}_1.wav`, midi })),
  defaults: { lowStart: true, seconds: 5, fadeOut: 0.9 },
  info: {
    name: 'Flat-top steel guitar', short: 'Flat-top', family: 'guitar', about: 'A Martin HD-28 from 2017, a large flat-top guitar with steel strings. A small set: one recording for every third key.',
    tags: ['acoustic', 'folk', 'country', 'pop', 'small'], range: [40, 80], home: 52, strings: [40, 45, 50, 55, 59, 64], like: 'guitar-clean', gm: 25,
    limits: 'Recorded at one loudness, with one take. Low notes last two to five seconds, and high ones about one second.',
  },
  source: { title: 'Martin HD28 of the Discord SFZ GM Bank', author: 'Jeff Learman', url: 'https://github.com/sfzinstruments/Discord-SFZ-GM-Bank', version: SHA.slice(0, 12), licence: 'CC0-1.0', changes: 'Tuned, evened out, faded at the end in place of a loop, and stored as 16-bit FLAC.' },
  sound: { level: -6.5, borrow: true, release: 0.14, sense: 20, dark: 10, voices: 24, mono: 'string' },
};
