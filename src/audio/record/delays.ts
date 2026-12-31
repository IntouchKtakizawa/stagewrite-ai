// How late each input is, remembered on this device. The delay depends on the input, on what plays, on the sample
// rate and on the sound buffer, so a value counts only for the four together.
export interface Route { input: string; output: string; rate: number; buffer: string }

const KEY = 'sw4:delays', MOST = 40;
/** The default device is named with a word in front, and is the same device as without it. */
export const plainName = (label: string) => label.replace(/^(default|communications)\s+-\s+/i, '').trim();
const about = (r: Route) => JSON.stringify([plainName(r.input), plainName(r.output), Math.round(r.rate), r.buffer]);

function read(): [string, number][] {
  try {
    const x: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(x) ? x.filter((e): e is [string, number] => Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'number' && Math.abs(e[1]) <= 1000) : [];
  } catch { return []; }
}
const write = (all: [string, number][]) => { try { localStorage.setItem(KEY, JSON.stringify(all.slice(-MOST))); } catch { /* known until the page closes */ } };

/** Milliseconds, or null when it was never measured this way. */
export const delayOf = (r: Route): number | null => read().find(([k]) => k === about(r))?.[1] ?? null;
export function keepDelay(r: Route, ms: number | null) {
  const rest = read().filter(([k]) => k !== about(r));
  write(ms === null ? rest : [...rest, [about(r), ms]]);
}
/** The same input was measured, but with another output, rate or buffer. */
export const measuredOtherwise = (r: Route): boolean => delayOf(r) === null && read().some(([k]) => { try { return (JSON.parse(k) as unknown[])[0] === plainName(r.input); } catch { return false; } });

/** From here on, somebody who sings along hears everything too late. No cable and no built-in output is that slow. */
const LATE_OUTPUT = 0.1;
/**
 * Whether sound goes through the air. The browser says so in the names of some devices, and a very late output is a
 * sign too. Names that people or makers gave say nothing certain, so they are not guessed at.
 */
export const wireless = (names: readonly string[], outputLatency: number): boolean => outputLatency >= LATE_OUTPUT || names.some((n) => /\bbluetooth\b|\bhands-free\b/i.test(n));
