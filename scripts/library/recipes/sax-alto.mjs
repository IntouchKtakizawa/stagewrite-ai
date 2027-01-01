import { folder, held, keyOf, shaOf, tones } from '../orchestra.mjs';

/** Every third key of those that were recorded. Notes are named an octave low. */
const read = (n) => { const m = n.match(/^([a-g]b?\d)_([pf])_rr(\d)_cnd/), midi = m && keyOf(m[1]) + 12; return m && midi % 3 === 1 ? { midi, v: m[2] === 'f' ? 2 : 1, rr: Number(m[3]) - 1 } : null; };

export default {
  rev: 1, channels: 1, even: 0.7,
  files: tones(folder('W', 'Samples/alto', read), { 2: [64, 127, 1], 1: [1, 63, 2] }),
  defaults: { bits: 14 },
  arts: { sustain: held({ loop: { hold: true, from: 0.6, most: 3, to: 4.6 } }) },
  info: {
    name: 'Alto saxophone', short: 'Alto sax', family: 'woodwind', about: 'One alto saxophone, with long notes held straight, soft and strong.',
    tags: ['solo', 'acoustic', 'jazz', 'pop', 'soul'], range: [49, 81], home: 65, like: 'lead', gm: 65,
    limits: 'Only long notes were recorded. Short ones are their beginnings.',
  },
  source: { title: 'Weresax', author: 'Karoryfer Samples', url: 'https://github.com/sfzinstruments/karoryfer.weresax', version: shaOf('W').slice(0, 12), licence: 'CC0-1.0', credit: 'Weresax by Karoryfer Samples', changes: 'The condenser microphone of the alto, every third key. Shortened, tuned and evened out. Long notes are blended into themselves so that they can be held. Stored as FLAC with 14 bits.' },
  sound: { level: -7, release: 0.13, sense: 18, legato: [0.08, 0.04], voices: 12 },
};
