const SHA = '7f9e4b50cf48d03092cbcb8091c77bc67cd81409', base = `https://raw.githubusercontent.com/sgossner/VCSL/${SHA}/Chordophones/Composite%20Chordophones/Concert%20Harp/`;
// The lowest string was recorded once, so it answers to every strength.
const KEYS = [['E1', 28, 'f1'], ['G1', 31, 'f1', 'mp1'], ['B1', 35, 'f1', 'mf1'], ['D2', 38, 'f1', 'mf1'], ['F2', 41, 'f1', 'mf1'], ['A2', 45, 'f1', 'mf1'], ['C3', 48, 'f2', 'mf3'], ['E3', 52, 'f1', 'mf1'], ['G3', 55, 'f1', 'mf1'], ['B3', 59, 'f1', 'mf1'], ['D4', 62, 'f1', 'mf1'], ['F4', 65, 'f1', 'mf1'], ['A4', 69, 'f1', 'mf1'], ['C5', 72, 'f1', 'mf1'], ['E5', 76, 'f1', 'mf1'], ['G5', 79, 'f1', 'mf1'], ['B5', 83, 'f1', 'mf1'], ['D6', 86, 'f1', 'mf1'], ['F6', 89, 'f1', 'mf1'], ['A6', 93, 'f1', 'mf1'], ['B6', 95, 'f1', 'mf1'], ['D7', 98, 'f1', 'p1'], ['F7', 101, 'f1', 'p1']];

export default {
  rev: 1, channels: 2, even: true,
  files: KEYS.flatMap(([n, midi, hard, soft]) => [[hard, [76, 127], 1], [soft, [1, 75], 2]].filter(([t]) => t).map(([t, vel, tier]) => ({ url: `${base}KSHarp_${n}_${t}.wav`, midi, vel, tier, ...(midi === 28 ? { vel: [1, 127], keys: [24, 29] } : midi === 31 ? { keys: [30, 33] } : {}), seconds: midi < 48 ? 4.6 : midi < 72 ? 3.3 : 2.2 }))),
  defaults: { strike: 0.012, fadeOut: 1.2 },
  info: {
    name: 'Concert harp', short: 'Harp', family: 'harp', about: 'A pedal harp plucked with the fingers, at two loudnesses. Its strings ring on until they die away.',
    tags: ['orchestral', 'acoustic', 'cinematic', 'classical'], range: [24, 103], home: 65, like: 'guitar-nylon', gm: 46,
  },
  source: { title: 'Versilian Community Sample Library: Concert Harp', author: 'Versilian Studios', url: 'https://github.com/sgossner/VCSL', version: SHA.slice(0, 12), licence: 'CC0-1.0', credit: 'Concert harp from the Versilian Community Sample Library', changes: 'Tuned, shortened, evened out and stored as 16-bit FLAC.' },
  sound: { level: -11.5, borrow: true, release: 0.5, rings: true, sense: 26, voices: 48 },
};
