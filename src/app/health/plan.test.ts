import { describe, expect, it } from 'vitest';
import { renderArrangement } from '../../audio/arrange';
import { ALL_EFFECTS, EFFECTS, newInsert } from '../../audio/fx/registry';
import { liveArrangement } from '../../audio/frozen';
import { ENGINE_PARAMS } from '../../audio/instruments/synth/params';
import { freeze } from '../../state/freeze';
import { addInserts } from '../../state/mixer';
import { newProject, newTrack, type Project } from '../../state/project';
import COSTS from './costs.json';
import { planFor, workOf } from './plan';
import { speedText } from './speed';

const lightest = { detail: 'light', buffer: 'playback' } as const;
const song = (): Project => {
  const p = newProject();
  const ids = ['a', 'b', 'c'], notes = Object.fromEntries(ids.map((id) => [id, [{ id: `n${id}`, pitch: 60, start: 0, dur: 240, vel: 90 }]]));
  return ids.reduce((q, id, i) => addInserts(q, id, [['amp', 'reverb'], ['gain'], ['reverb']][i].map((t) => newInsert(t))), { ...p, sections: p.sections.map((s, i) => (i ? s : { ...s, notes })), tracks: ids.map((id) => ({ ...newTrack('piano', id), id })) });
};
const work = (p: Project) => workOf(p, liveArrangement(p));

describe('where the work is', () => {
  it('knows the cost of every built-in effect and kind of voice', () => {
    expect(EFFECTS.map((e) => e.id).filter((id) => !(id in COSTS.effects))).toEqual([]);
    expect(Object.keys(ENGINE_PARAMS).filter((e) => !(e in COSTS.voices))).toEqual([]);
    expect(ALL_EFFECTS.length).toBeGreaterThanOrEqual(EFFECTS.length);
  });
  it('puts the heaviest channel first, and the shares add up', () => {
    const w = work(song());
    expect(w.map((x) => x.id).filter((id) => ['a', 'b', 'c'].includes(id))).toEqual(['a', 'c', 'b']);
    expect(w[0].id).toBe('a');
    expect(w.reduce((n, x) => n + x.share, 0)).toBeCloseTo(1);
  });
  it('counts notes that sound at once, and effects only while they are on', () => {
    const p = newProject(), chords = workOf(p, renderArrangement(p)).find((w) => w.id === 'chords')!;
    expect(chords.cost).toBeGreaterThan(1);
    const off = addInserts(p, 'chords', [{ ...newInsert('amp'), on: false }]);
    expect(workOf(off, renderArrangement(off)).find((w) => w.id === 'chords')!.cost).toBeCloseTo(chords.cost);
  });
  it('takes a frozen channel for no work, and never offers it, a bus, the master or a muted one', () => {
    let p = freeze(addInserts(song(), 'master', [newInsert('multiband')]), 'a', { asset: 'x', seconds: 4 });
    p = { ...p, tracks: p.tracks.map((t) => (t.id === 'c' ? { ...t, mute: true } : t)) };
    const w = work(p);
    expect(w.find((x) => x.id === 'a')).toMatchObject({ cost: 0, frozen: true, freezable: false });
    expect(w.find((x) => x.id === 'master')).toMatchObject({ freezable: false });
    expect(planFor(w, lightest).freeze.map((x) => x.id)).not.toEqual(expect.arrayContaining(['a']));
    expect(planFor(w, lightest).freeze.some((x) => x.id === 'c' || x.id === 'master')).toBe(false);
  });
});

describe('what can be frozen', () => {
  it('leaves out a track whose file is not on this device, and says so, and one that plays nothing', () => {
    const p = song(), without = { ...p, sections: p.sections.map((s) => ({ ...s, notes: { ...s.notes, c: [] } })) };
    const lost = addInserts(without, 'a', [{ ...newInsert('convolver'), asset: 'gone' }]);
    const w = workOf(lost, liveArrangement(lost), new Set(['gone']));
    expect(w.find((x) => x.id === 'a')).toMatchObject({ lacks: true, freezable: false });
    expect(w.find((x) => x.id === 'c')).toMatchObject({ lacks: false, freezable: false });
    expect(planFor(w, lightest).freeze.filter((x) => x.id === 'a' || x.id === 'c')).toEqual([]);
    const off = addInserts(without, 'a', [{ ...newInsert('convolver'), asset: 'gone', on: false }]);
    expect(workOf(off, liveArrangement(off), new Set(['gone'])).find((x) => x.id === 'a')).toMatchObject({ lacks: false, freezable: true });
    expect(workOf(lost, liveArrangement(lost)).find((x) => x.id === 'a')).toMatchObject({ lacks: false, freezable: true });
  });
});
it('says plainly when the device is slower than the song', () => {
  expect(speedText(0.97)).toMatch(/^Slower than the song/);
  expect([1, 1.99, 2, 14.2].map(speedText)).toEqual(['1.0 times as fast as the song plays, which is tight', '1.9 times as fast as the song plays, which is tight', '2.0 times as fast as the song plays', '14 times as fast as the song plays']);
});

describe('what helps', () => {
  it('begins with the settings and freezes only when those are at their lightest', () => {
    const w = work(song());
    expect(planFor(w, { detail: 'full', buffer: 'interactive' })).toEqual({ quality: lightest, freeze: [] });
    expect(planFor(w, { detail: 'light', buffer: 'balanced' }).quality).toEqual(lightest);
    const plan = planFor(w, lightest);
    expect(plan.quality).toBeNull();
    // A track with next to no work is not worth a recording.
    expect(plan.freeze.map((x) => x.id).filter((id) => ['a', 'b', 'c'].includes(id))).toEqual(['a', 'c']);
  });
});
