import { describe, expect, it, vi } from 'vitest';
import { fillParams } from '../types';
import { ampFx, cabFx, cabinetResponse, evenLoudness, octaverFx, stackGain, wahFx, type Stack } from './guitar';
import { centsOff, clicks, idleControls, levelAt, midiHz, noise, pluck, rmsDb, run, span } from './testVoices';

vi.setConfig({ testTimeout: 120_000 });
const SR = 48000;
const amp = (x: Float32Array, p: Record<string, number>, sr = SR) => run(ampFx.create(sr), fillParams(ampFx.params, p), x)[0];
const sine = (hz: number, level: number, seconds = 1, sr = SR) => Float32Array.from({ length: Math.round(sr * seconds) }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / sr));
const NAMES = ampFx.params[0].options!, GUITAR = pluck(SR, [40, 47, 52, 56], 1.5, 0.75), BASS = pluck(SR, [28], 1.5, 0.75);

describe('tone stack', () => {
  it('is the real circuit: the formula agrees with solving the circuit itself', () => {
    const parts: Stack = { r1: 220e3, r2: 1e6, r3: 22e3, r4: 33e3, c1: 470e-12, c2: 22e-9, c3: 22e-9 };
    // Four unknown voltages: top of the treble control, the slope resistor's end, the top of the bass control, and the middle control's top; its wiper is the fifth.
    const solve = (t: number, m: number, l: number, hz: number) => {
      const w = 2 * Math.PI * hz, N = 5, a = Array.from({ length: N }, () => Array.from({ length: N + 1 }, () => [0, 0]));
      const join = (i: number, j: number, re: number, im: number) => { a[i][i][0] += re; a[i][i][1] += im; if (j >= 0) { a[j][j][0] += re; a[j][j][1] += im; a[i][j][0] -= re; a[i][j][1] -= im; a[j][i][0] -= re; a[j][i][1] -= im; } };
      const source = (i: number, re: number, im: number) => { a[i][i][0] += re; a[i][i][1] += im; a[i][N][0] += re; a[i][N][1] += im; };
      source(0, 0, w * parts.c1); source(1, 1 / parts.r4, 0);
      join(0, 2, 1 / parts.r1, 0); join(1, 2, 0, w * parts.c2); join(1, 4, 0, w * parts.c3); join(2, 3, 1 / (l * parts.r2), 0); join(3, 4, 1 / ((1 - m) * parts.r3), 0); join(4, -1, 1 / (m * parts.r3), 0);
      const mul = (p: number[], q: number[]) => [p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]], div = (p: number[], q: number[]) => { const d = q[0] ** 2 + q[1] ** 2; return [(p[0] * q[0] + p[1] * q[1]) / d, (p[1] * q[0] - p[0] * q[1]) / d]; };
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (j !== i) { const f = div(a[j][i], a[i][i]); for (let k = i; k <= N; k++) { const v = mul(f, a[i][k]); a[j][k][0] -= v[0]; a[j][k][1] -= v[1]; } }
      const v = a.map((row, i) => div(row[N], row[i])); return Math.hypot(v[2][0] + t * (v[0][0] - v[2][0]), v[2][1] + t * (v[0][1] - v[2][1]));
    };
    for (const t of [0.01, 0.5, 1]) for (const m of [0.02, 0.5, 0.98]) for (const l of [0.01, 0.1, 1]) for (const hz of [40, 200, 700, 2500, 9000]) expect(stackGain(parts, t, m, l, hz) / solve(t, m, l, hz)).toBeCloseTo(1, 3);
  });
});

