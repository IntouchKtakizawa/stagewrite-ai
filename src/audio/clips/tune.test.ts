import { describe, expect, it, vi } from 'vitest';
import { centres, foundNotes, moveNotes, patchNotes, type Notes } from '../../state/tune';
import { noteCentre } from '../fx/kernels/pitch';
import { centsOff, clicks, levelAt, rmsDb, sing, span } from '../fx/kernels/testVoices';
import { movedRuns, readCurve, tuneNotes } from './tune';

vi.setConfig({ testTimeout: 120_000 });
const SR = 48000, mean = (a: readonly number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const swing = (a: readonly number[]) => Math.max(...a.map((v) => Math.abs(v - mean(a))));
const TONES = [57.3, 60.2, 62.1, 58.9], EACH = 0.8;
/** Two phrases of two joined notes, with vibrato and a slow fall within each note. */
const x = sing(SR, { seconds: 3.6, vowel: 'aMale', breath: 0.1, hiss: 0.02, pitch: (t) => {
  const k = t < 1.6 ? Math.floor(t / EACH) : t >= 1.9 && t < 3.5 ? 2 + Math.floor((t - 1.9) / EACH) : -1, f = k < 0 ? 0 : (t - (k < 2 ? 0 : 1.9)) - (k % 2) * EACH;
  return k < 0 ? null : TONES[k] + 0.3 * Math.sin(2 * Math.PI * 5.5 * t) + 0.5 * (0.5 - f / EACH);
} });
const curve = readCurve([x], SR), notes = foundNotes(curve), one = (i: number) => new Set([notes[i].id]);
const make = (n: Notes) => tuneNotes([x], curve, n)[0];
const middleOf = (i: number) => { const n = notes[i]; return span(n.start + 0.2, n.end - 0.2); };
const same = (a: Float32Array, b: Float32Array, from: number, to: number) => { for (let i = Math.round(from * SR); i < Math.round(to * SR); i++) if (a[i] !== b[i]) return i / SR; return true; };

describe('moving the notes of a recording', () => {
  it('finds the notes that were sung', () => {
    expect(notes).toHaveLength(4);
    [...centres(curve, notes).values()].forEach((m, i) => expect(Math.abs(m! - TONES[i])).toBeLessThan(0.12));
    expect(foundNotes(readCurve([new Float32Array(SR)], SR))).toEqual([]);
  });

  it.each([-5, -0.4, 3, 7])('moves a note by %f semitones, to the cent, and nothing else', (by) => {
    const out = make(moveNotes(notes, one(2), by)), at = middleOf(2), before = mean(centsOff(x, SR, TONES[2], at)), after = mean(centsOff(out, SR, TONES[2] + by, at));
    console.log(`moved by ${by}: ${(after - before).toFixed(1)} cents off`);
    expect(out).toHaveLength(x.length);
    expect(Math.abs(after - before)).toBeLessThan(5);
    // Another phrase is copied. The note that hangs on to the moved one keeps its pitch.
    expect(same(out, x, 0, 1.85)).toBe(true);
    expect(Math.abs(mean(centsOff(out, SR, TONES[3], middleOf(3))) - mean(centsOff(x, SR, TONES[3], middleOf(3))))).toBeLessThan(5);
    expect(clicks(out, SR)).toBeLessThanOrEqual(clicks(x, SR));
    expect(Math.abs(rmsDb(out, 2 * SR, 2.6 * SR) - rmsDb(x, 2 * SR, 2.6 * SR))).toBeLessThan(2.5);
  });

  it('keeps the sound of the voice: its formants stay where they were', () => {
    // Energy around each semitone. Were the formants moved with the pitch, all of it would lie seven bands higher.
    // A low voice, whose overtones lie close enough together to show it.
    const low = sing(SR, { seconds: 1.2, vowel: 'aMale', pitch: (t) => (t < 0.1 || t > 1.1 ? null : 41) }), c = readCurve([low], SR), n = foundNotes(c), [out] = tuneNotes([low], c, moveNotes(n, new Set(n.map((q) => q.id)), 7)), bands = Array.from({ length: 36 }, (_, i) => 400 * 2 ** (i / 12));
    const shape = (y: Float32Array) => bands.map((hz) => { let e = 0; for (let f = hz * 0.8; f < hz * 1.25; f += 10) e += 10 ** (levelAt(y, SR, f, Math.round(0.5 * SR), Math.round(0.6 * SR)) / 10); return 10 * Math.log10(e); });
    const a = shape(low), b = shape(out), apart = (by: number) => { const d = b.slice(7).map((v, i) => v - a[i + 7 - by]); return Math.sqrt(mean(d.map((v) => (v - mean(d)) ** 2))); };
    console.log(`apart from the voice as sung by ${apart(0).toFixed(1)} dB, and by ${apart(7).toFixed(1)} dB from one whose formants moved`);
    expect(apart(0)).toBeLessThan(3); expect(apart(0)).toBeLessThan(apart(7) * 0.6);
  });

  it('takes the wandering and the vibrato away one without the other', () => {
    const at = middleOf(0), fall = (y: Float32Array) => { const c = centsOff(y, SR, TONES[0], at); return Math.abs(mean(c.slice(0, 18)) - mean(c.slice(-18))); }; // 18 points: one swing of the vibrato
    const quick = (y: Float32Array) => { const c = centsOff(y, SR, TONES[0], at); return swing(c.map((v, i) => { const near = c.slice(Math.max(0, i - 9), i + 10); return v - mean(near); }).slice(9, -9)); };
    const still = make(patchNotes(notes, one(0), { vibrato: 0 })), level = make(patchNotes(notes, one(0), { drift: 0 }));
    console.log(`fall ${[x, still, level].map((y) => fall(y).toFixed(0))}, vibrato ${[x, still, level].map((y) => quick(y).toFixed(0))} cents: as sung, no vibrato, no drift`);
    expect(quick(still)).toBeLessThan(quick(x) * 0.4); expect(fall(still)).toBeGreaterThan(fall(x) * 0.8);
    expect(fall(level)).toBeLessThan(fall(x) * 0.3); expect(quick(level)).toBeGreaterThan(quick(x) * 0.7);
  });

  it('gives back the very samples when nothing is moved, and both sides of a stereo file', () => {
    expect(movedRuns(curve, notes)).toEqual([]);
    expect(same(make(notes), x, 0, 3.6)).toBe(true);
    const quiet = x.map((v) => v * 0.5), [l, r] = tuneNotes([x, quiet], readCurve([x, quiet], SR), moveNotes(notes, one(0), 2));
    let far = 0; for (let i = 0; i < l.length; i++) far = Math.max(far, Math.abs(l[i] * 0.5 - r[i]));
    expect(far).toBeLessThan(1e-4);
  });

  it('is quick enough for a whole song', () => {
    const long = new Float32Array(SR * 36); for (let i = 0; i < 10; i++) long.set(x, i * x.length);
    const t0 = performance.now(), c = readCurve([long], SR), t1 = performance.now(), n = foundNotes(c), out = tuneNotes([long], c, moveNotes(n, new Set(n.map((q) => q.id)), 1)), t2 = performance.now();
    console.log(`36 s: ${Math.round(t1 - t0)} ms to find ${n.length} notes, ${Math.round(t2 - t1)} ms to move them all`);
    expect(out[0]).toHaveLength(long.length); expect(noteCentre(c, 0, 0.7)).not.toBeNull();
  });
});
