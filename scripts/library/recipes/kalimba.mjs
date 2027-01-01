const SHA = '7f9e4b50cf48d03092cbcb8091c77bc67cd81409', base = `https://raw.githubusercontent.com/sgossner/VCSL/${SHA}/Idiophones/Plucked%20Idiophones/Kalimba%2C%20Tanzania/MBira3_pluck_Main_`;
// It has a tuning of its own, between the keys of a piano. The key each tongue answers to, and where its lowest
// partial was measured. The highest tongues are left out: the others sound louder in them than they do themselves.
const TONGUES = [['G1_k12', 43.63], ['B1_k13', 46.42], ['C#2_k10', 48.98], ['D#2_k14', 51.35], ['F2_k9alt', 53.43], ['G2_k15', 55.53], ['A#2_k8', 58.64], ['C#3_k16', 60.56], ['D#3_k7', 63.54], ['F3_k17', 65.40], ['G3_k6', 67.17], ['A#3_k18', 70.53], ['C#4_k5', 73.11], ['D#4_k4', 75.34], ['D#4_k20', 75.18], ['F4_k21', 77.30], ['G4_k22', 79.67], ['B4_k23', 82.58]];

export default {
  rev: 1, channels: 2, even: true,
  files: TONGUES.map(([n, at]) => ({ url: `${base}${encodeURIComponent(n)}_50_100_rr2.wav`, midi: Math.round(at), tune: +(Math.round(at) - at).toFixed(2), rr: n === 'D#4_k20' ? 1 : 0 })),
  defaults: { seconds: 5, fadeOut: 0.6 },
  info: {
    name: 'Kalimba', family: 'mallet', about: 'A thumb piano from Tanzania. Its metal tongues are plucked with the thumbs, and the others buzz along. It was brought into the tuning of a piano.',
    tags: ['acoustic', 'african', 'world', 'lo-fi'], range: [41, 86], home: 67, like: 'vibraphone', gm: 108,
    limits: 'One loudness was recorded.',
  },
  source: { title: 'Versilian Community Sample Library: Kalimba, Tanzania', author: 'Versilian Studios', url: 'https://github.com/sgossner/VCSL', version: SHA.slice(0, 12), licence: 'CC0-1.0', credit: 'Kalimba from the Versilian Community Sample Library', changes: 'Tuned to equal temperament, evened out and stored as 16-bit FLAC.' },
  sound: { level: -7.5, release: 0.5, rings: true, sense: 22, dark: 4, borrow: true, voices: 24 },
};
