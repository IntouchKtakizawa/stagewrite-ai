// A song is saved in the oldest format that holds it, and never loses anything without saying so.
import { newInsert } from '../audio/fx/registry';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ALL_EFFECTS, effectOf } from '../audio/fx/registry';
import { RECORDED_KITS } from '../audio/instruments/hits';
import { DRUMS, KITS, kitPatch } from '../audio/instruments/kits';
import { isPreset, PRESETS } from '../audio/instruments/presets';
import { RECORDED } from '../audio/instruments/recorded';
import { patchOf } from '../audio/library/assign';
import { drumForVersion4, FORMAT, formatOf, forVersion4, MIDDLE_FORMAT, NEW_EFFECTS, NEW_KITS, NEW_SOUNDS, newerParts, OLD_FORMAT, STAND_INS, stamped } from './format';
import type { GenRecipe } from '../music/generate/types';
import { newClip } from './daw';
import { newPerformance } from './performance';
import { newProject, newTrack } from './project';
import { decodeShare, encodeShare, parseProject, type Project } from './schema';

const plain = (): Project => ({ ...newProject(), id: 'song', createdAt: 1, updatedAt: 10, tracks: [{ ...newTrack('piano', 'Keys'), id: 'keys' }] });
const section = (over: object) => (p: Project): Project => ({ ...p, sections: [{ ...p.sections[0], ...over }] });
const RECIPE: GenRecipe = {
  v: 1, seed: 7, sections: { a: 'verse' }, parts: [{ role: 'bass', trackId: 'keys', seed: 3, mark: 'a:1f' }],
  settings: { style: 'trap', bpm: 145, tonic: 6, mode: 'minor', mood: 'dark', energy: 0.5, complexity: 0.4, swing: 0, seconds: 120, bassWeight: 0.8, drumVariation: 0.5, melodyComplexity: 0.5, acoustic: 0.5, space: 0.5, groove: 0.5, roles: ['drums', 'bass'], sounds: { bass: 'bass-boom' }, wants: [{ section: 'intro', manner: 'cinematic' }, { section: 'bridge' }] },
};
/** Every single thing version 5 added, on an otherwise plain song. */
const NEWER: Record<string, (p: Project) => Project> = {
  kickOnly: (p) => ({ ...p, strips: { ...p.strips, keys: { inserts: [newInsert('compressor', { highcut: 90 })], sends: [], output: 'master' } } }),
  band: (p) => ({ ...p, band: ['bass'] }), gone: (p) => ({ ...p, band: ['bass'], gone: ['drums'] }), order: (p) => ({ ...p, order: ['keys', 'chords', 'bass', 'drums'] }),
  looks: (p) => ({ ...p, looks: { keys: { hidden: true } } }), stacks: (p) => ({ ...p, stacks: [{ id: 'f', name: 'F', colour: 1, closed: false }] }), linked: (p) => ({ ...p, stacks: [{ id: 'f', name: 'F', colour: 1, closed: false, linked: true }] }),
  stackBus: (p) => ({ ...p, buses: [{ id: 'g', name: 'G', colour: 0, volume: 1, pan: 0, mute: false, solo: false }], stacks: [{ id: 'f', name: 'F', colour: 1, closed: true, bus: 'g' }] }), memo: (p) => ({ ...p, memo: 'x' }),
  recipe: (p) => ({ ...p, recipe: RECIPE }),
  bandPan: (p) => ({ ...p, playback: { ...p.playback, pan: { drums: -0.4 } } }),
  blend: (p) => ({ ...p, strips: { ...p.strips, keys: { inserts: [{ ...newInsert('reverb'), mix: 0.5 }], sends: [], output: 'master' } } }),
  instrumentLine: (p) => ({ ...p, automation: [{ id: 'l', channel: 'keys', target: 'inst:cutoff', on: true, points: [{ id: 'q', tick: 0, value: 0.5, curve: 'linear' }] }] }),
  muteLine: (p) => ({ ...p, automation: [{ id: 'l', channel: 'keys', target: 'mute', on: true, points: [{ id: 'q', tick: 0, value: 1, curve: 'hold' }] }] }),
  glide: (p) => ({ ...p, tempo: [{ id: 't', tick: 960, bpm: 90, glide: true }] }),
  trim: (p) => ({ ...p, strips: { keys: { inserts: [], sends: [], output: 'master', trim: -6 } } }), invert: (p) => ({ ...p, strips: { keys: { inserts: [], sends: [], output: 'master', invert: true } } }),
  macros: (p) => ({ ...p, strips: { keys: { inserts: [{ id: 'i', type: 'reverb', on: true, params: { mix: 20 } }], sends: [], output: 'master', macros: [{ id: 'm', name: 'Space', value: 0.5, maps: [{ insert: 'i', param: 'mix', from: 0, to: 0.4 }] }] } } }),
  effect: (p) => ({ ...p, strips: { keys: { inserts: [{ id: 'i', type: 'reverb', on: true, params: { out: 0 } }, { id: 'j', type: 'graphiceq', on: true, params: { out: 3 } }], sends: [], output: 'master' } }, automation: [{ id: 'l', channel: 'keys', target: 'fx:j:out', on: true, points: [{ id: 'q', tick: 0, value: 1, curve: 'linear' }] }] }),
  sound: (p) => ({ ...p, tracks: [{ ...p.tracks[0], patch: { type: 'synth', preset: 'fx-siren', name: 'Siren', params: {} } }] }),
  kit: (p) => ({ ...p, tracks: [{ ...p.tracks[0], kind: 'drum', patch: kitPatch(KITS.find((k) => k.id === 'drill')!) }] }),
  drumInSampler: (p) => ({ ...p, tracks: [{ ...p.tracks[0], patch: { type: 'sampler', name: 'Snap', sound: 'drum:rnb-snap', params: {} } }] }),
  recordedPiano: (p) => ({ ...p, tracks: [{ ...p.tracks[0], patch: { type: 'samples', set: 'recorded-epiano', name: 'Recorded electric piano', params: {} } }] }),
  recordedKit: (p) => ({ ...p, tracks: [{ ...p.tracks[0], kind: 'drum', patch: RECORDED_KITS[0].patch }] }),
  curve: (p) => ({ ...p, automation: [{ id: 'l', channel: 'keys', target: 'volume', on: true, points: [{ id: 'q', tick: 0, value: 1, curve: 'slow' }] }] }),
  grid: (p) => ({ ...p, patterns: [{ id: 'x', name: 'x', steps: 12, grid: 160, swing: 0, humanize: 0, lanes: [] }] }),
  shift: (p) => ({ ...p, patterns: [{ id: 'x', name: 'x', steps: 16, swing: 0, humanize: 0, lanes: [{ note: 36, steps: [{ at: 0, vel: 100, prob: 1, shift: -7 }] }] }] }),
  pitch: (p) => ({ ...p, patterns: [{ id: 'x', name: 'x', steps: 16, swing: 0, humanize: 0, lanes: [{ note: 36, steps: [{ at: 0, vel: 100, prob: 1, pitch: 3.5 }] }] }] }),
  pan: (p) => ({ ...p, patterns: [{ id: 'x', name: 'x', steps: 16, swing: 0, humanize: 0, lanes: [{ note: 36, steps: [{ at: 0, vel: 100, prob: 1, pan: -0.5 }] }] }] }),
  laneSwing: (p) => ({ ...p, patterns: [{ id: 'x', name: 'x', steps: 16, swing: 0.5, humanize: 0, lanes: [{ note: 36, swing: 0, steps: [{ at: 1, vel: 100, prob: 1 }] }] }] }),
  ramp: (p) => ({ ...p, patterns: [{ id: 'x', name: 'x', steps: 16, swing: 0, humanize: 0, lanes: [{ note: 36, steps: [{ at: 0, vel: 100, prob: 1, roll: 4, ramp: 1 }] }] }] }),
  roll: (p) => ({ ...p, patterns: [{ id: 'x', name: 'x', steps: 16, swing: 0, humanize: 0, lanes: [{ note: 36, steps: [{ at: 0, vel: 100, prob: 1, roll: 3 }] }] }] }),
  lead: (p) => ({ ...p, patterns: [{ id: 'x', name: 'x', steps: 16, swing: 0, humanize: 0, lanes: [] }], blocks: [{ id: 'b', trackId: 'keys', patternId: 'x', start: 0, length: 960, lead: 480 }] }),
  bend: (p) => ({ ...p, tracks: [{ ...p.tracks[0], bend: 12 }] }),
  arp: (p) => ({ ...p, tracks: [{ ...p.tracks[0], arp: { order: 'up', rate: 240, octaves: 2, gate: 0.5 } }] }),
  zones: (p) => ({ ...p, tracks: [{ ...p.tracks[0], patch: { type: 'zones', name: 'z', params: {}, zones: [{ sound: 'asset:a', low: 0, high: 60, soft: 0, loud: 127, root: 50, tune: 0, gain: 1, pan: 0, loopStart: 0, loopEnd: 0, params: { decay: 2, choke: 1 } }] } }] }),
  groups: (p) => ({ ...p, timeSig: { num: 8, den: 8, groups: [3, 3, 2] } }), sectionGroups: section({ timeSig: { num: 5, den: 8, groups: [2, 3] } }),
  key: section({ key: { tonic: 2, mode: 'dorian' } }), colour: section({ colour: 3 }), controls: section({ controls: { keys: [{ tick: 0, control: 64, value: 1 }] } }),
  comp: (p) => ({ ...p, clips: [{ take: 1, mute: true }, { take: 2, mute: true }, { take: 2, piece: true }].map((o, i) => newClip({ id: `c${i}`, trackId: 'keys', name: 'V', asset: 'a', start: 0, length: 2, takes: 'g', ...o })) }),
  ...Object.fromEntries(Object.entries({ hits: [{ at: 0.5 }, { at: 1, hand: true }, { at: 1.5, off: true }], character: 'drums', formants: 0, dips: [{ start: 0.2, end: 0.5, db: -10 }] }).map(([k, v]) => [k, (p: Project) => ({ ...p, clips: [newClip({ id: 'c', trackId: 'keys', name: 'V', asset: 'a', start: 0, length: 2, [k]: v })] })])),
  drums: (p) => section({ drums: { ...p.playback.drums, kick: p.playback.drums.kick.map((x) => !x) } })(p),
};
/** The same for version 6. */
const NEWEST: Record<string, (p: Project) => Project> = {
  performance: (p) => ({ ...p, performance: { ...newPerformance(5), song: { preset: 'natural', params: { human: 80 } }, channels: { keys: { set: 'old' } }, sections: { [p.sections[0].id]: 0.5 } } }),
  touch: (p) => section({ notes: { keys: [{ id: 'n', pitch: 60, start: 0, dur: 240, vel: 90, art: 'mute', string: 2, stroke: 'up', human: 0.5 }] } })(p),
};

