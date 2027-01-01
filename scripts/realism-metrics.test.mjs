import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { centroidOf, clicksOf, clippedOf, dB, dcOf, decayTime, loudnessOf, measureFile, measureFolder, onsetLag, peakOf, readWav, rmsOf, scoreMetrics, similarity, strokesOf, table } from './realism-metrics.mjs';

const RATE = 48000;
const make = (seconds, f) => Float64Array.from({ length: Math.round(seconds * RATE) }, (_, i) => f(i / RATE, i));
const sine = (hz, amp, seconds) => make(seconds, (t) => amp * Math.sin(2 * Math.PI * hz * t));
const noise = (seed) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return seed / 2 ** 31; };
/** A plucked tone that begins at `at`, also between two samples. */
const pluck = (at, hz = 220, tau = 0.2, amp = 0.5) => (t) => (t < at ? 0 : amp * Math.min(1, (t - at) / 0.002) * Math.exp(-(t - at) / tau) * (Math.sin(2 * Math.PI * hz * (t - at)) + 0.4 * Math.sin(2 * Math.PI * hz * 3.01 * (t - at))));
const note = (t, key = 'a:60', vel = 0.7, dur = 0.3) => ({ t, off: t + dur, vel, key });
function wav24(channels, bits = 24) {
  const frames = channels[0].length, size = frames * channels.length * 3, b = Buffer.alloc(44 + size);
  b.write('RIFF', 0); b.writeUInt32LE(36 + size, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(channels.length, 22); b.writeUInt32LE(RATE, 24); b.writeUInt32LE(RATE * channels.length * 3, 28); b.writeUInt16LE(channels.length * 3, 32); b.writeUInt16LE(bits, 34); b.write('data', 36); b.writeUInt32LE(size, 40);
  for (let i = 0; i < frames; i++) channels.forEach((x, c) => b.writeIntLE(Math.max(-8388608, Math.min(8388607, Math.round(x[i] * 8388607))), 44 + (i * channels.length + c) * 3, 3));
  return b;
}

test('a file of 24 bits is read back as it was written', () => {
  const x = make(0.1, (t) => 0.7 * Math.sin(700 * t)), y = make(0.1, (t) => -0.3 * Math.cos(900 * t)), r = readWav(wav24([x, y]));
  expect([r.rate, r.bits, r.channels.length, r.channels[0].length]).toEqual([RATE, 24, 2, 4800]);
  for (let i = 0; i < 4800; i += 7) { expect(Math.abs(r.channels[0][i] - x[i])).toBeLessThan(1e-6); expect(Math.abs(r.channels[1][i] - y[i])).toBeLessThan(1e-6); }
  expect(() => readWav(Buffer.alloc(50))).toThrow('not a WAV');
  expect(() => readWav(wav24([x], 20))).toThrow('cannot be read');
});

test('peak, RMS, crest and DC of a sine with an offset', () => {
  const x = make(1, (t) => 0.5 * Math.sin(2 * Math.PI * 100 * t) + 0.01);
  expect(peakOf([x])).toBeCloseTo(0.51, 3);
  expect(dB(peakOf([sine(100, 0.5, 1)])) - dB(rmsOf([sine(100, 0.5, 1)]))).toBeCloseTo(3.01, 1);
  expect(dcOf([sine(100, 0.5, 1), x])).toBeCloseTo(0.01, 5);
  // Silence around the sound changes nothing.
  const long = new Float64Array(RATE * 3); long.set(sine(100, 0.5, 1), RATE);
  expect(rmsOf([long])).toBeCloseTo(0.5 / Math.SQRT2, 3);
});

test('loudness is what the standard says for its test tones, and the gate leaves out silence', () => {
  const tone = sine(997, 1, 4);
  expect(loudnessOf([tone, new Float64Array(tone.length)], RATE)).toBeCloseTo(-3.01, 1);
  const quiet = sine(997, 10 ** (-23 / 20), 4), padded = new Float64Array(RATE * 12); padded.set(quiet);
  expect(loudnessOf([quiet, quiet], RATE)).toBeCloseTo(-23, 1);
  expect(Math.abs(loudnessOf([padded, padded], RATE) + 23)).toBeLessThan(0.3);
  const x44 = Float64Array.from({ length: 44100 * 4 }, (_, i) => Math.sin((2 * Math.PI * 997 * i) / 44100));
  expect(loudnessOf([x44], 44100)).toBeCloseTo(-3.01, 1);
  expect(loudnessOf([new Float64Array(RATE)], RATE)).toBeNull();
});

test('samples at full scale are counted', () => {
  const x = sine(50, 0.9, 0.5); x[10] = 1; x[11] = -1; x[12] = 1;
  expect(clippedOf([x])).toBe(3);
  expect(clippedOf([sine(50, 0.99, 0.5)])).toBe(0);
});

test('a break in the line is one click, and tones, strokes, saw waves and noise are none', () => {
  const broken = sine(220, 0.4, 1); for (let i = 24000; i < broken.length; i++) broken[i] += 0.1;
  expect(clicksOf([broken, sine(220, 0.4, 1)], RATE)).toEqual([0.5]);
  // A note that is cut off in the middle of its wave.
  const cut = sine(220, 0.4, 1); cut.fill(0, 24050);
  expect(clicksOf([cut], RATE)).toHaveLength(1);
  // A break on the border between two places that are looked at.
  for (const at of [23999, 24000, 24001, 24047]) { const x = sine(220, 0.4, 1); for (let i = at; i < x.length; i++) x[i] += 0.1; expect(clicksOf([x], RATE)).toHaveLength(1); }
  const any = noise(3);
  expect(clicksOf([sine(220, 0.9, 1)], RATE)).toEqual([]);
  expect(clicksOf([make(1, pluck(0.3))], RATE)).toEqual([]);
  expect(clicksOf([make(1, (t) => 0.5 * (2 * ((t * 41) % 1) - 1))], RATE).filter((t) => t > 0.03 && t < 0.97)).toEqual([]);
  expect(clicksOf([make(1, (t) => (t < 0.3 ? 0 : 0.5 * any() * Math.exp(-(t - 0.3) / 0.1)))], RATE)).toEqual([]);
});

test('the same note again is 1.000, also at another level and between two samples, and another is less', () => {
  const at = (t) => Math.round(t * RATE), a = pluck(0.1), run = (b) => similarity([make(1, (t) => a(t) + b(t))], at(0.1), at(0.5), at(0.15), at(0.016));
  const dies = (f) => (t) => f(t) * (t < 0.1 ? 0 : 1);
  const short = (s, amp = 0.5) => pluck(s, 220, 0.03, amp), pair = (b) => similarity([make(1, (t) => short(0.1)(t) + b(t))], at(0.1), at(0.5), at(0.15), at(0.016));
  expect(pair(short(0.5))).toBeGreaterThan(0.9999);
  expect(pair(short(0.5, 0.2))).toBeGreaterThan(0.999);
  expect(pair(short(0.5 + 0.5 / RATE))).toBeGreaterThan(0.999);
  expect(pair(short(0.5071))).toBeGreaterThan(0.999);
  expect(run(dies(pluck(0.5, 247)))).toBeLessThan(0.9);
  const any = noise(5), burst = (s) => (t) => (t < s || t > s + 0.2 ? 0 : any() * 0.5);
  expect(similarity([make(1, (t) => burst(0.1)(t) + burst(0.5)(t))], at(0.1), at(0.5), at(0.15), at(0.016))).toBeLessThan(0.15);
});

test('notes are found as late or early as they are, and a slow one is late', () => {
  for (const off of [-0.012, 0, 0.004, 0.02]) expect(onsetLag([make(1, pluck(0.3 + off))], RATE, 0.3) * 1000).toBeCloseTo(off * 1000, -0.4);
  // Over the end of the note before.
  expect(Math.abs(onsetLag([make(1, (t) => pluck(0.1)(t) + pluck(0.31, 330)(t))], RATE, 0.3) * 1000 - 10)).toBeLessThan(2);
  const slow = make(1, (t) => 0.5 * Math.min(1, Math.max(0, (t - 0.3) / 0.1)) * Math.sin(2 * Math.PI * 440 * t));
  expect(onsetLag([slow], RATE, 0.3) * 1000).toBeCloseTo(20, -0.7);
  expect(onsetLag([sine(440, 0.3, 1)], RATE, 0.3)).toBeNull();
  expect(onsetLag([new Float64Array(RATE)], RATE, 0.3)).toBeNull();
});

test('an exponential decay is measured as long as it is', () => {
  // 60 dB is 6.91 time constants.
  for (const tau of [0.05, 0.2, 1]) { const t60 = 6.9078 * tau, got = decayTime([make(4, (t) => Math.exp(-t / tau) * Math.sin(2 * Math.PI * 300 * t))], RATE, 0, 4); expect(Math.abs(got / t60 - 1)).toBeLessThan(0.05); }
  expect(decayTime([sine(300, 0.5, 2)], RATE, 0, 2)).toBeNull();
});

test('the centroid of a tone is its pitch, and that of two alike is between them', () => {
  expect(Math.abs(centroidOf([sine(1000, 0.5, 0.3)], RATE, 0, 9600) - 1000)).toBeLessThan(25);
  const two = make(0.3, (t) => Math.sin(2 * Math.PI * 1000 * t) + Math.sin(2 * Math.PI * 3000 * t));
  expect(Math.abs(centroidOf([two], RATE, 0, 9600) - 2000)).toBeLessThan(50);
  expect(centroidOf([new Float64Array(9600)], RATE, 0, 9600)).toBeNull();
});

test('a score of strokes: chords are one stroke, and the order of a strum tells it from another', () => {
  const chord = (t, up) => [0, 4, 7].map((k, i) => ({ ...note(t, `a:${60 + k}`), delay: (up ? 2 - i : i) * 0.016 }));
  const s = strokesOf([...chord(0.5, true), ...chord(0, false), ...chord(1, false)]);
  expect(s.map((x) => x.t)).toEqual([0, 0.5, 1]);
  expect(s[0].key).toBe(s[2].key);
  expect(s[0].key).not.toBe(s[1].key);
});

test('everything that is measured with a score is found in a made-up phrase', () => {
  const late = [0, 0.006, -0.004, 0.002], times = [0.5, 1, 1.5, 2], short = (t, amp, bright) => (x) => (x < t ? 0 : amp * Math.min(1, (x - t) / 0.001) * Math.exp(-(x - t) / 0.03) * (Math.sin(2 * Math.PI * 300 * (x - t)) + bright * Math.sin(2 * Math.PI * 2400 * (x - t))));
  const parts = [...times.map((t, i) => short(t + late[i], 0.3, 0.1)), short(2.5, 0.03, 0.02), short(3, 0.6, 0.6)], x = make(5, (t) => parts.reduce((s, f) => s + f(t), 0));
  const r = scoreMetrics([x, x], RATE, [...times.map((t) => note(t)), note(2.5, 'a:60', 0.2), note(3, 'a:60', 1)]);
  expect(r.strokes).toBe(6);
  expect(r.alikePairs).toBe(3);
  expect(r.alike).toBeGreaterThan(0.999);
  expect(r.centroidPairs).toBe(1);
  expect(r.centroidTurn).toBeGreaterThan(1.5);
  expect(r.onsetRange).toBeGreaterThan(15);
  expect(r.lagWorst).toBeGreaterThan(4);
  expect(r.lagWorst).toBeLessThan(7);
  expect(Math.abs(r.ring / (6.9078 * 0.03) - 1)).toBeLessThan(0.15);
});

test('two sounds that take turns differ from one to the next and come back after two', () => {
  const short = (t, hz) => (x) => (x < t ? 0 : 0.4 * Math.exp(-(x - t) / 0.03) * Math.sin(2 * Math.PI * hz * (x - t))), times = [0.2, 0.6, 1, 1.4], f = times.map((t, i) => short(t, i % 2 ? 330 : 300));
  const r = scoreMetrics([make(2, (t) => f.reduce((s, g) => s + g(t), 0))], RATE, times.map((t) => note(t)));
  expect(r.alike).toBeLessThan(0.9);
  expect(r.again).toBeGreaterThan(0.999);
});

test('folders are compared by name, and a file without a score has dashes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'realism-'));
  try {
    writeFileSync(join(dir, 'a.wav'), wav24([make(1, pluck(0.2))]));
    writeFileSync(join(dir, 'b.wav'), wav24([make(1, pluck(0.2))]));
    writeFileSync(join(dir, 'b.json'), JSON.stringify({ family: 'f', sound: 's', over: 7, notes: [note(0.2)] }));
    const [a, b] = measureFolder(dir);
    expect(a.alike).toBeUndefined();
    expect([b.family, b.clipped, b.strokes]).toEqual(['f', 7, 1]);
    expect(table([a, b]).split('\n')).toHaveLength(4);
    const two = table([a, { ...b, id: 'old' }], [{ ...a, peak: a.peak - 6 }, b]);
    expect(two).toContain('→');
    expect(two).toContain('- old: only before');
    expect(two).toContain('- b: only after');
  } finally { rmSync(dir, { recursive: true }); }
  expect(measureFile({ rate: RATE, channels: [make(1, pluck(0.2))] }).clicksAway).toBeNull();
});
