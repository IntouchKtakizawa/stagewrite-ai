// What every effect must keep to, whatever it does. Effects added later are checked here too.
import { describe, expect, it, vi } from 'vitest';
import { EFFECTS } from '../registry';
import { fillParams, fromUnit, type KernelEffect } from '../types';
import { finite, hiss, make, peak, rms, run, SR, step, tone } from '../testing';
import { Noise } from '../dsp';
import { KERNELS } from '.';

// Long sounds, and several test runs may share the machine.
vi.setConfig({ testTimeout: 120_000 });

describe('the list of effects', () => {
  it('has ids that can be saved and automated, each once', () => {
    expect(new Set(EFFECTS.map((e) => e.id)).size).toBe(EFFECTS.length);
    for (const e of EFFECTS) {
      expect(e.id).toMatch(/^[A-Za-z0-9]+$/);
      expect(new Set(e.params.map((p) => p.id)).size, e.id).toBe(e.params.length);
      for (const p of e.params) {
        expect(p.id, e.id).toMatch(/^[A-Za-z0-9]+$/);
        // The audio thread uses this name for bypassing.
        expect(p.id).not.toBe('on');
        expect(p.min, `${e.id} ${p.id}`).toBeLessThan(p.max);
        expect(p.def >= p.min && p.def <= p.max, `${e.id} ${p.id}`).toBe(true);
        if (p.scale === 'log') expect(p.min, `${e.id} ${p.id}`).toBeGreaterThan(0);
        if (p.options) expect(p.options.length, `${e.id} ${p.id}`).toBe(p.max - p.min + 1);
      }
      for (const s of e.presets ?? []) for (const [id, v] of Object.entries(s.params)) {
        const d = e.params.find((p) => p.id === id);
        expect(d, `${e.id}, ${s.name}: ${id}`).toBeDefined();
        expect(v >= d!.min && v <= d!.max, `${e.id}, ${s.name}: ${id}`).toBe(true);
      }
    }
  });
});

const music = (sr: number) => { const n = hiss(1, 0.15, 5, sr); return make(1, (t, i) => 0.3 * Math.sin(2 * Math.PI * 110 * t) * Math.exp(-((t * 4) % 1) * 3) + 0.2 * Math.sin(2 * Math.PI * 1760 * t) + n[i] * Math.exp(-((t * 8) % 1) * 9), sr); };
const random = (fx: KernelEffect, seed: number) => { const n = new Noise(seed); return () => Object.fromEntries(fx.params.map((d) => [d.id, fromUnit(d, n.next())])); };

