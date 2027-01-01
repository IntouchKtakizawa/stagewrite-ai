import { describe, expect, it } from 'vitest';
import { newInsert } from './fx/registry';
import { renderArrangement } from './arrange';
import { busesThatReact, partMix, partsDiffer, sourcesOf, stemsOf } from './stems';
import { FILE_KINDS, partNames } from '../features/io/fileNames';
import { encodePcm, encodeWav, peakOf, wavBytes } from './wav';
import { newClip } from '../state/daw';
import { newProject, newTrack } from '../state/project';
import { parseProject } from '../state/schema';

/** Repeatable random numbers. */
const dice = (seed = 1) => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
const ints = (b: Uint8Array<ArrayBuffer>) => new Int16Array(b.buffer, b.byteOffset, b.byteLength / 2);

describe('16-bit dither', () => {
  const N = 400_000;
  it('keeps levels between two steps, as noise that does not depend on the signal', () => {
    const variances: number[] = [];
    for (const part of [0, 0.25, 0.5, 0.75]) {
      const x = ints(encodePcm([new Float32Array(N).fill((100 + part) / 32767)], 0, N, 16, dice(7)));
      const mean = x.reduce((a, b) => a + b, 0) / N;
      expect(mean).toBeCloseTo(100 + part, 1);
      expect(Math.abs(mean - 100 - part)).toBeLessThan(0.01);
      variances.push(x.reduce((a, b) => a + (b - 100 - part) ** 2, 0) / N);
    }
    // A triangle of two steps gives 1/4 step squared whatever the signal. Without dither this runs from 0 to 1/4.
    for (const v of variances) expect(v).toBeCloseTo(0.25, 1);
    expect(Math.max(...variances) - Math.min(...variances)).toBeLessThan(0.01);
  });
  it('leaves digital silence silent, and never wraps around at full scale', () => {
    expect(ints(encodePcm([new Float32Array(1000)], 0, 1000, 16, dice())).every((x) => x === 0)).toBe(true);
    const loud = ints(encodePcm([new Float32Array(1000).fill(1.5), new Float32Array(1000).fill(-1.5)], 0, 1000, 16, dice()));
    expect(loud.every((x, i) => (i % 2 ? x < -32000 : x > 32000))).toBe(true);
  });
});

describe('WAV files', () => {
  it('are as large as announced, and float ones keep every value', async () => {
    const x = Float32Array.from([0, 0.5, -1.75, 3e-9]);
    for (const bits of [16, 24, 32] as const) expect((await encodeWav([x, x], 48000, bits)).size).toBe(wavBytes(4 / 48000, 48000, bits));
    const v = new DataView(await (await encodeWav([x, x], 44100, 32)).arrayBuffer());
    expect([v.getUint16(20, true), v.getUint32(24, true), v.getUint16(34, true)]).toEqual([3, 44100, 32]);
    expect([0, 1, 2, 3].map((i) => v.getFloat32(v.byteLength - 32 + i * 8, true))).toEqual([...x]);
  });
  it('are measured before they are written', () => {
    expect(peakOf([Float32Array.from([0.1, -1.5, 1.2]), Float32Array.from([1, 0, 0])])).toEqual({ peak: 1.5, over: 2 });
    expect(peakOf([Float32Array.from([0, NaN])]).peak).toBeNaN();
  });
});

describe('stems', () => {
  const t = (id: string, over = {}) => ({ ...newTrack('piano', id), id, kind: 'audio', ...over });
  const song = (over = {}) => parseProject({
    ...newProject(), sections: [{ ...newProject().sections[0], chords: [], notes: {} }], playback: { ...newProject().playback, drumsOn: false }, tracks: [t('Lead'), t('Lead 2'), t('Quiet', { mute: true }), t('Nothing')],
    clips: ['Lead', 'Lead 2', 'Quiet'].map((id) => newClip({ trackId: id, name: id, asset: 'a'.repeat(32), start: 0, length: 1 })),
    buses: [{ id: 'verb', name: 'Reverb', colour: 0, volume: 0.8, pan: 0, mute: false, solo: false }],
    strips: { Lead: { inserts: [], sends: [{ bus: 'verb', level: 0.5, pre: false }], output: 'master' }, verb: { inserts: [newInsert('compressor')], sends: [], output: 'master' } }, ...over,
  })!;
  const list = (p: ReturnType<typeof song>, kind: 'tracks' | 'buses') => stemsOf(p, renderArrangement(p), kind).map((s) => s.name);

  it('are the tracks that are heard, or the buses and what goes past them', () => {
    expect(list(song(), 'tracks')).toEqual(['Lead', 'Lead 2']);
    expect(list(song(), 'buses')).toEqual(['Reverb', 'Lead', 'Lead 2']);
  });
  it('say when a bus reacts to everything in it', () => {
    expect(busesThatReact(song())).toEqual(['Reverb']);
    expect(busesThatReact(song({ strips: { verb: { inserts: [newInsert('eq3')], sends: [], output: 'master' } } }))).toEqual([]);
  });
  it('have names that any system accepts, in order and all different', () => {
    const p = song({ tracks: [t('a', { name: 'A/B: "x"?' }), t('b', { name: 'a/b: "x"?' }), t('c', { name: '..' })], clips: ['a', 'b', 'c'].map((id) => newClip({ trackId: id, name: id, asset: 'a'.repeat(32), start: 0, length: 1 })) });
    const names = partNames(stemsOf(p, renderArrangement(p), 'tracks'), 'My/song', FILE_KINDS.wav);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(3);
    for (const n of names) expect(n).toMatch(/^\d\d [^<>:"/\\|?*]+\.wav$/);
  });
  it('can be a half of the song: its channels, their buses, and what ducks under the other half', () => {
    const p = song({ strips: { 'Lead 2': { inserts: [{ ...newInsert('compressor'), side: 'Lead' }], sends: [], output: 'master' }, Lead: { inserts: [], sends: [{ bus: 'verb', level: 0.5, pre: false }], output: 'master' } } });
    expect(sourcesOf(p, renderArrangement(p)).map((x) => x.id)).toEqual(['Lead', 'Lead 2']);
    const band = partMix(p, new Set(['Lead 2'])), voice = partMix(p, new Set(['Lead']));
    expect([!!band.mix['Lead 2'].silent, band.mix.verb.silent, band.mix.Lead.key, band.mix.Lead.only]).toEqual([false, true, true, []]);
    expect([!!voice.mix.Lead.silent, !!voice.mix.verb.silent, voice.mix['Lead 2'].silent]).toEqual([false, false, true]);
    expect(band.whole).toEqual(voice.whole);
  });
  it('say what keeps two halves from being the whole', () => {
    const one = new Set(['Lead']), other = new Set(['Lead 2']), clean = { ...song().master, style: 'clean' as const };
    expect(partsDiffer(song(), one, other)).toEqual({ master: song().master.style === 'classic', buses: [] });
    expect(partsDiffer(song({ master: clean }), one, other).master).toBe(false);
    const both = { inserts: [], sends: [{ bus: 'verb', level: 0.5, pre: false }], output: 'master' };
    expect(partsDiffer(song({ master: clean, strips: { Lead: both, 'Lead 2': both, verb: { inserts: [newInsert('compressor')], sends: [], output: 'master' }, master: { inserts: [newInsert('limiter')], sends: [], output: 'master' } } }), one, other)).toEqual({ master: true, buses: ['Reverb'] });
  });
});
