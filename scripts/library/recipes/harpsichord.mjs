const SHA = '7f9e4b50cf48d03092cbcb8091c77bc67cd81409', base = `https://raw.githubusercontent.com/sgossner/VCSL/${SHA}/Chordophones/Zithers/Harpsichord%2C%20English/`;
// Its names are an octave below the usual ones.
const all = (names, lo) => names.map(([n, o]) => [`${n}${o}`, 12 * (o + 2) + { C: 0, D: 2, E: 4, 'F#': 6, 'G#': 8, 'A#': 10, B: 11 }[n]]).filter(([, m]) => m >= lo);
const SUS = all([['A#', 0], ...[1, 2, 3, 4].flatMap((o) => ['C', 'E', 'G#'].map((n) => [n, o])), ['C', 5], ['E', 5]], 0), MORE = all([1, 2, 3, 4].flatMap((o) => ['D', 'F#', 'A#'].map((n) => [n, o])).concat([['D', 5]]), 0);
const REL = all([['A#', 0], ...[1, 2, 3, 4].flatMap((o) => ['C', 'E', 'G#'].map((n) => [n, o])), ['C', 5], ['E', 5]], 0), LUTE = all([['A#', 0], ...[1, 2, 3, 4].flatMap((o) => ['D', 'F#', 'A#'].map((n) => [n, o])), ['D', 5]], 0);
const url = (kind, short, n) => `${base}${kind}/ZuckermannKitHarpsi_${short}_${encodeURIComponent(n)}_rr1.wav`, seconds = (m) => (m < 48 ? 6 : m < 72 ? 4.5 : 3);

export default {
  rev: 1, channels: 2, even: true,
  files: [
    ...SUS.map(([n, midi]) => ({ url: url('Sustains/Normal', 'Normal_Sus', n), midi, tier: 1, seconds: seconds(midi) })),
    ...MORE.map(([n, midi]) => ({ url: url('Sustains/Normal', 'Normal_Sus', n), midi, tier: 3, seconds: seconds(midi) })),
    ...LUTE.map(([n, midi]) => ({ url: url('Sustains/Lute', 'Lute_Sus', n), midi, art: 'mute', tier: 2, seconds: 2.5, channels: 1 })),
    ...REL.map(([n, midi]) => ({ url: url('Releases/Normal', 'Normal_Rel', n), midi, art: 'release', tier: 1, seconds: 0.5, channels: 1 })),
  ],
  defaults: { fadeOut: 1 },
  info: {
    name: 'Harpsichord', family: 'keys', about: 'A harpsichord of the English kind, built from a Zuckermann kit. Its strings are plucked, so how hard a key is pressed changes little. Mute is its lute stop, and the quills are heard falling back.',
    tags: ['baroque', 'classical', 'acoustic'], range: [32, 90], home: 60, like: 'piano', gm: 6,
  },
  source: { title: 'Versilian Community Sample Library: Harpsichord, English', author: 'Versilian Studios', url: 'https://github.com/sgossner/VCSL', version: SHA.slice(0, 12), licence: 'CC0-1.0', credit: 'Harpsichord from the Versilian Community Sample Library', changes: 'Tuned, shortened, evened out and stored as 16-bit FLAC.' },
  sound: { level: -8, borrow: true, release: 0.12, sense: 7, releaseLevel: -6, voices: 48 },
};
