// The libraries of Karoryfer, as they are kept by sfzinstruments: where their files are, and the key in a file name.
const C = { c: 0, db: 1, d: 2, eb: 3, e: 4, f: 5, gb: 6, g: 7, ab: 8, a: 9, bb: 10, b: 11 };
/** Key of a name like `eb3`. `down` octaves are taken off, for the sets that name notes higher than they sound. */
export const keyOf = (n, down = 0) => C[n.slice(0, -1)] + 12 * (+n.at(-1) + 1 - down);
export const from = (repo, sha) => (path) => `https://raw.githubusercontent.com/sfzinstruments/karoryfer.${repo}/${sha}/Samples/${path}.wav`;

const ARCHTOP = '57243cca85277dbcc120ce17c6178032f93c80f3';
/**
 * Shinyguitar: one archtop, recorded with a microphone and from its pickup at once. Both are instruments of their
 * own here, made in the same way from the same strokes.
 */
export function archtop(folder, signal, what) {
  const at = from('shinyguitar', ARCHTOP), file = (f) => at(`${folder}/${f}_${signal}`);
  const keys = ['e2', 'gb2', 'a2', 'c3', 'eb3', 'gb3', 'a3', 'c4', 'eb4', 'gb4', 'a4', 'c5', 'eb5', 'gb5', 'a5', 'c6'];
  // The second of its four layers is hardly brighter than the third, so its place goes to another take.
  const layers = [[1, [1, 40], [2, 3]], [3, [41, 92], [1, 3, 3]], [4, [93, 127], [2, 3]]];
  // dB for keys of the middle layer where the microphone heard the next string much softer than the one before.
  const lift = folder === 'acoustic' ? { gb4: 3, a4: 3, c5: 3, eb5: 1.5, gb5: 1 } : {};
  return {
    rev: 1, channels: 1, keepOdd: 0.4,
    files: [
      ...layers.flatMap(([v, vel, tiers]) => keys.flatMap((n) => tiers.map((tier, i) => ({ url: file(`${n}_vl${v}_rr${i + 1}`), midi: keyOf(n), vel, tier, ...(v === 3 && lift[n] ? { gain: lift[n] } : {}), seconds: keyOf(n) < 48 ? 5.5 : keyOf(n) < 60 ? 5 : keyOf(n) < 72 ? 4 : 3 })))),
      // Damped strings, from the lowest. They have no pitch, so each is played as it was recorded all along its string.
      ...[40, 45, 50, 55, 59, 64].flatMap((open, string) => [1, 2, 3, 4].map((i) => ({
        url: file(`mute_string${string + 1}_rr${i}`), art: 'dead', string, tier: i < 3 ? 1 : 2, midi: open + 2, keys: [open, open + 4], spots: [7, 12, 17].map((k) => [open + k, open + k - 2, open + k + 2 + (k === 17 ? 3 : 0)]),
      }))),
      ...keys.flatMap((n) => [1, 2, 3].map((i) => ({ url: file(`${n}_release_rr${i}`), midi: keyOf(n), art: 'release', tier: i < 2 ? 2 : 3 }))),
    ],
    defaults: { lowStart: true, fadeOut: 0.8 },
    arts: { dead: { unpitched: true, highpass: 50, against: [93, 127], fadeOut: 0.1 }, release: { fadeOut: 0.08 } },
    source: { title: 'Shinyguitar', author: 'Karoryfer Lecolds, played by D. Smolken', url: 'https://github.com/sfzinstruments/karoryfer.shinyguitar', version: ARCHTOP.slice(0, 12), licence: 'CC0-1.0', changes: `${what}: three of four loudnesses and up to three of four takes, tuned, shortened, evened out and stored as 16-bit FLAC.` },
  };
}
