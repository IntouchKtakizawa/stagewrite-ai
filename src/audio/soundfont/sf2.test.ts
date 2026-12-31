import { describe, expect, it } from 'vitest';
import { makeSf2, sine, type FontSpec, type Gen } from '../../../tests/soundfont';
import { MOST_ZONES, openFont, readCut, readPreset, sizeOf, wav16 } from './sf2';

const tone = { name: 'Tone', rate: 44100, data: sine(441, 44100, 1000), loop: [200, 300] as [number, number], pitch: 69 };
const font = (over: Partial<FontSpec> = {}): FontSpec => ({ samples: [tone], instruments: [[{ use: 0 }]], presets: [{ name: 'Lead', parts: [{ use: 0 }] }], ...over });
const open = (spec: FontSpec | Uint8Array<ArrayBuffer>) => openFont(new Blob([spec instanceof Uint8Array ? spec : makeSf2(spec)]), 'x.sf2');
/** The first preset when its one part, or its instrument's, has these generators. */
const zones = async (inst: Gen[], preset: Gen[] = [], sample = tone) => readPreset(await open(font({ samples: [sample], instruments: [[{ gens: inst, use: 0 }]], presets: [{ name: 'P', parts: [{ gens: preset, use: 0 }] }] })), 0);

describe('a SoundFont', () => {
  it('lists its presets in order, and says whose it is', async () => {
    const f = await open(font({ name: 'My font', rights: '(c) Someone', presets: [{ name: 'Kit', bank: 128, parts: [{ use: 0 }] }, { name: 'Two', program: 5, parts: [{ use: 0 }] }, { name: 'One', program: 1, parts: [{ use: 0 }] }] }));
    expect([f.name, f.rights]).toEqual(['My font', '(c) Someone']);
    expect(f.presets.map((p) => [p.name, p.bank, p.program, p.index])).toEqual([['One', 0, 1, 2], ['Two', 0, 5, 1], ['Kit', 128, 0, 0]]);
  });
  it('gives a part its keys, root note, tuning, level and place', async () => {
    const { zones: [z] } = await zones([[43, [40, 72]], [44, [10, 90]], [58, 64], [51, 1], [52, 25], [48, 100], [17, 250]]);
    expect(z).toMatchObject({ low: 40, high: 72, soft: 10, loud: 90, root: 63, pan: 0.5 });
    expect(z.tune).toBeCloseTo(0.25);
    expect(20 * Math.log10(z.gain)).toBeCloseTo(-4);
  });
  it('adds what a preset says to what its instrument says, and keeps to the keys that both allow', async () => {
    const { zones: [z] } = await zones([[43, [20, 80]], [48, 100], [38, 0]], [[43, [60, 100]], [48, 50], [38, 1200]]);
    expect([z.low, z.high]).toEqual([60, 80]);
    expect(20 * Math.log10(z.gain)).toBeCloseTo(-6);
    expect(z.params.release).toBeCloseTo(0.69 * 2);
    expect((await zones([[43, [20, 50]]], [[43, [60, 100]]])).zones).toEqual([]);
  });
  it('lets a part share what the first one sets, unless it says otherwise', async () => {
    const f = await open(font({ instruments: [[{ gens: [[17, 500], [52, 10]] }, { gens: [[43, [0, 59]]], use: 0 }, { gens: [[43, [60, 127]], [17, -100]], use: 0 }]] }));
    expect(readPreset(f, 0).zones.map((z) => [z.low, z.pan, Math.round(z.tune * 100)])).toEqual([[0, 1, 10], [60, -0.2, 10]]);
  });
  it('turns its envelope into that of the sampler', async () => {
    const p = (await zones([[34, 0], [36, 2400], [37, 1000], [38, 1200], [8, 8400], [57, 3]])).zones[0].params;
    expect(p.attack).toBeCloseTo(1); expect(p.decay).toBeCloseTo(0.26 * 4); expect(p.release).toBeCloseTo(1.38); expect(p.lowpass).toBeCloseTo(8.176 * 128, 0); expect(p.choke).toBe(3); expect(p.sustain).toBeCloseTo(0);
    expect((await zones([])).zones[0].params).toEqual({ xfade: 0, release: 0.005 });
  });
  it('gives each key its own part when keys do not go up in semitones', async () => {
    const { zones: z } = await zones([[43, [60, 62]], [56, 50], [58, 60]]);
    expect(z.map((x) => [x.low, x.high, x.low - x.root + x.tune])).toEqual([[60, 60, 0], [61, 61, 0.5], [62, 62, 1]]);
  });
  it('says what it leaves out', async () => {
    expect((await zones([[6, 50], [11, 1200], [9, 100], [16, 200], [33, 0]])).ignored).toEqual(['vibrato and tremolo', 'filter and pitch envelopes', 'filter resonance', 'its own chorus and reverb', 'delayed starts']);
    expect((await zones([])).ignored).toEqual([]);
  });
  it('joins left and right into one stereo part', async () => {
    const pair = [{ ...tone, name: 'L', link: 1, type: 4 }, { ...tone, name: 'R', data: sine(882, 44100, 1000), link: 0, type: 2 }];
    const f = await open(font({ samples: pair, instruments: [[{ gens: [[17, -500], [54, 1]], use: 0 }, { gens: [[17, 500], [54, 1]], use: 1 }]] })), { zones: z } = readPreset(f, 0);
    expect(z).toHaveLength(1);
    expect(z[0].pan).toBe(0);
    const { channels } = await readCut(f, z[0]);
    expect(channels).toHaveLength(2);
    expect(channels[0][25]).toBe(Math.round(pair[0].data[25] * 32767)); expect(channels[1][25]).toBe(Math.round(pair[1].data[25] * 32767));
    // Different keys: two parts.
    const g = await open(font({ samples: pair, instruments: [[{ gens: [[17, -500]], use: 0 }, { gens: [[17, 500], [43, [0, 60]]], use: 1 }]] }));
    expect(readPreset(g, 0).zones.map((x) => x.pan)).toEqual([-1, 1]);
  });
  it('writes a short loop out until its ends no longer matter, and says how large it is', async () => {
    const f = await open(font({ instruments: [[{ gens: [[54, 1]], use: 0 }]] })), { zones: z } = readPreset(f, 0), cut = await readCut(f, z[0]), x = cut.channels[0];
    expect(cut.loopStart).toBeCloseTo(200 / 44100);
    expect(cut.loopEnd - cut.loopStart).toBeGreaterThanOrEqual(0.25);
    expect(((cut.loopEnd - cut.loopStart) * 44100) % 100).toBeCloseTo(0, 5);
    // It goes on evenly to its last sample.
    for (let i = 300; i < x.length; i++) expect(x[i]).toBe(x[i - 100]);
    expect(sizeOf(z).stored).toBe(wav16(cut).byteLength);
  });
});

