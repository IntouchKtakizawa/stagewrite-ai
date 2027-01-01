import { RECORDED_KITS } from '../../audio/instruments/hits';
import { ORIGINS, originOf } from '../../audio/instruments/origins';
import { RECORDED, recordedPatch } from '../../audio/instruments/recorded';
import { patchOf } from '../../audio/library/assign';
import { addInfo, LIBRARY } from '../../audio/library/catalogue';
import { newPerformance } from '../../state/performance';
import { describe, expect, it } from 'vitest';
import { renderArrangement } from '../../audio/arrange';
import { kitPatch, KITS } from '../../audio/instruments/kits';
import { PRESETS, presetPatch } from '../../audio/instruments/presets';
import { ALL_SAMPLE_PATHS } from '../../audio/presets';
import { partMix } from '../../audio/stems';
import { newInsert } from '../../audio/fx/registry';
import { makeNote } from '../../music/notes';
import { newClip, type Patch, type SoundRef } from '../../state/daw';
import { newProject, newTrack, type Project, type Track } from '../../state/project';
import { parseProject } from '../../state/schema';
import { creditLines, creditsOf, onlyOwn, usesOf } from './credits';

const id = (c: string) => c.repeat(32);
const track = (name: string, over: Partial<Track> = {}): Track => ({ ...newTrack('piano', name), id: name, ...over });
/** One bar with a note on each written track. */
const song = (tracks: Track[], over: Partial<Project> = {}, pitch = 60): Project => {
  const p = newProject();
  return parseProject({
    ...p, tracks, playback: { ...p.playback, drumsOn: false },
    sections: [{ ...p.sections[0], chords: [], notes: Object.fromEntries(tracks.filter((t) => t.kind !== 'audio').map((t) => [t.id, [makeNote({ pitch, start: 0, dur: 480, vel: 100 })]])) }], ...over,
  })!;
};
const of = (p: Project, infos?: Parameters<typeof creditsOf>[2]) => creditsOf(p, renderArrangement(p), infos);
const file = (name: string, source: 'import' | 'recording' | 'bounce' | 'starter') => ({ name, source });