describe('amplifier', () => {
  it('is as late as it says, at every sample rate and for every model', () => {
    for (const sr of [44100, 48000, 96000]) for (const model of [0, 1, 2, 3]) {
      // The filters inside bend the timing of low and high sounds. A very short click shows when the sound itself arrives.
      const x = new Float32Array(2048); x[200] = 1e-4;
      const y = amp(x, { model, drive: 0 }, sr); let at = 0; y.forEach((v, i) => { if (Math.abs(v) > Math.abs(y[at])) at = i; });
      // Up to three samples (0.06 ms) come from those inner filters, which are part of the sound.
      expect(at - 200 - ampFx.latency!(sr)).toBeGreaterThanOrEqual(0); expect(at - 200 - ampFx.latency!(sr)).toBeLessThanOrEqual(sr > 48000 ? 5 : 3);
    }
  });

  it('distorts more from model to model and with the drive, with the overtones of valves', () => {
    const report: string[] = [], distortion = (model: number, drive: number, level = 0.1) => { const y = amp(sine(220, level), { model, drive }), h = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => 10 ** (levelAt(y, SR, 220 * k, SR / 2) / 20)); return { all: (100 * Math.hypot(...h.slice(1))) / h[0], even: h[1] / h[0], odd: h[2] / h[0] }; };
    const all = [0, 1, 2, 3].map((model) => [0, 4, 10].map((drive) => distortion(model, drive)));
    all.forEach((a, i) => report.push(`${NAMES[i]} ${a.map((d) => d.all.toFixed(1)).join('/')}%`));
    console.log('distortion of a tone at -20 dB, drive 0/4/10:', report.join(', '));
    expect(all[0][0].all).toBeLessThan(3); expect(all[0][2].all).toBeGreaterThan(8);
    expect(all[1][1].all).toBeGreaterThan(all[0][1].all); expect(all[2][1].all).toBeGreaterThan(all[1][1].all * 0.9);
    // Quiet distortion is mostly even: one valve bends one side of the wave first.
    expect(all[0][1].even).toBeGreaterThan(all[0][1].odd * 3);
    // Playing softly cleans a crunch up.
    expect(distortion(1, 3, 0.01).all).toBeLessThan(distortion(1, 3, 0.3).all / 3);
  });

  it('keeps aliasing far below the sound, at full drive', () => {
    const report: string[] = [];
    for (const model of [0, 1, 2, 3]) for (const hz of [1244.5, 4987]) {
      const y = amp(sine(hz, 0.4, 1), { model, drive: 10, treble: 10, presence: 10 }), top = Math.max(...Array.from({ length: Math.floor(20000 / hz) }, (_, k) => levelAt(y, SR, hz * (k + 1), SR / 3)));
      let worst = -200;
      for (let k = 2; k < 160; k++) { let f = (k * hz) % SR; if (f > SR / 2) f = SR - f; if (f < 60 || f > 18000 || Math.abs(f - hz * Math.round(f / hz)) < 40) continue; worst = Math.max(worst, levelAt(y, SR, f, SR / 3)); }
      report.push(`${NAMES[model]} ${hz}: ${(worst - top).toFixed(0)}`);
      expect(worst - top).toBeLessThan(hz < 2000 ? -70 : -50);
    }
    console.log('strongest alias against the strongest true tone, dB:', report.join(', '));
  });

  it('plays every model equally loud at its usual settings, and stays in bounds', () => {
    const levels = [0, 1, 2, 3].map((model) => rmsDb(amp(model === 3 ? BASS : GUITAR, { model })));
    console.log('loudness of the models:', levels.map((v) => v.toFixed(1)).join(' '), 'from', rmsDb(GUITAR).toFixed(1));
    expect(Math.max(...levels) - Math.min(...levels)).toBeLessThan(3);
    for (const model of [0, 1, 2, 3]) {
      const r = noise(3), y = amp(Float32Array.from({ length: SR / 2 }, () => r()), { model, drive: 10, bass: 10, middle: 10, treble: 10, presence: 10, master: 10 });
      let peak = 0; for (const v of y) peak = Math.max(peak, Math.abs(v)); expect(peak).toBeLessThan(4);
      expect(rmsDb(amp(new Float32Array(SR / 2), { model, drive: 10 }))).toBeLessThan(-150);
      // A steady tone leaves no offset behind.
      const s = amp(sine(110, 0.3), { model, drive: 8 }); let mean = 0; for (let i = SR / 2; i < SR; i++) mean += s[i] / (SR / 2); expect(Math.abs(mean)).toBeLessThan(0.003);
    }
  });

  it('gives way under a loud chord and recovers', () => {
    const x = sine(110, 0.4, 1.2).map((v, i) => (i < SR * 0.1 ? v * 0.05 : v)), burst = (sag: number) => { const y = amp(x, { model: 0, drive: 6, master: 9, sag }); return rmsDb(y, SR * 0.105, SR * 0.115) - rmsDb(y, SR * 0.6, SR * 0.9); };
    console.log(`first 10 ms of a loud note above the rest: ${burst(0).toFixed(1)} dB without sag, ${burst(100).toFixed(1)} with`);
    expect(burst(100) - burst(0)).toBeGreaterThan(1.5);
  });

  it('has no idle control and changes model without a click', () => {
    expect(idleControls(ampFx, SR, GUITAR.subarray(0, 30000), { sag: { master: 8 } }, { model: 1, drive: 3 })).toEqual([]);
    const soft = sine(150, 0.05, 1), k = ampFx.create(SR), [y] = run(k, (at) => fillParams(ampFx.params, { model: at < SR / 2 ? 0 : 3, drive: 1 }), soft);
    expect(clicks(y, SR, 4000)).toBeLessThan(-75);
    // A sound in mono that turns stereo halfway: the right side neither drops out nor clicks.
    const left = sine(150, 0.05, 1), right = left.map((v, i) => (i < SR / 2 ? v : v * 0.999)), [, turned] = run(ampFx.create(SR), fillParams(ampFx.params, {}), left, right);
    expect(clicks(turned, SR, 4000)).toBeLessThan(-75);
    expect(Math.abs(rmsDb(turned, SR / 2, SR / 2 + 960) - rmsDb(turned, SR / 4, SR / 4 + 960))).toBeLessThan(1);
    // Both sides are kept apart once they differ.
    const [a, b] = run(ampFx.create(SR), fillParams(ampFx.params, {}), sine(200, 0.1, 0.5), sine(300, 0.1, 0.5));
    expect(levelAt(a, SR, 300, 12000)).toBeLessThan(-70); expect(levelAt(b, SR, 300, 12000)).toBeGreaterThan(-30);
  });
});