describe('a file larger than memory', () => {
  it('is opened from its tables alone, and a preset reads only its own sound', async () => {
    const small = makeSf2(font()), at = String.fromCharCode(...small).indexOf('smpl') + 4, size = new DataView(small.buffer).getUint32(at, true), more = 2 ** 31;
    // The same file with two gigabytes of silence at the end of its sound.
    const head = small.slice(0, at + 4 + size), tail = small.slice(at + 4 + size), v = new DataView(head.buffer), sdta = String.fromCharCode(...small).indexOf('sdta') - 4;
    v.setUint32(4, small.length - 8 + more, true); v.setUint32(sdta, v.getUint32(sdta, true) + more, true); v.setUint32(at, size + more, true);
    let bytes = 0;
    const file = {
      size: small.length + more,
      slice: (a: number, b: number) => ({ arrayBuffer: () => {
        bytes += b - a;
        const out = new Uint8Array(Math.max(0, Math.min(b, small.length + more) - a));
        for (let i = 0; i < out.length; i++) { const p = a + i; out[i] = p < head.length ? head[p] : p >= head.length + more ? tail[p - head.length - more] : 0; }
        return Promise.resolve(out.buffer);
      } }),
    } as unknown as Blob;
    const f = await openFont(file), { zones: z } = readPreset(f, 0);
    await readCut(f, z[0]);
    expect(f.presets).toHaveLength(1);
    expect(bytes).toBeLessThan(5000);
  });
});

describe('a file that is damaged or means harm', () => {
  const fails = (b: Uint8Array<ArrayBuffer>) => expect(open(b).then((f) => f.presets.map((p) => readPreset(f, p.index)))).rejects.toThrow(/SoundFont/);
  it('is refused when it is something else', async () => {
    await fails(new Uint8Array(0)); await fails(new Uint8Array(5000)); await fails(new TextEncoder().encode('RIFF\x10\0\0\0WAVEfmt and so on'));
  });
  it('is refused when it is compressed', async () => {
    await expect(open(font({ version: 3 }))).rejects.toThrow('SF3');
    await expect(open(font({ samples: [{ ...tone, type: 0x11 }] })).then((f) => readPreset(f, 0))).rejects.toThrow('SF3');
  });
  it('is refused at whatever byte it is cut off, or read as far as it is whole', async () => {
    const whole = makeSf2(font());
    for (let n = 0; n < whole.length - 1; n += 37) await fails(whole.slice(0, n));
  });
  it('never does worse than refuse when any byte of its tables is wrong', async () => {
    const whole = makeSf2(font()), from = whole.length - 420;
    for (let at = 0; at < whole.length; at = at === 200 ? from : at + 1) for (const v of [0, 255, 128]) {
      const bad = whole.slice(); bad[at] = v;
      try {
        const f = await open(bad);
        for (const p of f.presets) for (const z of readPreset(f, p.index).zones) {
          expect(z.cut.end).toBeLessThanOrEqual(f.sound.size / 2); expect(z.root).toBeLessThanOrEqual(127);
          expect(Object.values(z.params).every(Number.isFinite) && Number.isFinite(z.gain) && Number.isFinite(z.tune)).toBe(true);
          expect((await readCut(f, z)).channels[0].length).toBeLessThan(80_000);
        }
      } catch (e) { expect((e as Error).message, `byte ${at} as ${v}`).toMatch(/SoundFont/); }
    }
  });
  it('cannot keep the page busy with a preset of millions of parts', async () => {
    const many = Array.from({ length: 6000 }, () => ({ use: 0 })), bad = makeSf2(font({ instruments: [many], presets: [{ name: 'Bomb', parts: many }] })), f = await open(bad), t = performance.now();
    expect(() => readPreset(f, 0)).toThrow('too complicated');
    expect(performance.now() - t).toBeLessThan(1500);
    const wide = await open(font({ instruments: [Array.from({ length: 1500 }, () => ({ use: 0 }))] })), got = readPreset(wide, 0);
    expect([got.zones.length, got.tooMany]).toEqual([MOST_ZONES, true]);
  });
  it('counts sounds that are not there', async () => {
    const v = readPreset(await open(font({ samples: [tone, { ...tone, type: 0x8001 }], instruments: [[{ use: 0 }, { use: 1 }, { use: 99 }]] })), 0);
    expect([v.zones.length, v.broken]).toEqual([1, 2]);
  });
});