describe('credits', () => {
  it('name an instrument of the library once, with a line only where its licence asks for one', () => {
    const grand = LIBRARY[0], patch = patchOf(grand.id)!, off = addInfo({ ...grand, id: 'test-by', name: 'Test harp', source: { ...grand.source, title: 'Harp set', author: 'A. Player', url: 'https://example.org/harp', licence: 'CC-BY-4.0', credit: undefined } });
    try {
      const c = of(song([track('a', { patch }), track('b', { patch }), track('c', { patch: { ...patch, set: 'test-by' } })]));
      expect(c.imported).toEqual([]);
      expect(c.bundled.map((b) => [b.id, b.parts, !!b.line])).toEqual([[`lib-${grand.id}`, [grand.name], grand.source.licence.startsWith('CC-BY')], ['lib-test-by', ['Test harp'], true]]);
      expect(creditLines(c)).toContain('Contains sounds from Harp set by A. Player, CC BY 4.0, https://example.org/harp');
    } finally { off(); }
  });
  it('name the recordings that the performance gives a built-in instrument', () => {
    const p = { ...song([track('a')]), performance: newPerformance(1) };
    expect(of(p).bundled.map((b) => b.id)).toEqual(['lib-grand-salamander']);
    expect(of({ ...p, performance: { ...p.performance, channels: { a: { set: 'old' } } } }).bundled.map((b) => b.id)).toEqual(['fluid']);
  });
  it('name the recordings that come with the app and are heard, each with its own line', () => {
    const c = of(song([track('a'), track('b', { instrument: 'ukulele' })]));
    expect(c.bundled.map((b) => [b.id, b.parts])).toEqual([['fluid', ['piano']], ['cc0', ['ukulele']]]);
    expect(creditLines(c)).toBe('Contains sounds from FluidR3 GM by Frank Wen, CC BY 3.0 US, https://creativecommons.org/licenses/by/3.0/us/');
    expect(onlyOwn(c)).toBe(false);
  });
  it('name the recorded instruments and drums of the app, and do not take them for files of the user', () => {
    const c = of(song([track('a', { patch: recordedPatch(RECORDED[0]) }), track('b', { patch: recordedPatch(RECORDED[1]) }), track('c', { kind: 'drum', patch: RECORDED_KITS[0].patch })], {}, 36));
    expect(c.imported).toEqual([]);
    expect(c.bundled.map((b) => [b.id, [...b.parts].sort()])).toEqual([['rhodes', ['recorded electric piano']], ['cc0', ['recorded clean guitar', 'recorded drum kit']]]);
    expect(c.bundled[0].about).toContain('Jeffrey Learman');
    expect(creditLines(c)).toBe('');
  });
  it('do not count what is muted, not used, or played by something else than the recordings', () => {
    const synth = presetPatch(PRESETS[0]);
    // A track with a patch goes on naming the piano it was made with.
    expect(onlyOwn(of(song([track('a', { patch: synth }), track('b', { mute: true })])))).toBe(true);
    expect(onlyOwn(of(song([track('a', { patch: kitPatch(KITS[0]), kind: 'drum' })], {}, kitPatch(KITS[0]).pads[0].note)))).toBe(true);
    const p = song([track('a')]);
    expect(onlyOwn(of({ ...p, sections: p.sections.map((s) => ({ ...s, notes: {} })) }))).toBe(true);
  });
  it('credit the drum kit, and only for the pieces that are struck', () => {
    const p = newProject(), drums = { ...p, tracks: [], sections: [{ ...p.sections[0], chords: [] }] };
    const c = of(parseProject({ ...drums, band: ['drums'] })!);
    expect(c.bundled.map((b) => b.id)).toContain('dwsd');
    expect(creditLines(c)).toContain('DWSD');
  });
  it('find a recording of the app inside an instrument of the user', () => {
    const patch: Patch = { type: 'sampler', name: 'Chopped', sound: 'sample:piano/C4.mp3' as SoundRef, params: {} };
    expect(of(song([track('a', { patch })])).bundled[0]?.parts).toEqual(['piano']);
  });
  it('tell files from outside, recordings, mixed down tracks and sounds of the app apart', () => {
    const names = ['a', 'b', 'c', 'd'], p = song(names.map((n) => track(n, { kind: 'audio' })), { clips: names.map((n) => newClip({ trackId: n, name: `Region ${n}`, asset: id(n), start: 0, length: 1 })) });
    const infos = new Map([[id('a'), file('loop.wav', 'import')], [id('b'), file('Voice 1.wav', 'recording')], [id('c'), file('Piano bounce.wav', 'bounce')], [id('d'), file('Deep kick.wav', 'starter')]]);
    expect(of(p, infos)).toMatchObject({ bundled: [], imported: ['loop.wav'], recorded: ['Voice 1.wav'], bounced: ['Piano bounce.wav'] });
    // Nothing known about a file: it counts as one from outside.
    expect(of(p).imported).toEqual(names.map((n) => `Region ${n}`));
  });
  it('name an instrument of many files once, and an impulse response on an effect that is on', () => {
    const zone = (x: string, low: number, high: number) => ({ id: x, name: x, sound: `asset:${id(x)}`, root: 60, low, high, soft: 0, loud: 127, params: {} });
    const patch = { type: 'zones', name: 'Grand.sf2', zones: [zone('a', 0, 127), zone('b', 0, 127), zone('c', 0, 10)], params: {} } as unknown as Patch;
    const room = { ...newInsert('convolution'), asset: id('e') };
    const p = song([track('a', { patch })], { strips: { a: { inserts: [room, { ...room, id: 'off', asset: id('f'), on: false }], sends: [], output: 'master' } } });
    expect(of(p).imported).toEqual(['Grand.sf2', 'Convolution reverb'].map((x) => expect.stringContaining(x.slice(0, 5))));
    expect(usesOf(p, renderArrangement(p)).map((u) => u.asset[0])).toEqual(['a', 'b', 'e']);
  });
  it('follow the part of the song that is exported', () => {
    const p = song([track('a'), track('v', { kind: 'audio' })], { clips: [newClip({ trackId: 'v', name: 'Take', asset: id('b'), start: 0, length: 1 })] }), arr = renderArrangement(p);
    const only = (x: string) => creditsOf(p, arr, new Map(), partMix(p, new Set([x])).mix);
    expect([only('a').bundled.length, only('a').imported.length]).toEqual([1, 0]);
    expect([only('v').bundled.length, only('v').imported.length]).toEqual([0, 1]);
  });
  it('say the same as SAMPLE-LICENSES.md, and know every recording that comes with the app', async () => {
    // The name is a variable so that Node's types stay out of the app.
    const module: string = 'node:fs', fs = await import(/* @vite-ignore */ module) as { readFileSync: (path: string, encoding: string) => string };
    const doc = fs.readFileSync('SAMPLE-LICENSES.md', 'utf8'), p = newProject();
    const lines = creditLines(of(parseProject({ ...p, tracks: [track('a')], sections: [{ ...p.sections[0], notes: { a: [makeNote({ pitch: 60, start: 0, dur: 9, vel: 9 })] } }] })!)).split('\n');
    expect(lines.length).toBe(2);
    for (const line of lines) expect(doc).toContain(line);
    // A folder is either one of those that are named here, or has an origin of its own.
    const sets = RECORDED.flatMap((r) => r.set.files.map((f) => f.name));
    expect([...new Set(ALL_SAMPLE_PATHS.filter((x) => !originOf(`sample:${x}`) && !sets.includes(x)).map((x) => x.split('/')[0]))].sort()).toEqual(['bass', 'drums', 'guitar', 'piano', 'ukulele']);
    for (const o of Object.values(ORIGINS)) expect(doc).toContain(o.source.replace('jRhodes3d', 'jRhodes3c'));
  });
});
