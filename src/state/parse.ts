// Reading values nobody has checked: files, old records, links.
export type Obj = Record<string, unknown>;
export const isObj = (x: unknown): x is Obj => !!x && typeof x === 'object' && !Array.isArray(x);
export const num = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && x.trim() !== '' && Number.isFinite(Number(x)) ? Number(x) : undefined);
export const str = (x: unknown, max: number, fallback: string) => (typeof x === 'string' && x.trim() ? x.slice(0, max) : fallback);
export const oneOf = <T extends string>(x: unknown, allowed: readonly T[] | Record<T, unknown>, fallback: T): T => {
  const list = (Array.isArray(allowed) ? allowed : Object.keys(allowed)) as readonly string[];
  return typeof x === 'string' && list.includes(x) ? (x as T) : fallback;
};
export const bool = (x: unknown, fallback: boolean) => (typeof x === 'boolean' ? x : fallback);
export const unit = (x: unknown, fallback: number) => { const n = num(x); return n === undefined ? fallback : Math.min(1, Math.max(0, n)); };
export const within = (x: unknown, lo: number, hi: number, fallback: number) => { const n = num(x); return n === undefined ? fallback : Math.min(hi, Math.max(lo, n)); };
/** Ids are used as keys of plain objects, where some names already mean something. */
export const safeId = (x: unknown): string | null => (typeof x === 'string' && x.trim() && x.length <= 80 && !(x in Object.prototype) ? x : null);
export const listOf = <T,>(x: unknown, max: number, parse: (v: unknown, i: number) => T | null): T[] =>
  (Array.isArray(x) ? x.slice(0, max) : []).map(parse).filter((v): v is T => v !== null);
/** Drop items whose id has been seen before. */
export const unique = <T extends { id: string }>(items: T[]): T[] => { const seen = new Set<string>(); return items.filter((i) => !seen.has(i.id) && !!seen.add(i.id)); };
