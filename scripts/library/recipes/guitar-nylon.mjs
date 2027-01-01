const base = 'https://theremin.music.uiowa.edu/sound%20files/MIS/Piano_Other/guitar/Guitar';
const C = { C: 0, Db: 1, D: 2, Eb: 3, E: 4, F: 5, Gb: 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 }, keyOf = (n) => C[n.slice(0, -1)] + 12 * (+n.at(-1) + 1);
/** Strings from the lowest: name in the files, open key, and the stretches that were played on it in one go. */
const STRINGS = [
  ['sulE', 40, ['E2B2', 'C3B3']], ['sulA', 45, ['A2B2', 'C3B3', 'C4E4']], ['sulD', 50, ['D3B3', 'C4Ab4']],
  ['sulG', 55, ['G3B3', 'C4B4', 'C5Db5']], ['sulB', 59, ['B3', 'C4B4', 'C5Gb5']], ['sul_E', 64, ['E4B4', 'C5B5']],
];
/**
 * The layer that was recorded and the loudness it answers to. There is a softer one, but the noise of its recording
 * is only some 20 dB below many of the notes.
 */
const LAYERS = [['mf', [1, 88], -43], ['ff', [89, 127], -54]];
/** One file is a note shorter than the others. */
const named = (v, s, r) => (v === 'ff' && s === 'sul_E' && r === 'C5B5' ? 'C5Bb5' : r);

export default {
  rev: 1, channels: 1, keepOdd: 0.4,
  // Every second fret of every string, and every fourth in the smallest quality.
  // The body of this guitar swallows the A below middle C within a fifth of a second, so its neighbour stands in. Only the highest string is used above the twelfth.
  files: LAYERS.flatMap(([v, vel, floor]) => STRINGS.flatMap(([s, open, runs], string) => runs.flatMap((was) => {
    const r = named(v, s, was), ends = r.match(/[A-G]b?\d/g).map(keyOf), run = [ends[0], ends.at(-1)];
    const only = Array.from({ length: string === 5 ? 10 : 7 }, (_, i) => open + 2 * i).map((k) => (k === 57 ? 58 : k)).filter((k) => k >= run[0] && k <= run[1]);
    const small = only.filter((k) => v === 'mf' && ((k - open) % 4 === 0 || k - open === 13)), take = { url: `${base}.${v}.${s}.${r}.mono.aif`, run, strokes: true, string, vel, floor };
    return [{ ...take, only: small, tier: 1 }, { ...take, only: only.filter((k) => !small.includes(k)), tier: 2 }].filter((f) => f.only.length);
  }))),
  defaults: { lowStart: true, strike: 0.012, seconds: 4.5, fadeOut: 1 },
  info: {
    name: 'Classical guitar', short: 'Nylon', family: 'guitar', about: 'A Raimundo 118 classical guitar, recorded in a room without echo. Each string was recorded by itself, so a note sounds as it does on the string it is played on.',
    tags: ['acoustic', 'classical', 'latin', 'folk', 'ballad'], range: [40, 83], home: 52, strings: [40, 45, 50, 55, 59, 64], like: 'guitar-nylon', gm: 24,
    limits: 'Two loudnesses, with one take of each note. High notes are short, as they are on the instrument. Palm mutes and harmonics were not recorded.',
  },
  source: { title: 'University of Iowa Musical Instrument Samples: guitar', author: 'Lawrence Fritts, played by Brian Penkrot', url: 'https://theremin.music.uiowa.edu/MISguitar.html', version: '2011-12-11', licence: 'Iowa MIS', credit: 'University of Iowa Electronic Music Studios', changes: 'Single notes cut from longer takes, every second fret, tuned, shortened, evened out and stored as 16-bit FLAC.' },
  sound: { level: -6.5, borrow: true, release: 0.16, sense: 26, voices: 24, mono: 'string' },
};
