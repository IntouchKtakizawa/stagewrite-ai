const SHA = '8c3e581acda3594b553948ff0222d4f84a698376', base = `https://raw.githubusercontent.com/sfzinstruments/GregSullivan.E-Pianos/${SHA}/Wurlitzer%20EP200/Samples/`;
const PP = [1, 37], MP = [38, 65], F = [66, 89], FF = [90, 127], SOFT = [1, 65], HARD = [66, 127];
/** File, key it sounds at, keys it answers to, and how hard. The loudnesses were recorded on keys of their own, and the highest keys have two instead of four. */
const MAP = [
  ['a1pp', 33, 33, 37, PP], ['ab2pp', 44, 40, 47, PP], ['eb3pp', 51, 48, 53, PP], ['ab3pp', 56, 54, 59, PP], ['db4pp', 61, 60, 62, PP], ['g4pp', 67, 63, 69, PP], ['db5pp', 73, 70, 74, PP],
  ['a1mp', 33, 33, 37, MP], ['e2mp', 40, 38, 39, SOFT], ['e2mp', 40, 40, 41, MP], ['a2mp', 45, 42, 47, MP], ['eb3mp', 51, 48, 53, MP], ['ab3mp', 56, 54, 58, MP], ['db4mp', 61, 59, 63, MP], ['gb4mp', 66, 64, 68, MP], ['b4mp', 71, 69, 71, MP], ['db5mp', 73, 72, 74, MP],
  ['g5mp', 79, 75, 81, SOFT], ['db6mp', 85, 82, 88, SOFT], ['ab6mp', 92, 89, 96, SOFT],
  ['a1f', 33, 33, 34, F], ['c2f', 36, 35, 38, F], ['f2f', 41, 39, 44, F], ['b2f', 47, 45, 49, F], ['e3f', 52, 50, 53, F], ['ab3f', 56, 54, 58, F], ['db4f', 61, 59, 64, F], ['ab4f', 68, 65, 70, F], ['db5f', 73, 71, 75, F], ['g5f', 79, 76, 81, F],
  ['a1ff', 33, 33, 34, FF], ['c2ff', 36, 35, 38, FF], ['f2ff', 41, 39, 44, FF], ['b2ff', 47, 45, 49, FF], ['e3ff', 52, 50, 53, FF], ['ab3ff', 56, 54, 58, FF], ['db4ff', 61, 59, 62, FF], ['e4ff', 64, 63, 65, FF], ['g4ff', 67, 66, 69, FF], ['db5ff', 73, 70, 75, FF], ['g5ff', 79, 76, 81, FF],
  ['db6f', 85, 82, 88, HARD], ['ab6f', 92, 89, 96, HARD],
];

export default {
  rev: 1, channels: 1, even: true,
  files: MAP.map(([f, midi, lo, hi, vel]) => ({ url: `${base}${f}.flac`, midi, keys: [lo, hi], vel, tier: vel === F || vel === HARD || vel === SOFT ? 1 : vel === PP ? 3 : 2, ring: midi < 45 ? 9 : midi < 62 ? 7 : midi < 80 ? 5 : 3 })),
  defaults: { fadeOut: 1, seconds: 9 },
  info: {
    name: 'Wurlitzer EP203W', short: 'Wurlitzer', family: 'keys', about: 'A Wurlitzer EP203W electric piano, one of the EP200 series, with its steel reeds. It is round when played softly and barks when played hard.',
    tags: ['electric', 'soul', 'rock', 'vintage'], range: [33, 96], home: 60, like: 'epiano', gm: 4,
    limits: 'Its maker recorded the beginnings of the notes. What rings on after them is drawn from his loops.',
  },
  source: { title: 'Wurlitzer EP200 Electric Piano v1.1', author: 'Greg Sullivan', url: 'https://github.com/sfzinstruments/GregSullivan.E-Pianos', version: SHA.slice(0, 12), licence: 'CC-BY-3.0', credit: 'Wurlitzer EP203W by Greg Sullivan (sullivang.net), CC BY 3.0', changes: 'Tuned, evened out, and its endings drawn from the loops of its maker, falling as the recordings fall. Stored as 16-bit FLAC.' },
  sound: { level: -3.5, borrow: true, release: 0.14, sense: 24, voices: 32 },
};
