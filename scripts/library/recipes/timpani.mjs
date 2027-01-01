import { folder, shaOf, trembling } from '../orchestra.mjs';

/** What each of the five drums was tuned to, measured at its lowest strong tone. The maker only numbers them. */
const PITCH = { 1: 41.42, 2: 46.85, 3: 49.6, 4: 52.35, 5: 54.6 }, at = (d) => ({ midi: Math.round(PITCH[d]), tune: +(Math.round(PITCH[d]) - PITCH[d]).toFixed(2) });
const VEL = { 2: [1, 45], 3: [46, 90], 4: [91, 127] }, path = 'Membranophones/Struck Membranophones/Timpani 1';
const read = (way) => (n) => { const m = n.match(new RegExp(`^Timpani(\\d)_${way}_v(\\d)_rr(\\d)`)); return m && { ...at(m[1]), v: Number(m[2]), rr: (Number(m[3]) - 1) % 2 }; };

export default {
  rev: 1, channels: 2, even: 0.7,
  files: [
    ...folder('C', `${path}/Hit`, read('Hit')).map(({ v, ...f }) => ({ ...f, vel: VEL[v], tier: v === 3 ? 1 + f.rr : 2 + f.rr })),
    ...folder('C', `${path}/Roll`, read('Roll')).filter((f) => f.v >= 4).map(({ v, ...f }) => ({ ...f, art: 'tremolo', tier: 2 })),
  ],
  defaults: { bits: 14 },
  // A roll shakes at every stroke, so the loudness is taken over more of them.
  arts: { sustain: { seconds: 2, fadeOut: 1.2, heard: [0.005, 0.25] }, tremolo: trembling({ tuneOver: undefined, loop: { hold: true, from: 0.5, most: 2.6, to: 3.4, solo: false } }) },
  info: {
    name: 'Timpani', short: 'Timpani', family: 'percussion', about: 'Five kettledrums: single strokes in three loudnesses, and rolls that can be held.',
    tags: ['acoustic', 'classical', 'cinematic'], range: [37, 59], home: 47, like: 'bass', gm: 47,
  },
  source: { title: 'Versilian Community Sample Library', author: 'Versilian Studios', url: 'https://github.com/sgossner/VCSL', version: shaOf('C').slice(0, 12), licence: 'CC0-1.0', credit: 'Versilian Community Sample Library', changes: 'The first set of timpani. Shortened, tuned and evened out. Rolls are blended into themselves so that they can be held. Stored as FLAC with 14 bits.' },
  sound: { level: 0, release: 2.2, sense: 26, voices: 12 },
};
