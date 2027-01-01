import { describe, expect, it } from 'vitest';
import { suits } from '../audio/library/assign';
import { addInfo, LIBRARY } from '../audio/library/catalogue';
import { FACTORY } from '../features/instruments/library';
import { canPlay } from '../music/generate/sound';
import { addPlayers, canTouch, chooseSet } from '../state/playing';
import { newProject, newTrack, withPlayers, type Project } from '../state/project';
import { canUpgrade } from './hidden';

const grand = LIBRARY[0];
const plain = (): Project => ({ ...newProject(), performance: undefined, tracks: [{ ...newTrack('piano', 'Keys'), id: 'k' }] });

describe('the offer to an older song', () => {
  it('comes to songs with music in them that no players have yet', () => {
    const p = plain(), bare = { ...p, sections: p.sections.map((s) => ({ ...s, chords: [], notes: {} })) };
    expect(canUpgrade(p)).toBe(true);
    expect(canUpgrade(withPlayers(p))).toBe(false);
    expect(canUpgrade(bare)).toBe(false);
    expect(canUpgrade({ ...bare, sections: [{ ...bare.sections[0], notes: { k: [{ id: 'n', pitch: 60, start: 0, dur: 240, vel: 90 }] } }] })).toBe(true);
  });
});
describe('the offer to an older song of which one part has recordings', () => {
  it('stays, until nothing is left that would sound otherwise', () => {
    const one = chooseSet(plain(), 'bass', 'bass-upright');
    expect(canUpgrade(one)).toBe(true);
    expect(canUpgrade(addPlayers(one))).toBe(false);
    expect(canUpgrade(['chords', 'drums', 'k'].reduce((p, id) => chooseSet(p, id, undefined), one))).toBe(false);
  });
});

describe('where recorded instruments can be chosen', () => {
  it('lists every one with the other instruments', () => {
    for (const i of LIBRARY) expect(FACTORY.find((e) => e.id === `lib-${i.id}`)?.patch).toMatchObject({ type: 'samples', set: i.id });
  });
  it('gives drum kits to the drums and everything else to the other parts', () => {
    expect([suits('chords', grand), suits('drums', grand), suits('drums', { family: 'drums' }), suits('bass', { family: 'drums' })]).toEqual([true, false, true, false]);
  });
  it('lets the generator take them for parts that play notes, and only a bass for the bass', () => {
    const off = [addInfo({ ...grand, id: 'test-bass', family: 'bass' }), addInfo({ ...grand, id: 'test-kit', family: 'drums' })];
    try { expect([canPlay('chords', grand.id), canPlay('bass', grand.id), canPlay('bass', 'test-bass'), canPlay('lead', 'test-kit'), canPlay('percussion', grand.id)]).toEqual([true, false, true, false, false]); } finally { off.forEach((f) => f()); }
  });
  it('offers the settings of single notes once somebody plays them', () => {
    const p = plain(), t = p.tracks[0];
    expect(canTouch(p, t)).toBe(false);
    expect(canTouch(withPlayers(p), t)).toBe(true);
    expect(canTouch(withPlayers(p), { ...t, kind: 'audio' })).toBe(false);
  });
});
