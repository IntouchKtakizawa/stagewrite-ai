const SHA = '18c6afccb60cff458edbf7c394571783e074e1e9', base = `https://raw.githubusercontent.com/sfzinstruments/Osiris_Piano/${SHA}/UC-Sus/B/`;
// Its names are an octave below the usual ones. Only white keys were recorded.
const KEYS = [['A-1', 21]];
for (let o = 0; o <= 6; o++) for (const [n, s] of [['C', 0], ['E', 4], ['G', 7]]) KEYS.push([`${n}${o}`, 12 * (o + 2) + s]);
KEYS.push(['B6', 107]);

export default {
  rev: 1, channels: 2, even: true,
  // The softer of its two strengths is no darker, only closer to the noise of the room, so the other plays both and a filter tells them apart.
  files: KEYS.map(([n, midi]) => ({ url: `${base}Piano_UC-Sus_MicB_${n}_vl2.flac`, midi, seconds: midi < 40 ? 7 : midi < 64 ? 6 : midi < 84 ? 4.5 : 2.5 })),
  defaults: { calm: 14, fadeOut: 2, tune: 0 },
  info: {
    name: 'Soft piano', short: 'Soft', family: 'piano', about: 'A worn Yamaha C2 grand played very quietly with the soft pedal down and the lid at half stick. It is not a felt piano: nothing lies between the hammers and the strings.',
    tags: ['acoustic', 'ambient', 'cinematic', 'lo-fi', 'quiet'], range: [21, 108], home: 60, like: 'piano', gm: 0,
  },
  source: { title: 'Osiris Piano', author: 'Versilian Studios and Karoryfer Lecolds', url: 'https://github.com/sfzinstruments/Osiris_Piano', version: SHA.slice(0, 12), licence: 'CC0-1.0', credit: 'Osiris Piano by Versilian Studios and Karoryfer Lecolds', changes: 'One of three pairs of microphones, the harder of two strengths and half of the white keys, shortened, evened out and stored as 16-bit FLAC.' },
  sound: { level: -4, borrow: true, dark: 7, release: 0.28, undamped: 90, sense: 24, resonance: -26, voices: 64 },
};