describe.each(KERNELS.map((k) => [k.id, k] as const))('%s', (_, fx) => {
  it.each([44100, 48000, 96000])('gives finite sound at %i Hz, with every preset and at every limit', (sr) => {
    const x = music(sr).subarray(0, Math.round(sr * 0.3)), y = hiss(0.3, 0.2, 9, sr);
    const sets = [{}, ...(fx.presets ?? []).map((p) => p.params), Object.fromEntries(fx.params.map((d) => [d.id, d.min])), Object.fromEntries(fx.params.map((d) => [d.id, d.max]))];
    for (const p of sets) { const out = run(fx, p, x, y, sr); expect(finite(out.l) && finite(out.r), JSON.stringify(p)).toBe(true); if (sets.indexOf(p) < sets.length - 2) expect(peak(out.l, 0, Infinity, sr), JSON.stringify(p)).toBeLessThan(5); }
  });

  it('survives every knob being thrown about, and settles afterwards', () => {
    const roll = random(fx, 31), x = music(SR); let p = roll();
    const kernel = fx.create(SR);
    const wild = run(fx, (b) => { if (b % 3 === 0) p = roll(); return p; }, x, x, SR, kernel);
    expect(finite(wild.l) && finite(wild.r)).toBe(true);
    const calm = run(fx, {}, x, x, SR, kernel);
    expect(finite(calm.l)).toBe(true); expect(peak(calm.l, 0.5)).toBeLessThan(5);
    if (kernel.meter) expect(Number.isFinite(kernel.meter())).toBe(true);
  });

  it('turns silence into silence and gives the same twice', () => {
    const quiet = run(fx, {}, new Float32Array(SR / 2));
    // The one effect that makes a noise of its own.
    if (fx.id !== 'lofi') expect(peak(quiet.l)).toBe(0);
    const x = music(SR), a = run(fx, {}, x), b = run(fx, {}, x);
    expect(a.l).toEqual(b.l); expect(a.r).toEqual(b.r);
  });

  it('fades out within its tail', () => {
    for (const params of [{}, ...(fx.presets ?? []).map((p) => p.params)]) {
      const p = fillParams(fx.params, params), late = (fx.latency?.(SR) ?? 0) / SR, tail = Math.min(12, fx.tail?.(p) ?? 0);
      if (fx.id === 'lofi') { p.hiss = 0; p.crackle = 0; }
      const n = Math.round((0.5 + late + tail + 0.4) * SR), x = new Float32Array(n), y = new Float32Array(n); x.set(music(SR).subarray(0, SR / 2)); y.set(x.map((v) => v * 0.4));
      const out = run(fx, p, x, y), before = rms(out.l, 0.1, 0.5);
      if ((fx.tail?.(p) ?? 0) <= 12) expect(20 * Math.log10(rms(out.l, 0.5 + late + tail + 0.15) / before + 1e-9), JSON.stringify(params)).toBeLessThan(-55);
    }
  });

  it('comes to rest in silence, without the tiny numbers that slow processors down', () => {
    // Numbers too small to hear can take some processors a hundred times longer, so the last thing to
    // come out must be nothing at all, not less and less of something.
    const kernel = fx.create(SR), x = music(SR);
    run(fx, {}, x, x, SR, kernel); run(fx, {}, x, x, SR, kernel);
    // 60 dB down after one tail, and what is left is dropped at 400 dB.
    const long = 5 + 7.5 * (fx.tail?.(fillParams(fx.params)) ?? 0), rest = run(fx, {}, new Float32Array(Math.round(SR * long)), undefined, SR, kernel);
    if (fx.id !== 'lofi') expect(peak(rest.l, long - 1)).toBe(0);
  });

  // Fewer bits are steps by nature.
  it.skipIf(fx.id === 'bitcrusher')('does not click when a knob is moved', () => {
    // Low tones have only small steps between samples. Anything sharp that appears comes from the knob.
    // The sides differ, or nothing that works on the difference would be tried.
    const x = tone(100, 0.25, 0.5), y = make(0.5, (t) => 0.2 * Math.sin(2 * Math.PI * 80 * t + 1)), own = step(x), report: string[] = [];
    const worst = (r: { l: Float32Array; r: Float32Array }, from: number, to?: number) => Math.max(step(r.l, from, to), step(r.r, from, to));
    // A band at 0 dB does nothing, wherever it is moved.
    const busy = Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].flatMap((n) => [[`on${n}`, 1], [`g${n}`, 6]])), lively = Object.fromEntries([1, 2, 3, 4].flatMap((n) => [[`g${n}`, 4], [`d${n}`, -8], [`h${n}`, -40]]));
    const base = fillParams(fx.params, fx.id === 'lofi' ? { hiss: 0, crackle: 0 } : fx.id === 'eq8' ? busy : fx.id === 'dynamiceq' ? lively : {});
    for (const d of fx.params) {
      const a = { ...base, [d.id]: d.min }, b = { ...base, [d.id]: d.max };
      // Effects that bend the wave have steps of their own, so compare with standing still.
      const calm = Math.max(own, worst(run(fx, a, x, y), 0.15), worst(run(fx, b, x, y), 0.15)), moved = worst(run(fx, (k) => (k < 80 ? a : b), x, y), 0.18);
      if (moved > calm * 3 && moved > 0.02) report.push(`${d.id} ${moved.toFixed(3)} (${(moved / calm).toFixed(1)}x)`);
    }
    expect(report).toEqual([]);
  });
});
