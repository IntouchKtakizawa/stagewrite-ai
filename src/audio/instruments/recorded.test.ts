// The recorded instruments: is every file there, and does every key and loudness have exactly one of them?
import { describe, expect, it, vi } from 'vitest';
import { contentId } from '../../state/assets';
import { parsePatch } from '../../state/daw';
import { ALL_SAMPLE_PATHS } from '../presets';
import { HITS, isHit, RECORDED_KITS, synthesisedFor, takeFor, takesOf } from './hits';
import { DRUMS } from './kits';
import { ORIGINS, originOf, originsOf } from './origins';
import { RECORDED, recordedPatch } from './recorded';
import { HIT_FILES, RECORDED_FILES } from './recorded-files';
import hashes from './recorded-hashes.json';
import { installSet, loadSet, setState, zoneFor } from './sets';
import { isOfApp, nameOfRef } from './sounds';

// The application itself has no types of Node, so it is named in a way the type check does not follow.
const fs: string = 'node:fs';
const { readdirSync, readFileSync } = (await import(/* @vite-ignore */ fs)) as { readdirSync: (folder: string) => string[]; readFileSync: (file: string) => Uint8Array<ArrayBuffer> };
const FOLDER = 'public/samples/', names = Object.keys(RECORDED_FILES);

describe('recorded files', () => {
  it('are all there, as they were made, and nothing else is', async () => {
    expect(Object.keys(hashes)).toEqual(names);
    for (const [name, hash] of Object.entries(hashes)) {
      const bytes = readFileSync(FOLDER + name);
      expect(bytes.length, name).toBe(RECORDED_FILES[name]);
      expect(await contentId(Uint8Array.from(bytes).buffer), name).toBe(hash);
      expect(new TextDecoder().decode(bytes.slice(0, 4)), name).toBe('fLaC');
    }
    const folders = [...new Set(names.map((n) => n.split('/')[0]))];
    expect(folders.flatMap((f) => readdirSync(FOLDER + f).map((n) => `${f}/${n}`)).sort()).toEqual([...names].sort());
  });
  it('weigh 5 MB at most, are all played by something, and are kept with all other sounds for offline use', () => {
    expect(Object.values(RECORDED_FILES).reduce((a, b) => a + b, 0)).toBeLessThan(5e6);
    const used = new Set([...RECORDED.flatMap((r) => r.set.files.map((f) => f.name)), ...Object.values(HIT_FILES).flatMap((h) => h.files)]);
    expect([...used].sort()).toEqual([...names].sort());
    for (const n of names) expect(ALL_SAMPLE_PATHS).toContain(n);
  });
  it('are credited in the list of licences, by folder', () => {
    const text = new TextDecoder().decode(readFileSync('SAMPLE-LICENSES.md'));
    for (const f of new Set(names.map((n) => n.split('/')[0]))) expect(text, f).toContain(`public/samples/${f}`);
    expect(text).toContain('Samples are from jRhodes3d - https://github.com/sfzinstruments/jlearman.jRhodes3d');
  });
});

