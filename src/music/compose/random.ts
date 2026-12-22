// Seeded choice. Everything the composer writes goes through here, so a seed always gives the same music.

export type Rand = () => number;

/** mulberry32: small, fast and good enough for choosing notes. */
export function seeded(seed: number): Rand {
  let a = (Math.imul(seed | 0, 0x9e3779b1) ^ 0x5f3759df) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = <T,>(list: readonly T[], rand: Rand): T => list[Math.min(list.length - 1, Math.floor(rand() * list.length))];

/** Choose by weight. Weights are relative and need not add up to one. */
export function pickWeighted<T>(list: readonly T[], weight: (x: T) => number, rand: Rand): T {
  const w = list.map((x) => Math.max(0, weight(x)));
  let r = rand() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) { r -= w[i]; if (r < 0) return list[i]; }
  return list[list.length - 1];
}

const logSum = (xs: number[]) => {
  let max = -Infinity;
  for (const x of xs) if (x > max) max = x;
  if (max === -Infinity) return -Infinity;
  let sum = 0;
  for (const x of xs) sum += Math.exp(x - max);
  return max + Math.log(sum);
};

/**
 * Choose one state per slot so that the whole sequence is good, not just each step. `unary` scores a
 * state on its own and `pair` scores a move between neighbours. Because the choice looks ahead to the
 * end, a slot with a single state (a locked chord, a kept note) shapes what is written before it.
 * A lower temperature keeps closer to the best sequence.
 */
export function sampleChain<T>(slots: readonly (readonly T[])[], unary: (i: number, s: T) => number, pair: (i: number, prev: T, cur: T) => number, rand: Rand, temperature = 1): T[] {
  const n = slots.length;
  if (!n) return [];
  const own = slots.map((states, i) => states.map((s) => unary(i, s) / temperature));
  // ahead[i][k]: how well the rest of the sequence can go from state k of slot i.
  const ahead: number[][] = slots.map((s) => s.map(() => 0));
  for (let i = n - 2; i >= 0; i--) {
    ahead[i] = slots[i].map((s) => logSum(slots[i + 1].map((t, k) => pair(i + 1, s, t) / temperature + own[i + 1][k] + ahead[i + 1][k])));
  }
  const out: T[] = [];
  for (let i = 0; i < n; i++) {
    const score = slots[i].map((s, k) => own[i][k] + ahead[i][k] + (i ? pair(i, out[i - 1], s) / temperature : 0));
    const max = Math.max(...score);
    out.push(pickWeighted(slots[i].map((s, k) => ({ s, w: max === -Infinity ? 1 : Math.exp(score[k] - max) })), (x) => x.w, rand).s);
  }
  return out;
}
