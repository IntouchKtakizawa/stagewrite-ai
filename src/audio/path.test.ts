import { describe, expect, it } from 'vitest';
import { BLEND, SWITCH, type AutomationLane } from '../state/daw';
import { addInserts, addLane, addPoint, bounceSong, copyStrip, findInsert, laneOf, pasteStrip, placeBounce, setInsertMix, setInsertOn, targetValue } from '../state/mixer';
import { newProject, newTrack, parseProject, type Project } from '../state/project';
import { moveTo } from '../features/perform/learn';
import { blends, heightOf, targetsOf, valueText } from '../features/arrange/automation';
import { laneSwitches, laneValue } from './automation';
import { ALL_EFFECTS, newInsert } from './fx/registry';
import { fromUnit } from './fx/types';
import { liveOf, movable, paramsOf } from './instruments';
import { PRESETS, presetPatch } from './instruments/presets';
import { deskOf, lit, mixLevels } from './mix';

const line = (...points: [number, number, AutomationLane['points'][number]['curve']][]) => ({ points: points.map(([tick, value, curve], i) => ({ id: `${i}`, tick, value, curve })) });
const song = (type = 'limiter'): Project => addInserts({ ...newProject(), tracks: [{ ...newTrack('piano', 'One'), id: 't', patch: presetPatch(PRESETS.find((p) => p.engine === 'analog')!) }] }, 't', [{ ...newInsert(type), id: 'i' }]);
const reread = (p: Project) => parseProject(JSON.parse(JSON.stringify(p)))!;

describe('the blend of an effect', () => {
  it('is kept within its bounds, and all of it is no blend at all', () => {
    const p = song(), read = (mix: unknown) => findInsert(reread({ ...p, strips: { t: { ...p.strips.t, inserts: [{ ...p.strips.t.inserts[0], mix: mix as number }] } } }), 'i')!.insert;
    expect(read(0.4).mix).toBe(0.4); expect(read(0).mix).toBe(0); expect(read(-3).mix).toBe(0);
    for (const none of [1, 7, null, 'x', NaN, undefined]) expect('mix' in read(none), String(none)).toBe(false);
    expect(setInsertMix(p, 'i', 1)).toBe(p);
    const half = setInsertMix(p, 'i', 0.5);
    expect(targetValue(half, 't', `fx:i:${BLEND}`)).toBe(0.5);
    expect(findInsert(setInsertMix(half, 'i', 1), 'i')!.insert).toEqual(findInsert(p, 'i')!.insert);
    expect(findInsert(setInsertMix(half, 'i', NaN), 'i')!.insert.mix).toBeUndefined();
  });
  it('goes along when a channel is copied', () => {
    const p = addLane(setInsertMix({ ...song(), tracks: [...song().tracks, { ...newTrack('piano', 'Two'), id: 'u' }] }, 'i', 0.3), 't', `fx:i:${BLEND}`), q = pasteStrip(p, 'u', copyStrip(p, 't'));
    expect(q.strips.u.inserts[0].mix).toBe(0.3);
  });
  it('cannot be mistaken for a control of any effect, and is offered where there is no such control', () => {
    for (const e of ALL_EFFECTS) for (const d of e.params) expect([BLEND, SWITCH]).not.toContain(d.id);
    for (const e of ALL_EFFECTS) {
      const ids = targetsOf(song(e.id), 't').map((t) => t.id);
      expect(ids.includes(`fx:i:${BLEND}`), e.id).toBe(blends(e.id)); expect(ids).toContain(`fx:i:${SWITCH}`);
      expect(blends(e.id)).toBe(!e.params.some((d) => d.id === 'mix'));
    }
  });
});

