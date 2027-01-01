// Every set of the library against its own files: what it says it has, and that no key, touch or quality falls silent.
// Nothing is decoded here. The sound itself is measured when a set is built.
import { describe, expect, it } from 'vitest';
import { ARTICULATIONS } from '../../state/performance';
import { INSTRUMENT_INFO } from '../presets';
import { isNoise, pick } from './select';
import type { LibraryFile, LibraryInfo, LibraryZone } from './types';

const fs: string = 'node:fs';
const { readdirSync, readFileSync } = await import(/* @vite-ignore */ fs) as { readdirSync: (p: string) => string[]; readFileSync: (p: string) => Uint8Array };
const json = <T>(path: string): T => JSON.parse(new TextDecoder().decode(readFileSync(path))) as T;

const SETS = 'src/audio/library/sets', FILES = 'public/samples/lib', SOURCES = 'scripts/library/sources';
const sets = readdirSync(SETS).filter((f) => f.endsWith('.json')).map((f) => ({ name: f.slice(0, -5), info: json<LibraryInfo>(`${SETS}/${f}`) }));
const FAMILIES = ['piano', 'keys', 'organ', 'guitar', 'ukulele', 'bass', 'strings', 'harp', 'brass', 'woodwind', 'mallet', 'bell', 'percussion', 'drums', 'electronic'];
const LICENCES = ['CC0-1.0', 'CC-BY-3.0', 'CC-BY-4.0', 'Public domain', 'Iowa MIS'];
/** Sets in which a key is a thing to hit and not a pitch. */
const pads = (i: LibraryInfo) => i.family === 'drums' || i.family === 'percussion';
/** What the first block of a FLAC file says about it. */
function flac(path: string) {
  const b = readFileSync(path), rate = (b[18] << 12) | (b[19] << 4) | (b[20] >> 4), samples = (b[21] & 15) * 2 ** 32 + ((b[22] << 24) | (b[23] << 16) | (b[24] << 8) | b[25]) % 2 ** 32;
  return { flac: String.fromCharCode(...b.slice(0, 4)) === 'fLaC', size: b.length, rate, channels: ((b[20] >> 1) & 7) + 1, seconds: (samples < 0 ? samples + 2 ** 32 : samples) / rate };
}

it('finds the sets', () => { expect(sets.length).toBeGreaterThan(0); });