describe('the format of a song', () => {
  it('stays that of version 4 for a song that version 4 can hold', () => {
    expect(plain().schemaVersion).toBe(OLD_FORMAT);
    expect(parseProject(plain())!.schemaVersion).toBe(OLD_FORMAT);
    expect(newerParts(plain())).toEqual([]);
  });
  it.each(Object.entries({ ...NEWER, ...NEWEST }))('is the new one with %s, which is kept, named and left out of a copy for version 4', (_name, make) => {
    const p = stamped(make(plain())), read = parseProject(JSON.parse(JSON.stringify(p)))!;
    expect(p.schemaVersion).toBe(_name in NEWEST ? FORMAT : MIDDLE_FORMAT);
    expect(read).toEqual(p);
    expect(newerParts(p)).toHaveLength(1);
    const old = forVersion4(p);
    expect(formatOf(old)).toBe(OLD_FORMAT);
    expect(newerParts(old)).toEqual([]);
    expect(parseProject(JSON.parse(JSON.stringify(old)))).toEqual(old);
  });
  it('knows every effect and sound that version 4 lacks', () => {
    // Version 4 had 41 effects with the one hosted plugin, and 291 sounds. One that is added later has to be put in the lists in format.ts.
    expect(ALL_EFFECTS.filter((e) => !NEW_EFFECTS.has(e.id))).toHaveLength(41);
    expect(PRESETS.filter((x) => !NEW_SOUNDS.has(x.id))).toHaveLength(291);
    for (const id of NEW_EFFECTS) expect(effectOf(id)?.id).toBe(id);
    for (const id of NEW_SOUNDS) expect(isPreset(id), id).toBe(true);
  });
  it('knows every kit that version 4 lacks, and a drum it has for each of theirs', () => {
    // Version 4 had 15 kits. A drum it does not know is silent there.
    expect(KITS.filter((k) => !Object.hasOwn(NEW_KITS, k.id))).toHaveLength(15);
    for (const k of KITS) for (const { key } of k.pieces) {
      const to = drumForVersion4(`drum:${key}`).replace('drum:', '');
      if (Object.hasOwn(NEW_KITS, k.id)) { expect(to in DRUMS, `${key} ${to}`).toBe(true); expect(Object.keys(NEW_KITS).some((id) => to.startsWith(`${id}-`)), key).toBe(false); } else expect(to).toBe(key);
    }
    const p = forVersion4(NEWER.kit(plain())), patch = p.tracks[0].patch;
    expect(patch?.type === 'pads' && patch.pads.find((x) => x.note === 36)?.sound).toBe('drum:trap-kick');
    expect(drumForVersion4('asset:drill-kick')).toBe('asset:drill-kick');
  });
  it('takes only the new effects away from a channel, with their automation', () => {
    const old = forVersion4(NEWER.effect(plain()));
    expect(old.strips.keys.inserts.map((i) => i.type)).toEqual(['reverb']);
    expect(old.automation).toEqual([]);
  });
  it('reads a recipe from a file with care, and drops one it does not know', () => {
    const read = (recipe: unknown) => parseProject({ ...plain(), schemaVersion: FORMAT, recipe })!.recipe;
    expect(read({ ...RECIPE, v: 2 })).toEqual({ ...RECIPE, v: 2 });
    expect(read({ ...RECIPE, v: 3 })).toBeUndefined();
    // Songs from before these settings existed are in the middle of each.
    const { acoustic: _a, space: _s, groove: _g, ...before } = RECIPE.settings;
    expect(read({ ...RECIPE, settings: before })).toEqual(RECIPE);
    expect(read({ ...RECIPE, settings: { ...RECIPE.settings, style: 'polka' } })).toBeUndefined();
    expect(read('x')).toBeUndefined();
    const odd = read({
      v: 1, seed: -4, sections: { __proto__x: 'verse', b: 'solo', constructor: 'verse' }, parts: [...Array(50).fill({ role: 'bass', trackId: 'keys', seed: NaN, mark: 'm'.repeat(99999) }), { role: 'tuba', trackId: 'x' }],
      settings: { style: 'house', bpm: 9999, energy: 7, seconds: 1e9, roles: ['lead', 'lead', 'x'], sounds: { lead: 5, bass: 'b'.repeat(500) }, wants: Array(99).fill({ section: 'intro', manner: 'loud' }) },
    })!;
    expect(odd.seed).toBe(0);
    expect(odd.sections).toEqual({ __proto__x: 'verse' });
    expect(odd.parts).toHaveLength(1);
    expect(odd.parts[0].mark.length).toBeLessThan(5000);
    expect(odd.settings).toMatchObject({ bpm: 240, energy: 1, seconds: 900, roles: ['lead'], sounds: {}, mode: 'minor' });
    expect(odd.settings.wants).toHaveLength(8);
    expect(odd.settings.wants[0]).toEqual({ section: 'intro' });
    expect(JSON.stringify(odd).length).toBeLessThan(10000);
  });
  it('gives recorded instruments and drums the nearest sound that version 4 has', () => {
    expect(forVersion4(NEWER.recordedPiano(plain())).tracks[0]).toMatchObject({ patch: null, instrument: 'epiano' });
    const { patch } = forVersion4(NEWER.recordedKit(plain())).tracks[0];
    if (patch?.type !== 'pads') throw new Error('The kit is gone.');
    expect(patch.pads.map((x) => x.note)).toEqual(RECORDED_KITS[0].patch.pads.map((x) => x.note));
    for (const x of patch.pads) { expect(DRUMS[x.sound.replace('drum:', '')], x.sound).toBeDefined(); expect(drumForVersion4(x.sound)).toBe(x.sound); }
    for (const { set } of RECORDED) expect(STAND_INS[set.id], set.id).toBeDefined();
  });
  it('goes back when the new thing is taken out again', () => {
    expect(stamped({ ...NEWER.memo(plain()), schemaVersion: FORMAT, memo: '' }).schemaVersion).toBe(OLD_FORMAT);
  });
  it('mutes the deleted channels in a copy for version 4, which always has them', () => {
    expect(forVersion4(NEWER.band(plain())).playback.mute).toEqual({ chords: true, bass: false, drums: true });
  });
  it('reads a song without the new fields as one with the whole band', () => {
    const p = plain(), { band: _b, order: _o, looks: _l, stacks: _s, memo: _m, ...old } = p;
    expect(parseProject(old)).toEqual(p);
  });
  it('keeps deleted channels away in a link, and the key of a section', () => {
    const p = decodeShare(encodeShare(section({ key: { tonic: 5, mode: 'minor' } })({ ...plain(), band: [] })))!;
    expect(p.band).toEqual([]);
    expect(p.sections[0].key).toEqual({ tonic: 5, mode: 'minor' });
    expect(p.sections[0].timeSig).toBeUndefined();
    expect(decodeShare(encodeShare(plain()))!.band).toEqual(['chords', 'bass', 'drums']);
  });
});

