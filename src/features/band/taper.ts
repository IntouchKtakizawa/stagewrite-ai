// Fader maths. Songs store plain gain (0..1); people think in decibels and in how far a fader has moved.

/** Quietest level a fader shows; below it is silence. */
export const DB_FLOOR = -60;
export const gainToDb = (g: number) => (g > 0 ? 20 * Math.log10(g) : -Infinity);
export const dbToGain = (db: number) => (db <= DB_FLOOR ? 0 : Math.min(1, 10 ** (db / 20)));

// Most of the travel goes to the levels people mix at, as on a console.
const CURVE = 2.5;
export const posToGain = (pos: number) => { const p = Math.min(1, Math.max(0, pos)); const g = p ** CURVE; return gainToDb(g) < DB_FLOOR ? 0 : g; };
export const gainToPos = (g: number) => Math.min(1, Math.max(0, g)) ** (1 / CURVE);

export function dbLabel(g: number): string {
  const db = gainToDb(g);
  if (db < DB_FLOOR) return '-∞';
  const s = db.toFixed(1);
  return s === '-0.0' ? '0.0' : s;
}
export const dbText = (g: number) => (gainToDb(g) < DB_FLOOR ? 'Silent' : `${dbLabel(g)} dB`);

/** Move a level by decibels, so each key press sounds like the same step. */
export function nudgeDb(g: number, by: number): number {
  const db = gainToDb(g);
  if (db < DB_FLOOR) return by > 0 ? dbToGain(DB_FLOOR + 1) : 0;
  return dbToGain(Math.round((db + by) * 2) / 2);
}

export const FADER_MARKS = [0, -3, -6, -12, -18, -24, -36, -48];

/** Peak level to meter height, 0..1, over the same range as the fader scale. */
export const meterPos = (peak: number) => gainToPos(gainToDb(peak) < DB_FLOOR ? 0 : peak);

export const panLabel = (pan: number) => { const v = Math.round(pan * 50); return v === 0 ? 'C' : `${v < 0 ? 'L' : 'R'}${Math.abs(v)}`; };
export const panText = (pan: number) => { const v = Math.round(pan * 50); return v === 0 ? 'Centre' : `${Math.abs(v)} ${v < 0 ? 'left' : 'right'}`; };
/** Pan with a small detent, so the centre is easy to hit. */
export const detent = (pan: number) => (Math.abs(pan) < 0.05 ? 0 : Math.min(1, Math.max(-1, pan)));
