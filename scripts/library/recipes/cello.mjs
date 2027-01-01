import { folder, held, keyOf, plucked, shaOf, short, tones } from '../orchestra.mjs';

const LOUD = { p: 1, mp: 2, mf: 3, f: 4 };
/** `Eb2_mf_d.wav`: note, loudness and bow, or `A1_f_3.wav`: note, loudness and take. Notes are named an octave low. */
const read = (bow) => (n) => { const [note, loud, last] = n.replace('.wav', '').split('_'), v = LOUD[loud]; return v && (!bow || last === bow) ? { midi: keyOf(note) + 12, v, rr: bow ? 0 : Number(last) - 1 } : null; };
const pizz = (n) => { const [note, take] = n.replace('.wav', '').split('_'); return Number(take) <= 2 ? { midi: keyOf(note) + 12, v: 1, rr: Number(take) - 1 } : null; };
const two = (f) => f.rr < 2;

export default {
  rev: 1, channels: 1, even: 0.7,
  files: [
    ...tones(folder('K', 'Samples/sus', read('d')), { 4: [91, 127, 1], 3: [50, 90, 3], 1: [1, 49, 2] }),
    ...tones(folder('K', 'Samples/staccato', read()).filter(two), { 4: [64, 127, 1], 1: [1, 63, 2] }, { art: 'staccato' }),
    ...tones(folder('K', 'Samples/pizzcato', pizz), { 1: [1, 127, 1] }, { art: 'pizzicato' }),
  ],
  defaults: { bits: 14 },
  arts: { sustain: held(), staccato: short(0.8, { heard: [0.02, 0.3] }), pizzicato: plucked(1.8) },
  info: {
    name: 'Solo cello', short: 'Cello', family: 'strings', about: 'One cello played by Kamila Borowiak: long bows, short bows and plucked strings. She plays the long notes without vibrato, which leaves room for more or less of it.',
    tags: ['solo', 'acoustic', 'classical', 'cinematic'], range: [36, 88], home: 55, like: 'strings', gm: 42,
    limits: 'Plucked notes were recorded up to C5. Higher ones are tuned from there.',
  },
  source: { title: 'Bigcat cello', author: 'Karoryfer Samples and bigcat, played by Kamila Borowiak', url: 'https://github.com/sfzinstruments/karoryfer-bigcat.cello', version: shaOf('K').slice(0, 12), licence: 'CC0-1.0', credit: 'Bigcat cello by Karoryfer Samples and bigcat', changes: 'Down bows in three of four loudnesses. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits.' },
  sound: { level: -7.5, borrow: true, release: 0.25, sense: 18, legato: [0.12, 0.05], voices: 12 },
};
