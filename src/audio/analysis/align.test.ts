import { describe, expect, it, vi } from 'vitest';
import { sing } from '../fx/kernels/testVoices';
import { align, isSure } from './align';
import { random } from './testSounds';

vi.setConfig({ testTimeout: 60_000 });
const SR = 44100;
/** Words of a lead: when each begins, how long it is, and its note. */
const WORDS: [number, number, number][] = [[0.4, 0.3, 57], [0.9, 0.25, 59], [1.35, 0.5, 60], [2.2, 0.3, 62], [2.7, 0.22, 60], [3.1, 0.6, 59], [4.1, 0.35, 57], [4.6, 0.3, 55]];
const OFF = [0.07, -0.05, 0.09, 0.04, -0.08, 0.06, 0.1, -0.04];
type Word = [number, number, number];
const part = (words: readonly Word[], o: Partial<Parameters<typeof sing>[1]> = {}) => sing(SR, { seconds: 5.4, vowel: 'aFemale', breath: 0.05, hiss: 0.004, ...o, pitch: (t) => { const w = words.find(([s, d]) => t >= s && t < s + d); return w ? w[2] + 0.25 * Math.sin(2 * Math.PI * 5.3 * t) : null; } });
const lead = part(WORDS), late = WORDS.map(([s, d, n], i): Word => [s + OFF[i], d * (i % 2 ? 1.1 : 0.92), n]);

describe('laying a double along its lead', () => {
  it.each([['the same singer', {}], ['another voice, louder and with more breath', { seed: 91, breath: 0.2, level: 0.7, vowel: 'aMale' as const }]])('finds where each word goes: %s', (_n, o) => {
    const r = align(lead, part(late, o), SR);
    const off = late.map(([s], i) => { const p = r.pairs.find((q) => Math.abs(q.at - s) < 0.02); return p ? Math.abs(p.goes - WORDS[i][0]) * 1000 : NaN; });
    console.log(`${off.map((v) => v.toFixed(1))} ms off, alike ${r.alike.toFixed(2)}, ${r.pairs.length} of ${r.of}`);
    expect(isSure(r)).toBe(true);
    expect(off.filter((v) => v < 10).length).toBeGreaterThanOrEqual(7);
    // Nothing is paired with the wrong word: a start goes to its start, and an end to its end.
    for (const p of r.pairs) expect(WORDS.some(([s, d], i) => (Math.abs(p.at - late[i][0]) < 0.03 && Math.abs(p.goes - s) < 0.03) || (Math.abs(p.at - late[i][0] - late[i][1]) < 0.04 && Math.abs(p.goes - s - d) < 0.04)), JSON.stringify(p)).toBe(true);
  });
  it('is not sure of parts that have nothing to do with each other', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const rnd = random(seed), other: Word[] = [];
      for (let t = 0.1 + rnd() * 0.4; t < 5; ) { const d = 0.12 + rnd() * 0.5; other.push([t, d, 50 + Math.floor(rnd() * 20)]); t += d + 0.08 + rnd() * 0.4; }
      const r = align(lead, part(other, { vowel: seed % 2 ? 'iFemale' : 'uMale', seed }), SR);
      console.log(`unrelated: alike ${r.alike.toFixed(2)}, ${r.pairs.length} of ${r.of}`);
      expect(isSure(r)).toBe(false);
    }
  });
  it('has nothing to say about silence', () => expect(isSure(align(new Float32Array(SR), new Float32Array(SR), SR))).toBe(false));
});