describe.each(RECORDED.map((r) => [r.set.id, r] as const))('%s', (id, r) => {
  it('has exactly one recording for every key and loudness', () => {
    const wrong: string[] = [];
    for (let key = 0; key < 128; key++) for (let v = 1; v < 128; v++) {
      const n = r.set.zones.filter((z) => key >= z.lo && key <= z.hi && v >= (z.velLo ?? 1) && v <= (z.velHi ?? 127)).length;
      if (n !== 1) wrong.push(`key ${key} at ${v}: ${n}`);
    }
    expect(wrong).toEqual([]);
    for (const z of r.set.zones) { expect(z.root, z.file).toBeGreaterThanOrEqual(z.lo); expect(z.root, z.file).toBeLessThanOrEqual(z.hi); expect(Math.abs(z.tune ?? 0), z.file).toBeLessThan(0.25); if (z.loop) expect(z.loop[1], z.file).toBeGreaterThan(z.loop[0]); }
    expect(zoneFor(r.set, 60, 0)).toBeDefined();
  });
  it('needs no installing, is saved by its id and survives it', async () => {
    expect(await setState(id)).toBe('installed');
    await installSet(id, { fetcher: () => { throw new Error('asked the network'); } });
    const patch = recordedPatch(r);
    expect(parsePatch(JSON.parse(JSON.stringify(patch)))).toEqual(patch);
    expect(originsOf(patch)).toEqual([ORIGINS[`set:${id}`]]);
  });
  it('says at once that it did not come, and asks again the next time', async () => {
    const fetcher = vi.fn(async () => { throw new TypeError('offline'); });
    vi.stubGlobal('fetch', fetcher);
    const ctx = { sampleRate: 48000 } as BaseAudioContext;
    expect(await Promise.all([loadSet(id, ctx), loadSet(id, ctx)])).toEqual([false, false]);
    const first = fetcher.mock.calls.length;
    expect(first).toBeLessThanOrEqual(8);
    expect(await loadSet(id, ctx)).toBe(false);
    expect(fetcher.mock.calls.length).toBeGreaterThan(first);
    vi.unstubAllGlobals();
  });
});

describe('recorded drums', () => {
  it('have a recording for every loudness, the louder the later', () => {
    expect(Object.keys(HITS).sort()).toEqual(Object.keys(HIT_FILES).sort());
    for (const [name, { files, louds }] of Object.entries(HIT_FILES)) {
      expect(files.length, name).toBe((HITS[name].upTo?.length ?? 0) + 1);
      expect([...louds].sort((a, b) => a - b), name).toEqual(louds);
      const heard = Array.from({ length: 127 }, (_, i) => takesOf(`hit:${name}`).indexOf(takeFor(`hit:${name}`, (i + 1) / 127).sound));
      expect([...heard].sort((a, b) => a - b), name).toEqual(heard);
      expect(new Set(heard).size, name).toBe(files.length);
      expect(DRUMS[HITS[name].like], name).toBeDefined();
    }
  });
  it('leave every other sound as it is', () => {
    for (const ref of ['drum:studio-kick', 'asset:abc', 'sample:piano/C4.mp3', 'hit:nothing', 'hit:constructor', '']) { expect(isHit(ref)).toBe(false); expect(takeFor(ref, 1)).toEqual({ sound: ref, gain: 1 }); expect(synthesisedFor(ref)).toBe(ref); expect(originOf(ref)).toBeUndefined(); }
  });
  it('make kits that have one sound on each key, and say which of them are recorded', () => {
    for (const k of RECORDED_KITS) {
      expect(parsePatch(JSON.parse(JSON.stringify(k.patch)))).toEqual(k.patch);
      expect(new Set(k.patch.pads.map((p) => p.note)).size).toBe(k.patch.pads.length);
      for (const p of k.patch.pads) expect(isHit(p.sound) || !!DRUMS[p.sound.replace('drum:', '')], p.sound).toBe(true);
    }
    const [kit, hands] = RECORDED_KITS;
    expect(kit.patch.pads.filter((p) => !isHit(p.sound)).map((p) => p.name)).toEqual(['Floor tom', 'Low tom', 'Mid tom', 'High tom', 'Crash', 'Ride', 'Ride bell', 'Tambourine', 'Cowbell']);
    expect(hands.patch.pads.every((p) => isHit(p.sound))).toBe(true);
    expect(originsOf(kit.patch).map((o) => o.name)).toEqual(['Virtuosity Drums', 'Versilian Community Sample Library']);
  });
  it('are known as sounds of the app when they do not come', () => {
    expect(['hit:kick', 'sample:piano/C4.mp3', 'asset:abc'].map(nameOfRef).map(isOfApp)).toEqual([true, true, false]);
  });
  it('ask no song for a credit', () => { for (const o of Object.values(ORIGINS)) expect(o.songCredit).toBeNull(); });
});