describe.each(sets)('$name', ({ name, info }) => {
  const dir = `${FILES}/${info.id}@${info.rev}`, { version, zones, bytes } = json<LibraryFile>(`${dir}/zones.json`);
  const notes = zones.filter((z) => !isNoise(z)), tierOf = (z: LibraryZone) => z.tier ?? 1, [low, high] = info.range;

  it('says who made it, and that it may be used', () => {
    expect(info.id).toBe(name);
    expect(FAMILIES).toContain(info.family);
    expect(LICENCES).toContain(info.source.licence);
    for (const text of [info.name, info.about, info.source.title, info.source.author, info.source.version, info.source.changes]) expect(text.trim()).not.toBe('');
    expect(info.source.url).toMatch(/^https:\/\//);
    // A licence that asks for a credit gets one.
    if (info.source.licence.startsWith('CC-BY')) expect(info.source.credit).toBeTruthy();
    const made = json<{ id: string; files: Record<string, { sha256: string }> }>(`${SOURCES}/${info.id}.json`), files = Object.entries(made.files);
    expect(made.id).toBe(info.id);
    expect(files.length).toBeGreaterThan(0);
    for (const [url, f] of files) { expect(url).toMatch(/^https:\/\//); expect(f.sha256).toMatch(/^[0-9a-f]{64}$/); }
  });

  it('has exactly the files it lists, and counts them as they are', () => {
    expect(version).toBe(1);
    const listed = [...new Set(zones.map((z) => z.file))].sort();
    expect(readdirSync(dir).filter((f) => f !== 'zones.json').sort()).toEqual(listed);
    expect(Object.keys(bytes).sort()).toEqual(listed);
    const wrong: string[] = [];
    for (const f of listed) {
      const x = flac(`${dir}/${f}`);
      if (!x.flac || x.rate !== 44100 || x.channels > 2 || x.size !== bytes[f] || !(x.seconds > 0.02)) wrong.push(`${f} ${JSON.stringify(x)}`);
      for (const z of zones) if (z.file === f && z.loop && !(z.loop[0] >= 0 && z.loop[1] > z.loop[0] && z.loop[1] <= x.seconds + 0.001)) wrong.push(`${f} loops ${z.loop} in ${x.seconds} s`);
    }
    expect(wrong).toEqual([]);
    for (const t of [1, 2, 3]) expect(info.bytes[t - 1]).toBe([...new Set(zones.filter((z) => tierOf(z) <= t).map((z) => z.file))].reduce((n, f) => n + bytes[f], 0));
    expect(info.recordings).toBe(listed.length);
    expect([...info.articulations].sort()).toEqual([...new Set(notes.map((z) => z.art ?? 'sustain'))].sort());
    for (const a of info.articulations) expect(ARTICULATIONS).toContain(a);
  });

  it('has sound values the engine can use', () => {
    expect(low).toBeGreaterThanOrEqual(0); expect(high).toBeLessThanOrEqual(127); expect(low).toBeLessThanOrEqual(high);
    expect(info.home).toBeGreaterThanOrEqual(low); expect(info.home).toBeLessThanOrEqual(high);
    expect(Number.isInteger(info.gm) && info.gm >= 0 && info.gm <= 127).toBe(true);
    expect(info.like === 'drums' || info.like in INSTRUMENT_INFO).toBe(true);
    expect(info.sound.release).toBeGreaterThan(0); expect(info.sound.voices).toBeGreaterThan(0);
    expect(info.sound.sense).toBeGreaterThanOrEqual(0); expect(info.sound.sense).toBeLessThanOrEqual(60);
    const wrong = zones.filter((z) => !(z.lo >= 0 && z.lo <= z.hi && z.hi <= 127 && z.root >= 0 && z.root <= 127 && (z.vlo ?? 1) >= 1 && (z.vlo ?? 1) <= (z.vhi ?? 127) && (z.vhi ?? 127) <= 127 && [1, 2, 3].includes(tierOf(z)) && Math.abs(z.tune ?? 0) < 1 && Math.abs(z.gain ?? 0) < 60));
    expect(wrong).toEqual([]);
  });

  it('answers every key at every strength in every quality', () => {
    const keys = pads(info) ? [...new Set(notes.flatMap((z) => Array.from({ length: z.hi - z.lo + 1 }, (_, i) => z.lo + i)))] : Array.from({ length: high - low + 1 }, (_, i) => low + i), silent = new Set<string>(), far = new Set<string>();
    for (const tier of [1, 2, 3] as const) for (const pitch of keys) for (const v of [1, 20, 40, 64, 90, 112, 127]) {
      const found = pick(zones, { pitch, vel: v / 127, tier });
      if (!found.length) silent.add(`key ${pitch}, strength ${v}, quality ${tier}`);
      for (const { zone } of found) {
        if (tierOf(zone) > tier) silent.add(`key ${pitch} needs ${zone.file} in quality ${tier}`);
        // Further than this a recording no longer sounds like the key it stands in for.
        if (!pads(info) && Math.abs(zone.root - pitch) > 4) far.add(`key ${pitch} from ${zone.file}`);
      }
    }
    expect([...silent]).toEqual([]);
    expect([...far]).toEqual([]);
  });

  it('leaves no strength between two layers', () => {
    const gaps: string[] = [];
    // All takes, strings and strokes of one way of playing together, on each key that has any.
    for (const art of info.articulations) for (let key = 0; key < 128; key++) {
      const here = notes.filter((z) => (z.art ?? 'sustain') === art && key >= z.lo && key <= z.hi);
      if (here.length) for (let v = 1; v < 128; v++) if (!here.some((z) => v >= (z.vlo ?? 1) && v <= (z.vhi ?? 127))) { gaps.push(`${art} ${key} at ${v}`); break; }
    }
    expect(gaps).toEqual([]);
  });

  it('holds the notes of an organ, and never loops what rings by itself', () => {
    if (info.family === 'organ') expect(notes.filter((z) => !z.loop)).toEqual([]);
    if (info.family === 'bell') expect(zones.filter((z) => z.loop)).toEqual([]);
  });
});