describe('lines that switch', () => {
  it('change sides at a step and where a slope passes the middle', () => {
    const l = line([0, 1, 'hold'], [960, 0, 'hold'], [1920, 1, 'linear'], [2880, 0, 'linear']);
    expect(laneSwitches(l, 0, 4000)).toEqual([{ tick: 960, on: false }, { tick: 1920, on: true }, { tick: expect.closeTo(2400, 0), on: false }]);
    // However the time is cut up, each change comes once.
    const parts: number[] = []; for (let t = 0; t < 4000; t += 130) parts.push(...laneSwitches(l, t, t + 130).map((s) => Math.round(s.tick)));
    expect(parts).toHaveLength(3); [960, 1920, 2400].forEach((t, i) => expect(Math.abs(parts[i] - t)).toBeLessThan(8));
  });
  it('are drawn in steps, and say what they do', () => {
    const p = addLane(song(), 't', 'mute'), l = laneOf(p, 't', 'mute')!;
    expect(l.points[0]).toMatchObject({ value: 0, curve: 'hold' });
    expect(valueText(p, 't', 'mute', 1)).toBe('Muted'); expect(valueText(p, 't', `fx:i:${SWITCH}`, 0)).toBe('Bypassed'); expect(valueText(p, 't', `fx:i:${BLEND}`, 0.25)).toBe('25%');
  });
  it('have their channel and effect ready, whatever the song itself says', () => {
    const off = setInsertOn(song(), 'i', false), p = addLane({ ...off, tracks: off.tracks.map((t) => ({ ...t, mute: true })) }, 't', `fx:i:${SWITCH}`), m = addLane(p, 't', 'mute');
    expect(deskOf(off).strips).toBe(off.strips); expect(deskOf(p).strips.t.inserts[0].on).toBe(true); expect(lit(off.strips, [])).toBe(off.strips);
    expect(mixLevels(p).t.silent).toBe(true); expect(mixLevels(m).t.silent).toBeFalsy();
    const out = { ...m, automation: m.automation.map((l) => ({ ...l, on: false })) };
    expect(mixLevels(out).t.silent).toBe(true); expect(deskOf(out).strips).toBe(out.strips);
  });
});

describe('lines of an instrument', () => {
  const ids = (engine: string) => movable(presetPatch(PRESETS.find((p) => p.engine === engine)!)).map((d) => d.id);
  it('are offered for what can be moved, and for nothing else', () => {
    for (const p of PRESETS) {
      const patch = presetPatch(p), all = paramsOf(patch);
      for (const d of movable(patch)) { expect(d.options, `${p.id} ${d.id}`).toBeUndefined(); expect(all).toContain(d); }
      expect(movable(patch).map((d) => d.id)).toEqual(expect.arrayContaining(['cutoff', 'reso', 'gain', 'attack', 'release']));
    }
    expect(ids('analog')).not.toContain('voices'); expect(ids('string')).not.toContain('ring'); expect(ids('modal')).not.toContain('strike'); expect(ids('fm')).toContain('bright');
    expect(movable(undefined)).toEqual([]);
    const sampler = (loop: number) => movable({ type: 'sampler', name: 's', sound: 'asset:x', params: { loop } }).map((d) => d.id);
    expect(sampler(0)).toEqual(expect.arrayContaining(['lowpass', 'highpass', 'gain', 'start'])); expect(sampler(1)).not.toContain('start'); expect(sampler(1)).not.toContain('loopStart');
  });
  it('start where the knob stands, and MIDI learn moves the knob', () => {
    const p = song(), d = movable(p.tracks[0].patch).find((x) => x.id === 'cutoff')!, led = addLane(p, 't', 'inst:cutoff'), at = { channel: 't', target: 'inst:cutoff' };
    const now = (p.tracks[0].patch as { params: Record<string, number> }).params.cutoff ?? d.def;
    expect(fromUnit(d, led.automation[0].points[0].value)).toBeCloseTo(now, 0);
    for (const h of [0, 0.35, 1]) expect(heightOf(at.target, targetValue(moveTo(p, at, h), 't', at.target))).toBeCloseTo(h, 1);
    expect(targetValue(moveTo(p, { channel: 't', target: 'mute' }, 1), 't', 'mute')).toBe(1);
    expect(targetValue(moveTo(p, { channel: 't', target: `fx:i:${BLEND}` }, 0.4), 't', `fx:i:${BLEND}`)).toBeCloseTo(0.4);
    expect(targetValue(moveTo(p, { channel: 't', target: `fx:i:${SWITCH}` }, 0), 't', `fx:i:${SWITCH}`)).toBe(0);
  });
  it('move a cutoff evenly in octaves', () => {
    const { patch } = song().tracks[0], live = liveOf(patch!, 'cutoff')!;
    expect(live.value(1000)).toBe(0); expect(live.value(2000)).toBeCloseTo(1200); expect(live.even).toBe(true);
    expect(liveOf(patch!, 'attack')).toBeNull();
  });
  it('are part of a bounce, and the mute moves to the track that takes the place', () => {
    const p = addPoint(addLane(addLane(song(), 't', 'inst:cutoff'), 't', 'mute'), 'none', 0, 0), b = bounceSong(p, 't');
    expect(b.automation.map((l) => l.target)).toEqual(['inst:cutoff']);
    const made = placeBounce(p, 't', { asset: 'f', seconds: 4, gain: 1 })!, q = 'project' in made ? (made as unknown as { project: Project }).project : (made as unknown as Project);
    const mutes = q.automation.filter((l) => l.target === 'mute');
    expect(mutes).toHaveLength(2); expect(mutes.filter((l) => l.on).map((l) => l.channel)).not.toContain('t');
    expect(laneValue(mutes[1], 0)).toBe(0);
  });
});