describe('recorded drums in a copy for version 4', () => {
  const copy = (set: string) => forVersion4({ ...plain(), tracks: [{ ...newTrack('piano', 'Kit'), id: 'keys', patch: patchOf(set) }] }).tracks[0];
  it('are a kit that is built in, and not a piano', () => {
    for (const [set, kit] of [['kit-virtuosity', 'Dry studio'], ['kit-brush', 'Soft brushes'], ['percussion', 'Hand percussion']]) expect(copy(set)).toMatchObject({ kind: 'drum', patch: { type: 'pads', name: kit } });
    expect(copy('kit-brush').patch).toEqual(kitPatch(KITS.find((k) => k.id === 'brushes')!));
    expect(copy('harp')).toMatchObject({ kind: 'instrument', patch: null, instrument: 'guitar-nylon' });
  });
});

describe('the library', () => {
  const page = async () => { vi.resetModules(); const lib = await import('./library'); await lib.initLibrary(); return lib; };
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.stubGlobal('BroadcastChannel', undefined);
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); }, key: () => null, length: 0 });
    vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    vi.stubGlobal('navigator', { locks: { query: async () => ({ held: [] }), request: async () => {} } });
  });

  it('keeps the last version that version 4 opens, once, when a song first needs the new format', async () => {
    const lib = await page(), p = plain();
    await lib.upsertSong(p);
    await lib.upsertSong({ ...p, name: 'Later', updatedAt: 20 });
    expect(await lib.listSnapshots('song')).toEqual([]);
    await lib.upsertSong({ ...p, name: 'New', memo: 'x', updatedAt: 30 });
    await lib.upsertSong({ ...p, name: 'Newer', memo: 'xy', updatedAt: 40 });
    const kept = await lib.listSnapshots('song');
    expect(kept.map((s) => [s.label, s.kind, s.project.name, s.project.schemaVersion])).toEqual([[lib.olderLabel(OLD_FORMAT), 'named', 'Later', OLD_FORMAT]]);
    expect((await page()).getSong('song')).toMatchObject({ name: 'Newer', memo: 'xy', schemaVersion: MIDDLE_FORMAT });
  });
  it('keeps one version for each older StageWrite, and says which one opens it', async () => {
    const lib = await page(), p = plain(), kept = async () => (await lib.listSnapshots('song')).map((s) => [s.label, s.project.name, s.project.schemaVersion]).sort();
    expect(lib.olderLabel(OLD_FORMAT)).toBe('The last version that StageWrite 4 can open');
    await lib.upsertSong({ ...p, name: 'Four' });
    await lib.upsertSong({ ...p, name: 'Six', performance: newPerformance(1), updatedAt: 20 });
    expect(await kept()).toEqual([['The last version that StageWrite 4 can open', 'Four', 4]]);
    await lib.upsertSong({ ...p, name: 'Five', memo: 'x', updatedAt: 30 });
    await lib.upsertSong({ ...p, name: 'Six again', memo: 'x', performance: newPerformance(1), updatedAt: 40 });
    expect(await kept()).toEqual([['The last version that StageWrite 4 can open', 'Four', 4], ['The last version that StageWrite 5 can open', 'Five', 5]]);
    for (const [label] of await kept()) expect(lib.isOlderCopy(String(label))).toBe(true);
    expect(lib.isOlderCopy('My version')).toBe(false);
  });
});
