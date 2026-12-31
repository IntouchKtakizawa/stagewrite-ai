import { describe, expect, it, vi } from 'vitest';
import { detectOnsets, estimateKey, estimateTempo, levels, nearestZero, silences, soundingRegions, toMono } from './index';
import { analyse } from './run';
import { addNoise, drumLoop, hit, PATTERNS, progression, RATE, silence, tone, type Pattern } from './testSounds';

// Making and hearing a few hundred sounds takes a while on a busy machine.
vi.setConfig({ testTimeout: 90000 });

// Set ANALYSIS_REPORT to a file name to have the measured accuracy written there.
const lines: string[] = [];
const report = async (line: string) => {
  lines.push(line);
  const { env } = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process;
  if (env.ANALYSIS_REPORT) { const fs = await import(/* @vite-ignore */ `node:${'fs'}`) as { writeFileSync: (f: string, s: string) => void }; fs.writeFileSync(env.ANALYSIS_REPORT, `${lines.join('\n')}\n`); }
};

/** Patterns and tempos that were not used while the detection was being adjusted. */
const UNSEEN: Record<string, Pattern> = {
  funk: { kick: 'x..x..x...x.....', snare: '....x..x.x..x...', hat: 'xxxxxxxxxxxxxxxx' },
  halftime: { kick: 'x.........x.....', snare: '........x.......', hat: 'x.x.x.x.x.x.x.x.' },
  bossa: { kick: 'x..xx..xx..xx..x', snare: 'x..x..x...x..x..', hat: 'x.x.x.x.x.x.x.x.' },
  shuffle: { kick: 'x.......x.x.....', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.', swing: 1 },
  sparse: { kick: 'x.......x.......', snare: '....x.......x...', hat: '................' },
};
const TEMPOS = [68, 77, 89, 97, 109, 121, 133, 147, 163, 178];

describe('levels', () => {
  it('measures peak and root mean square over all channels', () => {
    const sine = Float32Array.from({ length: 44100 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 100 * i) / 44100));
    const l = levels([sine, sine]);
    expect(l.peak).toBeCloseTo(0.5, 4); expect(l.rms).toBeCloseTo(0.5 / Math.SQRT2, 4);
    expect(levels([])).toEqual({ peak: 0, rms: 0 });
    expect(toMono([new Float32Array([1, 0]), new Float32Array([0, 0.5])])).toEqual(new Float32Array([0.5, 0.25]));
  });
  it('finds silence between sounds and keeps short gaps', () => {
    const x = silence(3);
    for (const [from, to] of [[0.5, 1], [1.05, 1.2], [2, 2.5]]) for (let i = from * RATE; i < to * RATE; i++) x[Math.round(i)] = i % 2 ? 0.3 : -0.3;
    const heard = soundingRegions(x, RATE, { keep: 0 }).map((r) => [r.start / RATE, r.end / RATE]);
    expect(heard).toHaveLength(2);
    expect(heard[0][0]).toBeCloseTo(0.5, 3); expect(heard[0][1]).toBeCloseTo(1.2, 3); expect(heard[1][0]).toBeCloseTo(2, 3);
    expect(silences(x, RATE, { keep: 0 })).toHaveLength(3);
    expect(soundingRegions(silence(1), RATE)).toEqual([]); expect(silences(silence(1), RATE)).toEqual([{ start: 0, end: RATE }]);
  });
  it('snaps to the nearest zero crossing within reach', () => {
    const x = Float32Array.from({ length: 1000 }, (_, i) => Math.sin((2 * Math.PI * (i + 0.25)) / 100));
    expect(nearestZero(x, 160, 30)).toBe(150); expect(nearestZero(x, 175, 5)).toBe(175); expect(nearestZero(x, 0, 30)).toBe(0); expect(nearestZero(x, 1000, 30)).toBe(1000);
  });
});

describe('attacks', () => {
  it('finds hits to within a few samples', async () => {
    let hits = 0, all = 0, got = 0, error = 0, worst = 0;
    for (const p of Object.values(UNSEEN)) for (const bpm of TEMPOS) {
      const { x, onsets } = drumLoop(bpm, 2, p, { loose: 0.006, seed: bpm + 500 });
      addNoise(x, 0.002, bpm);
      const found = detectOnsets(x, RATE, 0.5);
      all += onsets.length; got += found.length;
      for (const at of onsets) { const d = Math.min(...found.map((o) => Math.abs(o.at - at))); if (d < RATE * 0.01) { hits++; error += d; worst = Math.max(worst, d); } }
    }
    await report(`attacks: recall ${(hits / all).toFixed(3)}, precision ${(hits / got).toFixed(3)}, mean error ${(error / hits).toFixed(1)} samples, worst ${worst}`);
    expect(hits / all).toBeGreaterThan(0.97); expect(hits / got).toBeGreaterThan(0.97); expect(error / hits).toBeLessThan(RATE * 0.001);
  });
  it('finds quiet hats over a ringing bass note, and more of them when more sensitive', () => {
    const x = silence(4), at = Array.from({ length: 7 }, (_, i) => Math.round((0.4 + i * 0.5) * RATE));
    tone(x, 33, 0, 4, 0.5);
    at.forEach((t, i) => hit(x, 'hat', t, i % 2 ? 0.05 : 0.3));
    const count = (s: number) => detectOnsets(x, RATE, s).filter((o) => at.some((t) => Math.abs(o.at - t) < RATE * 0.005)).length;
    expect(count(0.8)).toBe(7); expect(count(0)).toBeLessThan(count(0.8));
  });
  it('hears nothing in silence, in steady noise or in an empty sound', () => {
    expect(detectOnsets(silence(1), RATE)).toEqual([]); expect(detectOnsets(new Float32Array(0), RATE)).toEqual([]);
    expect(detectOnsets(addNoise(silence(3), 0.2), RATE, 0.5).length).toBeLessThanOrEqual(1);
  });
});