describe('cabinet', () => {
  const at = (r: Float32Array, hz: number, sr = SR) => { let a = 0, b = 0; r.forEach((v, i) => { a += v * Math.cos((2 * Math.PI * hz * i) / sr); b += v * Math.sin((2 * Math.PI * hz * i) / sr); }); return 20 * Math.log10(Math.hypot(a, b)); };
  const names = cabFx.params[0].options!, mics = cabFx.params[1].options!;
  it('sounds like loudspeakers: full in the middle, nothing at the top, and starting at once', () => {
    names.forEach((name, c) => {
      const r = cabinetResponse(SR, c, 0, 0.3, 0.04), hz = [40, 80, 150, 400, 1000, 2500, 5000, 10000, 15000];
      console.log(`${name}: ${hz.map((f) => `${f} ${at(r, f).toFixed(0)}`).join(', ')}`);
      expect(at(r, 10000)).toBeLessThan(-14); expect(at(r, 15000)).toBeLessThan(at(r, 5000) - 18); expect(at(r, c < 4 ? 40 : 25)).toBeLessThan(-9);
      let peak = 0; r.forEach((v, i) => { if (Math.abs(v) > Math.abs(r[peak])) peak = i; }); expect(peak).toBeLessThan(SR * 0.0004);
      let late = 0, all = 0; r.forEach((v, i) => { all += v * v; if (i > r.length * 0.8) late += v * v; }); expect(late / all).toBeLessThan(1e-4);
      expect(evenLoudness([r], SR)).toBeCloseTo(1, 2);
    });
  });
  it('has cabinets and microphones that differ, and places them', () => {
    const hz = [60, 100, 200, 400, 800, 1500, 2500, 4000, 6000, 9000], shape = (r: Float32Array) => hz.map((f) => at(r, f)), apart = (a: number[], b: number[]) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0) / a.length);
    const cabs = names.map((_, c) => shape(cabinetResponse(SR, c, 0, 0.3, 0.04))), heard = mics.map((_, m) => shape(cabinetResponse(SR, 1, m, 0.3, 0.04)));
    for (const set of [cabs, heard]) for (let i = 0; i < set.length; i++) for (let j = 0; j < i; j++) expect(apart(set[i], set[j])).toBeGreaterThan(1.5);
    const centre = cabinetResponse(SR, 2, 0, 0, 0.03), edge = cabinetResponse(SR, 2, 0, 1, 0.03), far = cabinetResponse(SR, 2, 1, 0, 0.8), near = cabinetResponse(SR, 2, 1, 0, 0.02);
    expect(at(centre, 5000) - at(centre, 300) - at(edge, 5000) + at(edge, 300)).toBeGreaterThan(5);
    // Close up, a microphone hears more of the lows.
    expect(at(near, 60) - at(near, 1000) - at(far, 60) + at(far, 1000)).toBeGreaterThan(2);
  });
  it('is the same at every sample rate', () => {
    for (const hz of [80, 400, 2500, 6000]) { const v = [44100, 48000, 96000].map((sr) => at(cabinetResponse(sr, 2, 0, 0.3, 0.04), hz, sr)); expect(Math.max(...v) - Math.min(...v)).toBeLessThan(1); }
  });
});

