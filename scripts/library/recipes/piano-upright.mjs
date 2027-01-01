const SHA = '7f9e4b50cf48d03092cbcb8091c77bc67cd81409', base = `https://raw.githubusercontent.com/sgossner/VCSL/${SHA}/Chordophones/Zithers/Upright%20Piano%2C%20Knight/`;
// Its names are an octave below the usual ones: the A beside middle C is called A3 here.
const NAMES = [['D#', 3], ['G', 7], ['B', 11]], KEYS = [['A-1', 21]];
for (let o = -1; o <= 6; o++) for (const [n, s] of NAMES) { const midi = 12 * (o + 2) + s; if (midi > 24 && midi < 108) KEYS.push([`${n}${o}`, midi]); }
KEYS.push(['C7', 108]);
const url = (f) => base + f.split('/').map(encodeURIComponent).join('/');
const seconds = (midi) => (midi < 40 ? 7 : midi < 64 ? 6 : midi < 84 ? 4.5 : 2.5);

export default {
  rev: 1, channels: 2, even: true,
  files: [
    ...[[1, [1, 72], 2], [2, [73, 127], 1]].flatMap(([v, vel, tier]) => KEYS.map(([n, midi]) => ({ url: url(`Sustains/Player_vl${v}_rr1_${n}.wav`), midi, vel, tier, seconds: seconds(midi) }))),
    ...KEYS.filter(([, midi]) => midi < 92).map(([n, midi]) => ({ url: url(`Releases/Player_rel_rr1_${n}.wav`), midi, art: 'release', tier: 2, seconds: 0.7, channels: 1 })),
    ...[0, 1, 2, 3].flatMap((i) => [['On', 'pedal-down'], ['Off', 'pedal-up']].map(([n, art]) => ({ url: url(`Pedal/${n}/Player_Ped${n}_00${i}.wav`), midi: 60, art, tier: 3, keys: [0, 127], seconds: 1.5, channels: 1 }))),
  ],
  defaults: { fadeOut: 2, tune: 0 },
  info: {
    name: 'Upright piano', short: 'Upright', family: 'piano', about: 'A Knight upright, recorded from where the player sits. Two loudnesses, with the sound of the dampers and the pedal.',
    tags: ['acoustic', 'folk', 'indie', 'pop', 'ragtime'], range: [21, 108], home: 60, like: 'piano', gm: 0,
  },
  source: { title: 'Versilian Community Sample Library: Upright Piano, Knight', author: 'Simon Dalzell and Versilian Studios', url: 'https://github.com/sgossner/VCSL', version: SHA.slice(0, 12), licence: 'CC0-1.0', credit: 'Upright piano sampled by Simon Dalzell for Versilian Studios', changes: 'Every other recorded key, shortened, evened out and stored as 16-bit FLAC.' },
  sound: { level: -5, borrow: true, release: 0.2, undamped: 90, sense: 28, releaseLevel: -4, resonance: -26, voices: 64 },
};
