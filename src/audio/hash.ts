// Chance that is always the same for the same question. Nothing that is heard may depend on the order in
// which notes are started, or playing from the middle, loops and exports would differ.

/** 0..1 from any words and numbers. */
export function hash01(...parts: readonly (string | number)[]): number {
  let h = 2166136261;
  for (const p of parts) {
    const s = typeof p === 'number' ? String(Math.round(p * 1000)) : p;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    h = Math.imul(h ^ 31, 16777619);
  }
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
/** A bell curve around 0 with a spread of about 0.5, never beyond -1.5..1.5. */
export const bell = (...parts: readonly (string | number)[]): number => (hash01(...parts, 'a') + hash01(...parts, 'b') + hash01(...parts, 'c')) - 1.5;
