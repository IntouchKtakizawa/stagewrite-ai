const SHA = '7f9e4b50cf48d03092cbcb8091c77bc67cd81409', base = `https://raw.githubusercontent.com/sgossner/VCSL/${SHA}/Aerophones/Edge-blown%20Aerophones/Pipe%20Organ/`;
// C1 is the lowest key of the manual, which is key 36. The pipes of three keys beat slowly, so their loops are longer.
const KEYS = [1, 2, 3, 4, 5].flatMap((o) => [['C', 0], ['D#', 3], ['F#', 6], ['A', 9]].map(([n, s]) => [`${n}${o}`, 12 * (o + 2) + s])).concat([['C6', 96]]);

export default {
  rev: 1, channels: 2, even: true,
  files: [
    ...KEYS.map(([n, midi]) => ({ url: `${base}Loud/Rode_Man3Open_${encodeURIComponent(n)}.wav`, midi, tier: 1, ...(['D#1', 'D#4', 'C6'].includes(n) ? { loop: { from: 0.9, to: 4.6, least: 1.2, fade: 0.5, score: 0.3 } } : {}) })),
    ...KEYS.map(([n, midi]) => ({ url: `${base}Quiet/NT5_Man3Quiet_${encodeURIComponent(n)}_rr1.wav`, midi, art: 'soft', tier: 2, channels: 1, loop: { from: 0.5, to: 2.3, least: 1.2, fade: 0.35 } })),
  ],
  // Judged where the note stands, from half a second on.
  defaults: { judge: [0.5, 2], seconds: 5, tune: 0, loop: { from: 0.9, to: 2.9, least: 1.2, fade: 0.35 } },
  info: {
    name: 'Pipe organ', family: 'organ', about: 'A church organ in its room, one manual with its open stops. Soft plays the quiet stops. An organ has the same strength however hard a key is pressed.',
    tags: ['church', 'classical', 'cinematic', 'acoustic'], range: [36, 96], home: 60, like: 'organ', gm: 19,
  },
  source: { title: 'Versilian Community Sample Library: Pipe Organ', author: 'Simon Dalzell and Versilian Studios', url: 'https://github.com/sgossner/VCSL', version: SHA.slice(0, 12), licence: 'CC0-1.0', credit: 'Pipe organ sampled by Simon Dalzell of Ivy Audio for Versilian Studios', changes: 'Looped, evened out and stored as 16-bit FLAC.' },
  sound: { level: -10, release: 0.5, sense: 8, voices: 48 },
};
