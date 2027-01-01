const SHA = '86d345f6f7b79a106ace98eca0da19b087786dba', at = (f) => `https://raw.githubusercontent.com/freepats/ukulele1/${SHA}/samples/${f.replace('#', '%23')}`;
const KEYS = { 'C4': 60, 'D4': 62, 'E4': 64, 'F#4': 66, 'G4': 67, 'A4': 69, 'B4': 71, 'C#5': 73, 'D#5': 75, 'F5': 77, 'G5': 79, 'A5': 81, 'C6': 84 };

export default {
  rev: 1, channels: 1, keepOdd: 0.4,
  files: [
    ...Object.entries(KEYS).map(([n, midi]) => ({ url: at(`${n}.flac`), midi })),
    { url: at('chuck.wav'), midi: 62, art: 'dead', keys: [57, 64], spots: [[67, 65, 69], [72, 70, 74], [77, 75, 79], [82, 80, 88]] },
  ],
  defaults: { seconds: 4, fadeOut: 0.5 },
  arts: { dead: { unpitched: true, highpass: 60 } },
  info: {
    name: 'Tenor ukulele', short: 'Ukulele', family: 'ukulele', about: 'A Flight Fireball tenor ukulele, recorded with one microphone. A strum into damped strings is a recording of its own.',
    tags: ['acoustic', 'folk', 'pop', 'island'], range: [60, 84], home: 67, strings: [60, 64, 67, 69], like: 'ukulele', gm: 24, limits: 'Recorded at one loudness, with one take for each note.',
  },
  source: { title: 'FreePats Ukulele 1', author: 'Mateusz Dąbrowski', url: 'https://github.com/freepats/ukulele1', version: SHA.slice(0, 12), licence: 'CC0-1.0', changes: 'Tuned, evened out and stored as 16-bit FLAC at 44.1 kHz.' },
  sound: { level: -8, borrow: true, release: 0.12, sense: 18, dark: 10, voices: 12, mono: 'string' },
};
