import { describe, expect, it } from 'vitest';
import { STEP_TICKS } from '../../music/timing';
import { LIMITS, newProject, newTrack, addTrack, type Project } from '../../state/project';
import { newPattern } from '../../state/patterns';
import { PAD_KEYS, placeHit } from '../band/useDrumInput';
import { FACTORY, ownEntry, parseOwn, search } from './library';
import { chosenTrack, fits, loadEntry } from './load';
import { paramsOf, withParam } from './params';

const entry = (id: string) => FACTORY.find((e) => e.id === id)!;
const names = (q: string) => search(FACTORY, q).map((e) => e.name);

describe('the list of instruments', () => {
  it('has every id once', () => { expect(new Set(FACTORY.map((e) => e.id)).size).toBe(FACTORY.length); });
  it('is searched by every word, with names that begin with them first', () => {
    expect(names('NYLON modelled')).toContain('Modelled nylon guitar');
    expect(names('nylon zzz')).toEqual([]);
    expect(names('choir')[0].startsWith('Choir')).toBe(true);
    expect(search(FACTORY, '  ')).toBe(FACTORY);
  });
  it('is also searched by common names that are not shown', () => {
    expect(names('supersaw').sort()).toEqual(['Dark seven-saw lead', 'Seven-saw lead', 'Seven-saw pad']);
    expect(names('303')).toEqual(['Squelching saw bass', 'Squelching square bass']);
    expect(names('reese')).toEqual(['Slow beating bass', 'Phasing dark bass']);
    expect(names('contrabass')).toContain('Synth solo double bass');
    expect(names('upright bass')).toEqual(expect.arrayContaining(['Modelled upright bass', 'Synth solo double bass']));
    expect(names('fm bass')).toContain('Solid digital bass');
  });
  it('puts recorded instruments first, and finds them by what people call them', () => {
    const first = (q: string, n = 1) => search(FACTORY, q).slice(0, n).map((e) => e.id);
    expect(first('nylon')).toEqual(['lib-guitar-nylon']);
    expect(first('drums', 2).sort()).toEqual(['lib-kit-brush', 'lib-kit-virtuosity']);
    expect(first('kit', 2).sort()).toEqual(['lib-kit-brush', 'lib-kit-virtuosity']);
    expect(first('acoustic guitar', 3).sort()).toEqual(['lib-guitar-flattop', 'lib-guitar-nylon', 'lib-guitar-steel']);
    for (const [q, family] of [['strings', 'strings'], ['brass', 'brass']]) for (const e of search(FACTORY, q).slice(0, 4)) expect(e.info?.family, `${q}: ${e.name}`).toBe(family);
  });
  it('does not take one kind of a family for another', () => {
    const at = (q: string, id: string) => search(FACTORY, q).findIndex((e) => e.id === id);
    expect(search(FACTORY, 'electric piano').slice(0, 2).map((e) => e.id).sort()).toEqual(['lib-wurly-ep200', 'recorded-epiano']);
    for (const q of ['piano', 'electric piano']) expect(at(q, 'lib-harpsichord')).toBeGreaterThan(at(q, 'recorded-epiano'));
  });
  it('leads from "rhodes" to the recordings of one, and not to another electric piano', () => {
    expect(search(FACTORY, 'rhodes').map((e) => e.id)).toEqual(['recorded-epiano', 'ep-tine']);
  });
  it('reads presets of the user, and leaves out what is damaged', () => {
    const o = { id: 'a', name: 'Mine', created: 1, home: 48, patch: entry('piano-tape').patch };
    expect(parseOwn(JSON.parse(JSON.stringify(o)))).toEqual(o);
    expect(ownEntry(parseOwn(o)!)).toMatchObject({ id: 'own-a', own: true, drums: false });
    for (const bad of [null, 5, {}, { ...o, patch: { type: 'nope' } }, { ...o, name: ' ' }]) expect(parseOwn(bad)).toBe(null);
  });
});

describe('loading an instrument', () => {
  const song = (): Project => { const p = newProject(); return { ...p, tracks: [{ ...newTrack('piano', 'Grand piano'), id: 'a' }, { ...newTrack('piano', 'Voice'), id: 'v', kind: 'audio' }] }; };
  const kit = FACTORY.find((e) => e.drums)!;
  it('changes the chosen track, and its name if that was the name of its sound', () => {
    const a = loadEntry(song(), entry('piano-tape'), 'a')!;
    expect(a.added).toBe(false);
    expect(a.track).toMatchObject({ id: 'a', name: entry('piano-tape').name, patch: { type: 'synth', preset: 'piano-tape' } });
    const b = loadEntry(a.project, entry('band-organ'), 'a')!;
    expect(b.track).toMatchObject({ instrument: 'organ', patch: null });
  });
  it('makes a track of the right kind when the chosen one does not fit', () => {
    const p = song();
    expect(fits(p.tracks[0], kit)).toBe(false);
    expect(loadEntry(p, kit, 'a')!.track).toMatchObject({ kind: 'drum', patch: { type: 'pads' } });
    expect(loadEntry(p, entry('piano-tape'), 'v')!).toMatchObject({ added: true, track: { kind: 'instrument' } });
    expect(loadEntry(p, entry('piano-tape'), null)!.project.tracks).toHaveLength(3);
  });
  it('says when there is no room for another track', () => {
    let p = song();
    while (p.tracks.length < LIMITS.tracks) p = addTrack(p, newTrack('piano'));
    expect(loadEntry(p, kit, 'a')).toBe(null);
  });
  it('does not take a channel of the band for the first track', () => {
    const p = song();
    expect(chosenTrack(p, 'drums')).toBe(null);
    expect(chosenTrack(p, null)?.id).toBe('a');
    expect(chosenTrack(p, 'v')?.id).toBe('v');
  });
});

describe('the controls of a patch', () => {
  it('keep only what was changed', () => {
    const patch = entry('piano-tape').patch!, d = paramsOf(patch).find((x) => x.id === 'cutoff')!;
    const changed = withParam(patch, d, 500);
    expect(changed).toMatchObject({ params: { cutoff: 500 } });
    expect(withParam(changed, d, d.def)).toEqual(patch);
  });
});

describe('a hit on a pad', () => {
  const pattern = { ...newPattern('x', 16), swing: 0 }, block = { id: 'b', trackId: 't', patternId: 'x', start: 1920, length: 1920 * 3 };
  it('goes to the nearest step of the round it fell in, and says how long that is ahead', () => {
    expect(placeHit(1920 * 2 + STEP_TICKS * 3 + 20, block, pattern)).toEqual({ step: 3, ahead: -20 });
    expect(placeHit(1920 + STEP_TICKS * 5 - 30, block, pattern)).toEqual({ step: 5, ahead: 30 });
    expect(placeHit(1920 * 2 - 25, block, pattern)).toEqual({ step: 0, ahead: 25 });
    // A loop that has just begun again: the key went down shortly before the block.
    expect(placeHit(1920 - 15, block, pattern)).toEqual({ step: 0, ahead: 15 });
    expect(placeHit(-15, { ...block, start: 0 }, pattern)).toEqual({ step: 0, ahead: 15 });
  });
  it('has a key for each of the first 26 pads', () => { expect(new Set(PAD_KEYS).size).toBe(26); });
});