describe('tempo', () => {
  it('reads click tracks from 60 to 190 beats a minute, with their first beat', async () => {
    let right = 0, n = 0;
    const wrong: string[] = [];
    for (let bpm = 60; bpm <= 190; bpm += 2.5) {
      const x = silence(11), lead = 0.11 + (bpm % 7) * 0.05;
      for (let i = 0; lead + (i * 60) / bpm < 10.9; i++) hit(x, 'click', Math.round((lead + (i * 60) / bpm) * RATE), 0.8);
      const e = estimateTempo(addNoise(x, 0.003, bpm), RATE);
      n++;
      if (e && Math.abs(e.bpm - bpm) < 0.1 && Math.abs(e.firstBeat - lead) < 0.003) right++; else wrong.push(`${bpm}: ${e?.bpm}`);
    }
    await report(`clicks 60 to 190: ${right} of ${n} within 0.1 BPM and 3 ms ${wrong.join(', ')}`);
    expect(right / n).toBeGreaterThan(0.95);
  });
  it('reads drum loops, or offers the right tempo as an alternative', async () => {
    let exact = 0, octave = 0, offered = 0, n = 0;
    for (const [name, p] of Object.entries({ ...UNSEEN, swung: PATTERNS.swung })) {
      const wrong: string[] = [];
      for (const bpm of TEMPOS) {
        const { x } = drumLoop(bpm, 4, p, { loose: 0.008, seed: bpm + 900 });
        const e = estimateTempo(addNoise(x, 0.003, bpm), RATE), is = (v: number, k = 1) => Math.abs(v / (bpm * k) - 1) < 0.01;
        n++;
        if (e && is(e.bpm)) exact++; else wrong.push(`${bpm}: ${e?.bpm}`);
        if (e && [0.5, 1, 2].some((k) => is(e.bpm, k))) octave++;
        if (e && [e.bpm, ...e.alternatives].some((v) => is(v))) offered++;
      }
      await report(`  ${name}: ${wrong.length ? `missed ${wrong.join(', ')}` : 'all'}`);
    }
    await report(`loops: exact ${exact} of ${n}, half or double allowed ${octave} of ${n}, right or among the alternatives ${offered} of ${n}`);
    expect(exact / n).toBeGreaterThan(0.6); expect(octave / n).toBeGreaterThan(0.9); expect(offered / n).toBeGreaterThan(0.9);
  });
  it('gives no tempo for one hit, a held note or silence', () => {
    const one = silence(2); hit(one, 'kick', 200);
    const held = silence(3); tone(held, 60, 0, 3);
    for (const x of [one, held, silence(2), new Float32Array(0)]) expect(estimateTempo(x, RATE)).toBeNull();
  });
});

describe('key', () => {
  const songs = {
    major: [[[0, false], [9, true], [2, true], [7, false], [0, false]], [[0, false], [5, false], [0, false], [7, false]], [[5, false], [7, false], [4, true], [9, true], [7, false], [0, false]]],
    minor: [[[0, true], [5, true], [10, false], [3, false], [7, false], [0, true]], [[0, true], [10, false], [8, false], [7, false], [0, true]], [[0, true], [7, true], [5, true], [0, true]]],
  } as const;
  it('names the key of chord progressions in all twelve keys, under noise and out of tune', async () => {
    for (const rate of [44100, 22050]) {
      let right = 0, related = 0, n = 0;
      for (const mode of ['major', 'minor'] as const) for (const chords of songs[mode]) for (let tonic = 0; tonic < 12; tonic++) {
        const e = estimateKey(addNoise(progression(tonic, chords, { rate, cents: ((tonic * 11) % 50) - 25, seconds: 0.8 }), 0.05, tonic + 40), rate);
        const other = mode === 'major' ? (tonic + 9) % 12 : (tonic + 3) % 12;
        n++;
        if (e?.tonic === tonic && e.mode === mode) { right++; related++; } else if (e?.tonic === other && e.mode !== mode) related++;
      }
      await report(`key at ${rate}: ${right} of ${n} right, ${related} of ${n} with the relative key allowed`);
      expect(right / n).toBeGreaterThan(0.85);
    }
  });
  it('gives no key for drums, noise or silence', () => {
    for (const x of [drumLoop(100, 2, PATTERNS.rock).x, addNoise(silence(2), 0.3), silence(2), new Float32Array(0)]) expect(estimateKey(x, RATE)).toBeNull();
  });
});

it('gives positions as shares when run as a task, and leaves the sound alone', async () => {
  const { x, onsets } = drumLoop(120, 1, PATTERNS.house), before = x.slice();
  const found = await analyse({ channels: [x], rate: RATE }, { kind: 'attacks', sensitivity: 0.5 });
  expect(found.map((a) => Math.round(a.at * x.length)).every((at, i) => Math.abs(at - onsets[i]) < 20)).toBe(true);
  expect(x).toEqual(before);
  expect((await analyse({ channels: [x, x], rate: RATE }, { kind: 'describe' })).tempo?.bpm).toBe(120);
});
