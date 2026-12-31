import { describe, expect, it, vi } from 'vitest';
import { fillParams } from '../types';
import { nearestNote, PitchTrack, PitchTracker, pitchCurve, renderNotes, Shifter, shifterLatency, sungNotes, tuneFx, hzToMidi, VOICE_RANGES } from './pitch';
import { centsOff, clicks, idleControls, levelAt, midiHz, noise, rmsDb, run, sing, span, type Vowel } from './testVoices';

vi.setConfig({ testTimeout: 120_000 });
const SR = 48000, LATE = shifterLatency(SR);
const tune = (x: Float32Array, p: Record<string, number>, sr = SR) => run(tuneFx.create(sr), fillParams(tuneFx.params, p), x)[0].subarray(shifterLatency(sr));
const mean = (a: readonly number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const worst = (a: readonly number[]) => Math.max(...a.map(Math.abs));
const less = (a: Float32Array, b: Float32Array) => a.map((x, i) => x - b[i]);
/** Low, middle and high voices of men and women: vowel, note, and which `range` they are. */
const SINGERS: [Vowel, number, number][] = [['aMale', 41, 2], ['iMale', 48, 2], ['uMale', 53, 1], ['aFemale', 62, 1], ['iFemale', 69, 1], ['uFemale', 76, 0], ['aFemale', 81, 0]];

describe('finding the pitch', () => {
  it.each([44100, 48000, 96000])('follows singers with vibrato and breath, without octave errors, at %i Hz', (sr) => {
    let frames = 0, wrong = 0, missed = 0, ghosts = 0; const errors: number[] = [];
    for (const [vowel, note, range] of SINGERS) {
      const at = (t: number) => note + 0.6 * Math.sin(2 * Math.PI * 5.5 * t), x = sing(sr, { seconds: 1.2, vowel, breath: 0.2, hiss: 0.05, pitch: (t) => (t < 0.2 || t > 1 ? null : at(t)) });
      const t = new PitchTracker(sr, VOICE_RANGES[range].low, VOICE_RANGES[range].high);
      for (let i = 0; i + 128 <= x.length; i += 128) if (t.push(x.subarray(i, i + 128), 128)) {
        const time = (t.now - t.lag) / sr;
        if (time > 0.24 && time < 0.96) { frames++; if (!t.voiced) missed++; else { const e = (hzToMidi(sr / t.period) - at(time)) * 100; if (Math.abs(e) > 300) wrong++; else errors.push(e); } }
        else if ((time < 0.16 || time > 1.04) && t.voiced) ghosts++;
      }
    }
    console.log(`tracker ${sr}: ${frames} frames, ${wrong} octave errors, ${missed} missed, ${ghosts} voiced in hiss, off by ${mean(errors.map(Math.abs)).toFixed(1)} cents`);
    expect(wrong).toBe(0); expect(missed / frames).toBeLessThan(0.01); expect(ghosts).toBeLessThan(3);
    expect(mean(errors.map(Math.abs))).toBeLessThan(6);
  });

  it('copes with a rough voice in a noisy room', () => {
    let frames = 0, wrong = 0, missed = 0, shaky = 0;
    for (const [vowel, note, range] of SINGERS) {
      const r = noise(note), x = sing(SR, { seconds: 1.2, vowel, breath: 0.6, pitch: (() => { let drift = 0; return () => { drift = drift * 0.9995 + r() * 0.004; return note + drift; }; })() });
      // Every period a little louder or softer than the last, and room noise 26 dB below the voice.
      const level = rmsDb(x); for (let i = 0; i < x.length; i++) x[i] = x[i] * (1 + 0.25 * Math.sin((2 * Math.PI * midiHz(note) * i) / SR / 2.3)) + r() * 1.73 * 10 ** ((level - 26) / 20);
      const t = new PitchTracker(SR, VOICE_RANGES[range].low, VOICE_RANGES[range].high);
      for (let i = 0; i + 128 <= x.length; i += 128) if (t.push(x.subarray(i, i + 128), 128) && i > 4000) { frames++; const e = Math.abs(hzToMidi(SR / t.period) - note); if (!t.voiced) missed++; else if (e > 3) wrong++; else if (e > 0.8) shaky++; }
    }
    console.log(`rough voice: ${frames} frames, ${wrong} octave errors, ${missed} missed, ${shaky} more than 80 cents off`);
    expect(wrong / frames).toBeLessThan(0.01); expect(missed / frames).toBeLessThan(0.03);
  });

  it('follows a leap of an octave, in both directions', () => {
    for (const vowel of ['iMale', 'aFemale', 'uFemale'] as Vowel[]) for (const low of [48, 60]) for (const leap of [12, -12]) {
      const at = (t: number) => (leap > 0 ? low : low + 12) + leap * Math.min(1, Math.max(0, (t - 0.3) / 0.06)), x = sing(SR, { seconds: 0.7, vowel, pitch: at }), t = new PitchTracker(SR, 85, 1000);
      let wrong = 0, lost = 0;
      for (let i = 0; i + 128 <= x.length; i += 128) if (t.push(x.subarray(i, i + 128), 128) && i > 4000) { if (!t.voiced) lost++; else if (Math.abs(hzToMidi(SR / t.period) - at((t.now - t.lag) / SR)) > 3) wrong++; }
      // So steep a slide (twelve semitones in 60 ms, or 11 measurements) may be lost while it lasts, but never taken for another octave.
      expect(wrong).toBeLessThan(3); expect(lost).toBeLessThan(14);
    }
  });

  it('hears no pitch in silence, noise or hiss', () => {
    const r = noise(3);
    for (const make of [() => 0, () => r() * 0.3, () => r() * 1e-4]) {
      const x = Float32Array.from({ length: SR }, make), t = new PitchTracker(SR, 85, 1000); let voiced = 0;
      for (let i = 0; i + 128 <= SR; i += 128) if (t.push(x.subarray(i, i + 128), 128) && t.voiced) voiced++;
      expect(voiced).toBe(0);
    }
  });
});

describe('moving the pitch', () => {
  it.each([44100, 48000, 96000])('gives back the same sound, exactly as late as declared, when it has nothing to do, at %i Hz', (sr) => {
    const r = noise(9), late = tuneFx.latency!(sr);
    const voice = sing(sr, { seconds: 1.5, breath: 0.2, hiss: 0.1, pitch: (t) => (t % 0.5 < 0.1 ? null : 41 + t * 6) });
    for (const x of [voice, Float32Array.from({ length: sr }, () => r() * 0.4)]) {
      const [out] = run(tuneFx.create(sr), fillParams(tuneFx.params, { strength: 0, range: 2 }), x);
      expect(rmsDb(less(out.slice(late), x), 0, x.length - late)).toBeLessThan(-120);
    }
  });

  it('never reads ahead of what has arrived, for the lowest voice moved furthest', () => {
    for (const shift of [-12, 12]) for (const formants of [0, 1]) for (const throat of [-12, 12]) {
      const x = sing(SR, { seconds: 1, vowel: 'aMale', pitch: (t) => (t < 0.05 ? null : 36 + t) }), t = new PitchTracker(SR, 62, 600), track = new PitchTrack(t.hop), s = new Shifter(SR), a = new Float32Array(128), b = new Float32Array(128);
      for (let i = 0; i + 128 <= x.length; i += 128) { const k = x.subarray(i, i + 128); if (t.push(k, 128)) track.add(t.now / t.hop, t.voiced, t.period, shift, true); s.process(k, k, a, b, 128, t.smooth, track, t.lag, formants, throat); }
      expect(s.spare).toBeGreaterThanOrEqual(8);
    }
  });

  it('keeps the vowel while the note moves, and moves the vowel only when asked', () => {
    // How far each band is from a singer who really sings the new note, in dB.
    const bands = (x: Float32Array, f0: number) => { const out: number[] = []; for (let b = 0; b < 8; b++) { let e = 1e-12; for (let k = 1; k * f0 < 4200; k++) if (Math.floor((k * f0) / 525) === b) e += 10 ** (levelAt(x, SR, k * f0, 20000, 60000) / 10); out.push(10 * Math.log10(e)); } return out; };
    const report: string[] = [];
    for (const [vowel, note, range] of [['aMale', 45, 2], ['iMale', 45, 2], ['uMale', 50, 2], ['aFemale', 60, 1], ['iFemale', 60, 1]] as [Vowel, number, number][]) for (const shift of [-5, -2, 2, 5]) {
      const x = sing(SR, { seconds: 1.4, vowel, pitch: () => note }), ideal = bands(sing(SR, { seconds: 1.4, vowel, pitch: () => note + shift }), midiHz(note + shift));
      const off = [100, 0].map((formants) => { const got = bands(tune(x, { strength: 0, transpose: shift, formants, range }), midiHz(note + shift)), near = ideal.map((v, i) => [v, got[i]]).filter(([v]) => v > Math.max(...ideal) - 30); const d = mean(near.map(([v, g]) => g - v)); return Math.sqrt(mean(near.map(([v, g]) => (g - v - d) ** 2))); });
      report.push(`${vowel} ${shift}: ${off.map((o) => o.toFixed(1)).join(' / ')}`);
      expect(off[0]).toBeLessThan(5);
    }
    console.log('formant error in dB, kept / not kept:', report.join('; '));
    // An octave's worth of formants: the strongest region of the vowel moves up by the throat's setting.
    const x = sing(SR, { seconds: 1.4, vowel: 'aMale', pitch: () => 45 }), centre = (y: Float32Array) => { let a = 0, b = 0; for (let k = 1; k < 60; k++) { const f = k * midiHz(45), e = 10 ** (levelAt(y, SR, f, 20000, 60000) / 10); a += e * f; b += e; } return a / b; };
    const base = centre(tune(x, { strength: 0, range: 2 })), up = centre(tune(x, { strength: 0, range: 2, throat: 4 }));
    console.log(`formant shift of 4 semitones moves the middle of the spectrum by ${(12 * Math.log2(up / base)).toFixed(1)}`);
    expect(12 * Math.log2(up / base)).toBeGreaterThan(2.5); expect(12 * Math.log2(up / base)).toBeLessThan(5.5);
    expect(worst(centsOff(tune(x, { strength: 0, range: 2, throat: 4 }), SR, 45, span(0.4, 1.2)))).toBeLessThan(5);
  });

  it('gives a clean tone: every period like the one before', () => {
    // The target is a whole number of samples long, so what differs from period to period is roughness and nothing else. The worst tenth of a second counts.
    const rough = (y: Float32Array, period: number) => { let top = -200; for (let a = 24000; a + 4800 + period < 72000; a += 4800) top = Math.max(top, rmsDb(Float32Array.from({ length: 4800 }, (_, i) => y[a + i] - y[a + i + period])) - rmsDb(y, a, a + 4800)); return top; };
    const report: string[] = [];
    for (const [vowel, period, range] of [['aMale', 500, 2], ['iMale', 400, 2], ['uMale', 320, 1], ['aFemale', 200, 1], ['iFemale', 160, 1], ['uFemale', 100, 0]] as [Vowel, number, number][]) {
      const m = hzToMidi(SR / period), near = Math.round(m), one = (pitch: (t: number) => number, p: Record<string, number>) => rough(tune(sing(SR, { seconds: 1.6, vowel, pitch }), { range, ...p }), period);
      const still = Math.max(...[-5, -2, 2, 5].map((d) => one(() => m - d, { strength: 0, transpose: d })), ...[-0.4, 0.4].map((d) => one(() => m - d, { strength: 0, detune: d * 100 })));
      // Vibrato ironed flat: the vowel really does change a little as the voice passes through it.
      const flat = one((t) => near + 0.4 * Math.sin(2 * Math.PI * 5.5 * t), { mode: 1, speed: 0, vibrato: 0, detune: (m - near) * 100 });
      report.push(`${vowel} ${still.toFixed(0)}/${flat.toFixed(0)}`);
      expect(still, vowel).toBeLessThan(-50); expect(flat, vowel).toBeLessThan(-25);
    }
    console.log('difference between periods in dB, steady/vibrato made flat, worst case:', report.join(', '));
  });

  it('stays as loud', () => {
    for (const transpose of [-12, -7, -3, 3, 7]) { const x = sing(SR, { seconds: 1.2, vowel: 'aMale', pitch: (t) => 47 + 2 * Math.sin(3 * t) }); expect(Math.abs(rmsDb(tune(x, { strength: 0, transpose, range: 2 }), 5000, 50000) - rmsDb(x, 5000, 50000))).toBeLessThan(1.5); }
  });
});

describe('correcting', () => {
  it('brings every singer to the note, within two cents on average', () => {
    const report: string[] = [];
    for (const [vowel, note, range] of SINGERS) for (const mode of [0, 1, 2]) {
      const x = sing(SR, { seconds: 1.4, vowel, breath: 0.1, hiss: 0.05, pitch: (t) => (t < 0.1 ? null : note + 0.35) }), off = centsOff(tune(x, { mode, range }), SR, note, span(0.7, 1.2));
      if (!mode) report.push(`${note}: ${mean(off).toFixed(2)} (worst ${worst(off).toFixed(1)})`);
      expect(Math.abs(mean(off))).toBeLessThan(2); expect(worst(off)).toBeLessThan(7);
    }
    console.log('cents left of 35:', report.join(', '));
  });

  it('takes as long as the retune time says', () => {
    const x = sing(SR, { seconds: 1.6, pitch: () => 50.4 });
    for (const speed of [0, 50, 200, 400]) {
      const times = span(0.03, 1.2, 0.005), off = centsOff(tune(x, { mode: 1, speed, range: 2 }), SR, 50, times), there = times[off.findIndex((c) => c < 4)];
      console.log(`retune ${speed} ms: nine tenths after ${(there * 1000).toFixed(0)} ms`);
      expect(there * 1000).toBeLessThan(speed + 45); expect(there * 1000).toBeGreaterThan(speed - 25);
    }
    const half = centsOff(tune(x, { mode: 1, speed: 0, strength: 50, range: 2 }), SR, 50, span(0.4, 1.2));
    expect(mean(half)).toBeGreaterThan(18); expect(mean(half)).toBeLessThan(22);
  });

  it('keeps as much vibrato as it is told, and goes on correcting its middle', () => {
    const x = sing(SR, { seconds: 2, vowel: 'aFemale', breath: 0.1, pitch: (t) => 62.3 + 0.5 * Math.sin(2 * Math.PI * 5.5 * t) }), swing = (p: Record<string, number>) => { const o = centsOff(tune(x, p), SR, 62, span(0.8, 1.71)); return [mean(o), (Math.max(...o) - Math.min(...o)) / 2]; };
    const all = swing({ mode: 1, speed: 0, vibrato: 100 }), some = swing({ mode: 1, speed: 0, vibrato: 20 }), none = swing({ mode: 1, speed: 0, vibrato: 0 });
    console.log(`vibrato of 50 cents: kept ${all.map((v) => v.toFixed(1))}, held to 20 ${some.map((v) => v.toFixed(1))}, removed ${none.map((v) => v.toFixed(1))} (middle, swing)`);
    for (const [middle] of [all, some, none]) expect(Math.abs(middle)).toBeLessThan(4);
    expect(all[1]).toBeGreaterThan(42); expect(some[1]).toBeGreaterThan(14); expect(some[1]).toBeLessThan(24); expect(none[1]).toBeLessThan(5);
  });

  it('leaves slides alone in natural mode and turns them into steps in the others', () => {
    const at = (t: number) => 50 + 4 * Math.min(1, Math.max(0, (t - 0.5) / 0.3)), x = sing(SR, { seconds: 1.4, pitch: at }), times = span(0.56, 0.75);
    // How far the slide is from the nearest semitone, on average: 25 cents for an even slide.
    const rough = [0, 1, 2].map((mode) => mean(centsOff(tune(x, { mode, speed: 0, vibrato: 0, range: 2 }), SR, 52, times).map((c) => Math.abs(c - 100 * Math.round(c / 100)))));
    console.log('slide, cents from the nearest note, natural/modern/hard:', rough.map((r) => r.toFixed(1)).join(' '));
    expect(rough[0]).toBeGreaterThan(18); expect(rough[1]).toBeLessThan(14); expect(rough[2]).toBeLessThan(14);
    // Hard starts a note on pitch whatever the time; modern slides there.
    const y = sing(SR, { seconds: 1, pitch: () => 50.4 }), start = [1, 2].map((mode) => mean(centsOff(tune(y, { mode, speed: 300, range: 2 }), SR, 50, span(0.06, 0.12))));
    expect(start[0]).toBeGreaterThan(20); expect(Math.abs(start[1])).toBeLessThan(3);
  });

  it('knows its scales', () => {
    expect([60.9, 61.4, 63.2, 66.4].map((m) => nearestNote(m, 0, 1))).toEqual([60, 62, 64, 67]);
    expect(nearestNote(61.2, 2, 1)).toBe(61); expect(nearestNote(66, 0, 6)).toBe(66); expect(nearestNote(64.2, 0, 5)).toBe(65);
    const x = sing(SR, { seconds: 1.2, pitch: () => 61.2 });
    expect(Math.abs(mean(centsOff(tune(x, { scale: 1, key: 0, mode: 2 }), SR, 62, span(0.4, 1))))).toBeLessThan(3);
    expect(Math.abs(mean(centsOff(tune(x, { scale: 1, key: 2, mode: 2 }), SR, 61, span(0.4, 1))))).toBeLessThan(3);
  });

  it('does not click where a voice begins or ends, and leaves consonants as they are', () => {
    const report: string[] = [];
    for (const [vowel, note, range] of SINGERS) {
      const x = sing(SR, { seconds: 1.8, vowel, pitch: (t) => (t % 0.3 < 0.12 ? null : note + 0.4) }), y = tune(x, { mode: 2, speed: 0, range, transpose: 2 });
      report.push(`${note}: ${clicks(x, SR).toFixed(0)}/${clicks(y, SR).toFixed(0)}`);
      expect(clicks(y, SR)).toBeLessThan(-62);
    }
    console.log('loudest above 14 kHz, dry/corrected:', report.join(' '));
    const x = sing(SR, { seconds: 1.2, hiss: 0.3, pitch: (t) => (t > 0.4 && t < 0.8 ? 50.4 : null) }), y = tune(x, { range: 2, mode: 2, transpose: 5 });
    expect(rmsDb(less(y.slice(0, SR * 0.38), x.slice(0, SR * 0.38)))).toBeLessThan(-120);
    expect(rmsDb(less(y.slice(SR * 0.86, SR * 1.1), x.slice(SR * 0.86, SR * 1.1)))).toBeLessThan(-120);
  });

  it('lets silence, noise and chords through without harm', () => {
    const r = noise(5), hard = { mode: 2, speed: 0 };
    expect(rmsDb(tune(new Float32Array(SR), hard))).toBeLessThan(-150);
    const hiss = Float32Array.from({ length: SR }, () => r() * 0.3); expect(rmsDb(less(tune(hiss, hard), hiss), 0, SR - LATE)).toBeLessThan(-120);
    const chord = Float32Array.from({ length: SR }, (_, i) => 0.1 * [48.3, 55.2, 64.4].reduce((s, m) => s + [1, 0.5, 0.3].reduce((u, a, h) => u + a * Math.sin((2 * Math.PI * (h + 1) * midiHz(m) * i) / SR), 0), 0)), y = tune(chord, hard);
    expect(Math.abs(rmsDb(y, 5000, 40000) - rmsDb(chord, 5000, 40000))).toBeLessThan(2);
    expect(clicks(y, SR, 4000)).toBeLessThan(-60);
  });

  it('does the same in blocks of any size, and has no idle control', () => {
    const x = sing(SR, { seconds: 1.2, breath: 0.1, hiss: 0.05, pitch: (t) => (t < 0.1 ? null : 53.35 + 3 * Math.max(0, t - 0.6) + 0.4 * Math.sin(2 * Math.PI * 5.5 * t)) }), p = fillParams(tuneFx.params, { mode: 1, transpose: 3 });
    const [a] = run(tuneFx.create(SR), p, x), [b] = run(tuneFx.create(SR), p, x, x, 32);
    expect(rmsDb(less(a, b))).toBeLessThan(-100);
    const off = { formants: { transpose: 5 }, vibrato: { speed: 0, mode: 1 }, key: { scale: 1, mode: 2 }, mode: { speed: 100 }, scale: { mode: 2, key: 1 }, mix: { transpose: 5 } };
    // A voice that passes every note of an octave gives every key and scale something to say.
    const wide = sing(SR, { seconds: 2.4, pitch: (t) => 48.3 + 5 * t + 0.4 * Math.sin(35 * t) });
    expect(idleControls(tuneFx, SR, wide, off).filter((s) => !s.startsWith('range'))).toEqual([]);
    // Each range hears voices the others miss.
    const low = sing(SR, { seconds: 0.8, pitch: () => 38.4 }), high = sing(SR, { seconds: 0.8, vowel: 'uFemale', pitch: () => 87.4 });
    const heard = (y: Float32Array, range: number) => { const k = tuneFx.create(SR); run(k, fillParams(tuneFx.params, { range }), y); return k.meter!(); };
    expect(heard(low, 2)).toBeCloseTo(38.4, 1); expect(Math.abs(heard(low, 0) - 38.4)).toBeGreaterThan(5);
    expect(heard(high, 0)).toBeCloseTo(87.4, 1); expect(Math.abs(heard(high, 2) - 87.4)).toBeGreaterThan(5);
  });
});

describe('whole recordings', () => {
  const tones = [60.3, 62.2, 63.8, 63.8, 67.3, 65.1];
  const x = sing(SR, { seconds: 3.3, vowel: 'aFemale', breath: 0.1, hiss: 0.03, pitch: (t) => { const k = Math.floor(t / 0.5), f = t % 0.5; return k > 5 || (k === 2 && f > 0.42) ? null : tones[k] + 0.4 * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, f * 4); } });
  const curve = pitchCurve(x, SR), notes = sungNotes(curve);

  it('draws the pitch and finds the notes in it', () => {
    expect(notes.map((n) => n.note)).toEqual([60, 62, 64, 64, 67, 65]);
    notes.forEach((n, i) => { expect(Math.abs(n.midi - tones[i])).toBeLessThan(0.12); expect(Math.abs(n.start - i * 0.5)).toBeLessThan(0.05); });
    expect(sungNotes(curve, { key: 0, scale: 4 }).map((n) => n.note)).toEqual([60, 62, 64, 64, 67, 64]);
    expect(sungNotes(pitchCurve(new Float32Array(SR), SR))).toEqual([]);
  });

  it('moves one note and leaves the rest of the recording untouched', () => {
    const n = notes[1], [out] = renderNotes([x], curve, [{ start: n.start, end: n.end, shift: 3, steady: 1 }]);
    expect(out.length).toBe(x.length);
    expect(rmsDb(less(out, x), 0, 0.45 * SR)).toBeLessThan(-100);
    expect(rmsDb(less(out, x), 1.6 * SR, x.length)).toBeLessThan(-100);
    const off = centsOff(out, SR, n.midi + 3, span(0.62, 0.92)), dry = centsOff(x, SR, n.midi, span(0.62, 0.92));
    console.log(`note moved by 3 and held steady: off by ${mean(off).toFixed(1)} cents, swing ${worst(off.map((o) => o - mean(off))).toFixed(1)} of ${worst(dry.map((o) => o - mean(dry))).toFixed(1)}`);
    expect(Math.abs(mean(off))).toBeLessThan(6); expect(worst(off.map((o) => o - mean(off)))).toBeLessThan(8);
    expect(Math.abs(mean(centsOff(out, SR, tones[2], span(1.1, 1.3))))).toBeLessThan(12);
    const same = renderNotes([x, x], curve, []); expect(same).toHaveLength(2); expect(rmsDb(less(same[1], x))).toBeLessThan(-100);
  });
});
