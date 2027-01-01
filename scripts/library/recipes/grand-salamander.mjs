const SHA = '3382bf9496bba2486f5ab0de55a264d1dfc38404', base = `https://raw.githubusercontent.com/sfzinstruments/SalamanderGrandPiano/${SHA}/Samples/`;
const NAMES = [['A', 9], ['C', 0], ['D#', 3], ['F#', 6]], KEYS = [];
for (let o = 0; o <= 8; o++) for (const [n, s] of NAMES) { const midi = 12 * (o + 1) + s; if (midi >= 21 && midi <= 108) KEYS.push([`${n}${o}`, midi]); }
/** The layer of the sixteen that was recorded, the loudness it answers to, and the quality it belongs to. */
const LAYERS = [[3, [1, 36], 3], [6, [37, 64], 2], [9, [65, 92], 1], [12, [93, 112], 2], [15, [113, 127], 3]];
const url = (f) => base + encodeURIComponent(f);

export default {
  rev: 1, channels: 2,
  // Low strings ring for half a minute. What is left after these seconds is faded out.
  files: [
    ...LAYERS.flatMap(([v, vel, tier]) => KEYS.map(([n, midi]) => ({ url: url(`${n}v${v}.flac`), midi, vel, tier, seconds: midi < 40 ? 8 : midi < 64 ? 7 : midi < 84 ? 5 : 3 }))),
    ...Array.from({ length: 88 }, (_, i) => i + 1).filter((i) => i % 2 === 1).map((i) => ({ url: url(`rel${i}.flac`), midi: 20 + i, art: 'release', tier: 2, seconds: 0.8, channels: 1 })),
    ...[1, 2].flatMap((i) => [{ url: url(`pedalD${i}.flac`), midi: 60, art: 'pedal-down', tier: 2, keys: [0, 127], seconds: 1.5, channels: 1 }, { url: url(`pedalU${i}.flac`), midi: 60, art: 'pedal-up', tier: 2, keys: [0, 127], seconds: 1.5, channels: 1 }]),
  ],
  defaults: { fadeOut: 2, tune: 0 },
  info: {
    name: 'Concert grand', short: 'Grand', family: 'piano', about: 'A Yamaha C5 grand, recorded close with two microphones. Soft notes are dark and hard ones are bright, because each was played that way.',
    tags: ['acoustic', 'classical', 'cinematic', 'jazz', 'pop'], range: [21, 108], home: 60, like: 'piano', gm: 0,
  },
  source: { title: 'Salamander Grand Piano V3', author: 'Alexander Holm', url: 'https://rytmenpinne.wordpress.com/sounds-and-such/salamander-grandpiano/', version: SHA.slice(0, 12), licence: 'Public domain', credit: 'Salamander Grand Piano by Alexander Holm', changes: 'Five of sixteen loudnesses, shortened, evened out and stored as 16-bit FLAC. The files come from the copy at github.com/sfzinstruments/SalamanderGrandPiano, which still carries the older CC BY 3.0 text; the maker declared the recordings public domain on 4 March 2022.' },
  sound: { level: -5, borrow: true, release: 0.22, undamped: 90, sense: 30, releaseLevel: -4, resonance: -26, voices: 64 },
};
