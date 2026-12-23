// Undo history as pure functions, so it can be tested without React.

export interface History<T> { past: T[]; present: T; future: T[]; /** Key and time of the last recorded change. */ last: { key: string; at: number } | null }

export const HISTORY_LIMIT = 200;
/** Typing or dragging that pauses longer than this starts a new undo step. */
export const COALESCE_MS = 1200;

export interface ChangeOptions {
  /** false: a view change (such as the open section) that undo should not count as a step. */
  record?: boolean;
  /** Changes sharing a key are one undo step: `name`, `tempo`, or an id made for one drag. */
  key?: string;
}

export const startHistory = <T,>(present: T): History<T> => ({ past: [], present, future: [], last: null });

export function change<T>(h: History<T>, next: T, { record = true, key }: ChangeOptions, now: number): History<T> {
  if (Object.is(next, h.present)) return h;
  if (!record) return { ...h, present: next };
  if (key && h.last && h.last.key === key && now - h.last.at < COALESCE_MS && h.past.length) {
    return { past: h.past, present: next, future: [], last: { key, at: now } };
  }
  return { past: [...h.past.slice(-(HISTORY_LIMIT - 1)), h.present], present: next, future: [], last: key ? { key, at: now } : null };
}

export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], last: null };
}

export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), last: null };
}