describe('wah', () => {
  const peakOf = (p: Record<string, number>) => { const hz = Array.from({ length: 60 }, (_, i) => 150 * 1.06 ** i), levels = hz.map((f) => levelAt(run(wahFx.create(SR), fillParams(wahFx.params, p), sine(f, 0.1, 0.3))[0], SR, f, 7000) + 20); const i = levels.indexOf(Math.max(...levels)); return { hz: hz[i], db: levels[i] }; };
  it('peaks where the pedal is', () => {
    const heel = peakOf({ position: 0 }), toe = peakOf({ position: 100 }), middle = peakOf({ position: 50 });
    console.log('wah:', [heel, middle, toe].map((p) => `${p.hz.toFixed(0)} Hz ${p.db.toFixed(1)} dB`).join(', '));
    expect(heel.hz / 380).toBeGreaterThan(0.94); expect(heel.hz / 380).toBeLessThan(1.06); expect(toe.hz / 2200).toBeGreaterThan(0.94); expect(toe.hz / 2200).toBeLessThan(1.06);
    expect(middle.hz).toBeGreaterThan(850); expect(middle.hz).toBeLessThan(980);
  });
  it('opens when the playing is loud, and never clicks or runs away', () => {
    const r = noise(5), hiss = Float32Array.from({ length: SR }, (_, i) => r() * (i < SR / 2 ? 0.01 : 0.6)), [y] = run(wahFx.create(SR), fillParams(wahFx.params, { mode: 1, position: 0, sense: 100 }), hiss);
    const tilt = (a: number, b: number) => { const s = (from: number, to: number) => { let e = 0; for (let f = from; f < to; f += 40) e += 10 ** (levelAt(y, SR, f, a, b) / 10); return 10 * Math.log10(e); }; return s(1600, 2800) - s(250, 500); };
    expect(tilt(SR * 0.7, SR) - tilt(SR * 0.2, SR / 2)).toBeGreaterThan(8);
    const [z] = run(wahFx.create(SR), (at) => fillParams(wahFx.params, { position: at % 9600 < 4800 ? 0 : 100, q: 12 }), sine(200, 0.3)); expect(clicks(z, SR, 2000)).toBeLessThan(-60);
    let peak = 0; for (const v of z) peak = Math.max(peak, Math.abs(v)); expect(peak).toBeLessThan(1.2);
  });
  it('has no idle control', () => { expect(idleControls(wahFx, SR, GUITAR.subarray(0, 40000), { sense: { mode: 1 }, decay: { mode: 1 }, position: { mode: 0 } }, { position: 30 })).toEqual([]); });
});

describe('octaver', () => {
  it('adds the octave below and above a single note', () => {
    const report: string[] = [];
    for (const note of [33, 40, 47, 55, 64]) {
      const x = pluck(SR, [note], 1), low = run(octaverFx.create(SR), fillParams(octaverFx.params, { down: 100, dry: 0, tone: 0 }), x)[0], high = run(octaverFx.create(SR), fillParams(octaverFx.params, { down: 0, up: 100, dry: 0 }), x)[0], f = midiHz(note);
      const down = levelAt(low, SR, f / 2, 9000, 40000), up = levelAt(high, SR, f * 2, 9000, 40000);
      report.push(`${note}: ${(down - levelAt(low, SR, f, 9000, 40000)).toFixed(0)}/${(up - levelAt(high, SR, f, 9000, 40000)).toFixed(0)}`);
      expect(down - levelAt(low, SR, f, 9000, 40000)).toBeGreaterThan(12); expect(up - levelAt(high, SR, f, 9000, 40000)).toBeGreaterThan(20);
      expect(Math.abs(down - levelAt(x, SR, f, 9000, 40000))).toBeLessThan(7);
      expect(Math.max(...centsOff(low, SR, note - 12, span(0.3, 0.7, 0.05)).map(Math.abs))).toBeLessThan(15);
      expect(clicks(low, SR)).toBeLessThan(-70);
    }
    console.log('octaver, dB by which the new octave stands over what is left of the note, below/above:', report.join(' '));
  });
  it('has no idle control and is silent for silence', () => {
    expect(idleControls(octaverFx, SR, pluck(SR, [45], 1), { tone: { down: 100 } })).toEqual([]);
    expect(rmsDb(run(octaverFx.create(SR), fillParams(octaverFx.params, { up: 100 }), new Float32Array(SR))[0])).toBeLessThan(-150);
  });
});
