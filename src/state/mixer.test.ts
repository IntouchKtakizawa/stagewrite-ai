import { describe, expect, it } from 'vitest';
import { newInsert } from '../audio/fx/registry';
import { change, startHistory, undo } from './history';
import {
  addBus, addInserts, bounceSong, placeBounce, addLane, addPoint, addSend, cleanLanes, copyStrip, findInsert, groupChannels, isAutomated, loadInsertParams, moveBus, moveInsert, movePoints, newBus, pasteStrip, removeBus,
  removeInsert, removeLane, removePoints, removeSend, replaceInserts, restoreBus, routeRefusal, setChannelPan, setCurve, setInsertAsset, setInsertOn, setInsertParams, setLaneOn, setMasterStyle, setOutput, setSend, stripOf, targetValue, updateBus,
} from './mixer';
import { DAW_LIMITS } from './daw';
import { newProject, newTrack, parseProject, type Project } from './project';

const song = (): Project => ({ ...newProject(), tracks: [{ ...newTrack('piano', 'One'), id: 't1' }, { ...newTrack('piano', 'Two'), id: 't2' }] });
const bus = (p: Project, id: string, name = id.toUpperCase()) => addBus(p, { ...newBus(p, name), id });
const types = (p: Project, id: string) => stripOf(p, id).inserts.map((i) => i.type);
const fx = (type: string, id: string) => ({ ...newInsert(type), id });
/** A song read back from what was saved is the one that was saved. */
const survives = (p: Project) => { const back = parseProject(JSON.parse(JSON.stringify(p)))!; expect({ strips: back.strips, buses: back.buses, automation: back.automation, master: back.master }).toEqual({ strips: p.strips, buses: p.buses, automation: p.automation, master: p.master }); };

describe('effects', () => {
  const three = () => addInserts(song(), 't1', [fx('eq3', 'a'), fx('compressor', 'b'), fx('reverb', 'c')]);
  it('go on every kind of channel, in the place asked for', () => {
    let p = bus(song(), 'b1');
    for (const id of ['chords', 't1', 'b1', 'master']) p = addInserts(p, id, [fx('eq3', `e-${id}`)]);
    expect(types(addInserts(p, 't1', [fx('gain', 'g')], 0), 't1')).toEqual(['gain', 'eq3']);
    expect(addInserts(p, 'gone', [fx('eq3', 'x')])).toBe(p);
    survives(p);
  });
  it('stop at the limit', () => {
    const p = addInserts(song(), 't1', Array.from({ length: 30 }, (_, i) => fx('gain', `g${i}`)));
    expect(stripOf(p, 't1').inserts).toHaveLength(DAW_LIMITS.inserts);
    expect(addInserts(p, 't1', [fx('gain', 'more')])).toBe(p);
  });
  it('are reordered by the gap they are dropped in', () => {
    const p = three(), order = (q: Project) => stripOf(q, 't1').inserts.map((i) => i.id).join('');
    expect([order(moveInsert(p, 'a', 't1', 3)), order(moveInsert(p, 'a', 't1', 2)), order(moveInsert(p, 'c', 't1', 0))]).toEqual(['bca', 'bac', 'cab']);
    expect([moveInsert(p, 'b', 't1', 1), moveInsert(p, 'b', 't1', 2)]).toEqual([p, p]);
  });
  it('take their automation to another channel, and lose it when removed', () => {
    const p = addLane(addLane(three(), 't1', 'fx:b:threshold'), 't1', 'volume');
    const moved = moveInsert(p, 'b', 't2', 0);
    expect([types(moved, 't1'), types(moved, 't2')]).toEqual([['eq3', 'reverb'], ['compressor']]);
    expect(moved.automation.map((l) => [l.channel, l.target])).toEqual([['t2', 'fx:b:threshold'], ['t1', 'volume']]);
    expect(removeInsert(moved, 'b').automation.map((l) => l.target)).toEqual(['volume']);
    survives(moved);
  });
  it('are switched and set within their limits, and do nothing twice', () => {
    const p = three(), off = setInsertOn(p, 'a', false);
    expect(findInsert(off, 'a')!.insert.on).toBe(false);
    expect(setInsertOn(off, 'a', false)).toBe(off);
    const low = setInsertParams(p, 'a', { low: 99, mid: NaN });
    expect(findInsert(low, 'a')!.insert.params).toMatchObject({ low: 18, mid: 0 });
    expect(setInsertParams(low, 'a', { low: 18 })).toBe(low);
    expect(findInsert(loadInsertParams(low, 'a', { high: 3 }), 'a')!.insert.params).toMatchObject({ low: 0, high: 3 });
    expect(findInsert(setInsertAsset(p, 'a', 'file'), 'a')!.insert.asset).toBe('file');
    expect(findInsert(setInsertAsset(setInsertAsset(p, 'a', 'file'), 'a', undefined), 'a')!.insert).not.toHaveProperty('asset');
    expect(findInsert(p, 'zz')).toBeNull();
  });
  it('are replaced as a whole', () => {
    const p = replaceInserts(addLane(three(), 't1', 'fx:b:ratio'), 't1', [fx('limiter', 'l')]);
    expect([types(p, 't1'), p.automation]).toEqual([['limiter'], []]);
  });
});

describe('routing', () => {
  it('refuses a circle and says which', () => {
    let p = bus(bus(song(), 'a', 'Drums'), 'b', 'Glue');
    p = setOutput(p, 'a', 'b');
    expect(setOutput(p, 'b', 'a')).toBe(p);
    expect(routeRefusal(p, 'b', 'a')).toMatch(/"Drums" already goes to "Glue"/);
    expect(addSend(p, 'b', 'a')).toBe(p);
    expect([routeRefusal(p, 'a', 'a'), routeRefusal(p, 'master', 'a'), routeRefusal(p, 't1', 'gone')].every(Boolean)).toBe(true);
    expect([routeRefusal(p, 't1', 'a'), routeRefusal(p, 'b', 'master')]).toEqual([null, null]);
  });
  it('sends are added once, changed and removed with their line', () => {
    let p = addSend(bus(song(), 'a'), 't1', 'a', 0.4, true);
    expect(addSend(p, 't1', 'a')).toBe(p);
    expect(addSend(p, 't1', 'master')).toBe(p);
    p = setSend(p, 't1', 'a', { level: 3, pre: false });
    expect(stripOf(p, 't1').sends).toEqual([{ bus: 'a', level: 1, pre: false }]);
    expect(setSend(p, 't1', 'a', { level: 1 })).toBe(p);
    p = addLane(addLane(p, 't1', 'send:a'), 't2', 'volume');
    expect(removeSend(p, 't1', 'a').automation.map((l) => l.target)).toEqual(['volume']);
  });
});

describe('buses', () => {
  const wired = () => {
    let p = bus(bus(song(), 'a'), 'b');
    p = setOutput(setOutput(p, 't1', 'a'), 'a', 'b');
    p = addSend(addSend(p, 't2', 'a'), 't1', 'b');
    p = addInserts(p, 'a', [fx('eq3', 'e')]);
    return addLane(addLane(addLane(p, 't2', 'send:a'), 'a', 'volume'), 't1', 'volume');
  };
  it('are named, coloured, ordered and limited', () => {
    let p = song();
    for (let i = 0; i < 30; i++) p = addBus(p, newBus(p));
    expect(p.buses).toHaveLength(DAW_LIMITS.buses);
    expect(new Set(p.buses.map((b) => b.name)).size).toBe(DAW_LIMITS.buses);
    const [first] = p.buses;
    expect(updateBus(p, first.id, { name: ' Drums ', colour: 5 }).buses[0]).toMatchObject({ name: 'Drums', colour: 5 });
    expect(updateBus(p, first.id, { name: '  ' })).toBe(p);
    expect(moveBus(p, first.id, 1).buses[1]).toBe(first);
    expect(moveBus(p, first.id, -1)).toBe(p);
    expect(setChannelPan(p, first.id, -2).buses[0].pan).toBe(-1);
  });
  it('removing one sends its channels to the master and leaves no trace, and undo brings all of it back', () => {
    const p = wired(), h = change(startHistory(p), removeBus(p, 'a'), {}, 0), q = h.present;
    expect([stripOf(q, 't1').output, stripOf(q, 't1').sends.length, stripOf(q, 't2').sends, q.strips.a, q.buses.length]).toEqual(['master', 1, [], undefined, 1]);
    expect(q.automation.map((l) => [l.channel, l.target])).toEqual([['t1', 'volume']]);
    expect(JSON.stringify(q)).not.toContain('"a"');
    survives(q);
    expect(undo(h).present).toBe(p);
    survives(p);
  });
  it('one that was removed comes back into a song that went on', () => {
    const p = wired(), q = restoreBus(updateBus(removeBus(p, 'a'), 'b', { name: 'Later' }), p, 'a');
    expect(q.buses.map((b) => b.name)).toEqual(['A', 'Later']);
    expect(q.strips).toEqual(p.strips);
    expect(new Set(q.automation)).toEqual(new Set(p.automation));
    expect(restoreBus(p, p, 'a')).toBe(p);
    // What was routed elsewhere in the meantime stays there.
    expect(stripOf(restoreBus(setOutput(removeBus(p, 'a'), 't1', 'b'), p, 'a'), 't1').output).toBe('b');
  });
  it('group channels, and take their place in the path', () => {
    let p = setOutput(setOutput(bus(song(), 'all'), 't1', 'all'), 't2', 'all');
    p = groupChannels(p, ['t1', 't2', 'master', 't1'], { ...newBus(p, 'Group'), id: 'g' });
    expect([stripOf(p, 't1').output, stripOf(p, 't2').output, stripOf(p, 'g').output]).toEqual(['g', 'g', 'all']);
    expect(groupChannels(p, ['master'], newBus(p))).toBe(p);
    survives(p);
    const mixed = groupChannels(setOutput(p, 't1', 'master'), ['t1', 't2'], { ...newBus(p), id: 'h' });
    expect(stripOf(mixed, 'h').output).toBe('master');
  });
});

describe('copying a channel', () => {
  it('gives effects ids of their own and moves their lines along', () => {
    let p = addSend(addInserts(bus(song(), 'a'), 't1', [fx('eq3', 'e')]), 't1', 'a', 0.3, true);
    p = addLane(setChannelPan(p, 't1', 0.5), 't1', 'fx:e:low');
    const q = pasteStrip(p, 't2', copyStrip(p, 't1')), [mine] = stripOf(q, 't2').inserts;
    expect(mine).toMatchObject({ type: 'eq3' });
    expect(mine.id).not.toBe('e');
    expect(stripOf(q, 't2').sends).toEqual([{ bus: 'a', level: 0.3, pre: true }]);
    expect(q.tracks[1].pan).toBe(0.5);
    expect(q.automation.map((l) => [l.channel, l.target])).toEqual([['t1', 'fx:e:low'], ['t2', `fx:${mine.id}:low`]]);
    expect(new Set(q.automation.flatMap((l) => [l.id, ...l.points.map((x) => x.id)])).size).toBe(4);
    survives(q);
  });
  it('leaves out what would feed back or is gone', () => {
    let p = bus(bus(song(), 'a'), 'b');
    p = addSend(setOutput(p, 't1', 'b'), 't1', 'a');
    p = setOutput(p, 'b', 'a');
    const q = pasteStrip(p, 'a', copyStrip(p, 't1'));
    expect(stripOf(q, 'a')).toMatchObject({ output: 'master', sends: [] });
    expect(stripOf(pasteStrip(removeBus(p, 'b'), 't2', copyStrip(p, 't1')), 't2')).toMatchObject({ output: 'master', sends: [{ bus: 'a' }] });
    expect(stripOf(pasteStrip(p, 'master', copyStrip(p, 't1')), 'master')).toMatchObject({ output: 'master', sends: [] });
  });
});

describe('automation', () => {
  const at = (p: Project) => p.automation[0].points.map((q) => [q.tick, q.value, q.curve]);
  it('starts where the control stands', () => {
    const p = addInserts(song(), 't1', [fx('compressor', 'c')]), lane = addLane(p, 't1', 'fx:c:threshold');
    expect(at(lane)).toEqual([[0, 0.7, 'linear']]);
    expect(addLane(lane, 't1', 'fx:c:threshold')).toBe(lane);
    expect([addLane(p, 't1', 'fx:zz:x'), addLane(p, 'master', 'pan'), addLane(p, 't1', 'send:a')]).toEqual([p, p, p]);
    expect([targetValue(p, 't1', 'pan'), targetValue(p, 't1', 'volume')]).toEqual([0.5, 0.8]);
    expect([isAutomated(lane, 't1', 'fx:c:threshold'), isAutomated(setLaneOn(lane, lane.automation[0].id, false), 't1', 'fx:c:threshold')]).toEqual([true, false]);
  });
  it('points are added, moved, bent and removed, always in order', () => {
    let p = addLane(song(), 't1', 'volume');
    const { id } = p.automation[0];
    p = addPoint(addPoint(p, id, 960, 0.2, 'hold', 'x'), id, 480, 2, 'linear', 'y');
    expect(at(p)).toEqual([[0, 0.8, 'linear'], [480, 1, 'linear'], [960, 0.2, 'hold']]);
    expect(at(addPoint(p, id, 480, 0.5))[1]).toEqual([480, 0.5, 'linear']);
    expect(at(movePoints(p, id, new Set(['y']), 960, -0.5))).toEqual([[0, 0.8, 'linear'], [960, 0.2, 'hold'], [1440, 0.5, 'linear']]);
    expect(at(movePoints(p, id, new Set(['x', 'y']), -2000, 0))).toEqual([[0, 1, 'linear'], [480, 0.2, 'hold']]);
    expect(at(setCurve(p, id, new Set(['y']), 'smooth'))[1][2]).toBe('smooth');
    expect(at(removePoints(p, id, new Set(['x', 'y'])))).toHaveLength(1);
    expect(removeLane(p, id).automation).toEqual([]);
    survives(p);
  });
  it('lines of what is gone are cleaned up, others are not touched', () => {
    const p = addLane(addInserts(song(), 't1', [fx('eq3', 'e')]), 't1', 'fx:e:low');
    expect(cleanLanes(p)).toBe(p);
    expect(cleanLanes({ ...p, strips: {} }).automation).toEqual([]);
    const inst = { ...p, automation: [{ ...p.automation[0], target: 'inst:cutoff' }] };
    expect(cleanLanes(inst)).toBe(inst);
  });
});

describe('bouncing', () => {
  const b = { asset: 'file', seconds: 8, gain: 1.5 };
  it('renders the effects and leaves level, sends and output to the new track', () => {
    let p = addSend(setOutput(addInserts(bus(bus(song(), 'a'), 'b'), 't1', [fx('eq3', 'e')]), 't1', 'a'), 't1', 'b', 0.3, true);
    p = addLane(addLane(setChannelPan(p, 't1', 0.5), 't1', 'fx:e:low'), 't1', 'volume');
    const r = bounceSong(p, 't1'), q = placeBounce(p, 't1', b, 'new');
    expect([types(r, 't1'), stripOf(r, 't1').sends, stripOf(r, 't1').output, r.master, r.automation.map((l) => l.target)]).toEqual([['eq3'], [], 'master', { style: 'clean', volume: 1 }, ['fx:e:low']]);
    expect(r.tracks[0].pan).toBe(0);
    expect(q.tracks.map((t) => [t.id, t.kind, t.mute, t.pan])).toEqual([['t1', 'instrument', true, 0.5], ['new', 'audio', false, 0.5], ['t2', 'instrument', false, 0]]);
    expect(stripOf(q, 'new')).toEqual({ inserts: [], sends: [{ bus: 'b', level: 0.3, pre: true }], output: 'a' });
    expect(q.automation.filter((l) => l.channel === 'new').map((l) => l.target)).toEqual(['volume']);
    expect(q.clips).toMatchObject([{ trackId: 'new', asset: 'file', start: 0, length: 8, gain: 1.5 }]);
    survives(q);
  });
  it('prints the pan of a mono channel, which a recording could not follow', () => {
    const p = addLane(setChannelPan(song(), 't1', -0.7), 't1', 'pan');
    expect([bounceSong(p, 't1').tracks[0].pan, bounceSong(p, 't1').automation.length]).toEqual([-0.7, 1]);
    const q = placeBounce(p, 't1', b, 'new');
    expect([q.tracks[1].pan, q.automation.length]).toEqual([0, 1]);
  });
  it('works for the band and stops at the limit of tracks', () => {
    const p = song(), q = placeBounce(p, 'drums', b, 'new');
    expect([q.playback.mute.drums, q.tracks[0].id, q.tracks[0].volume]).toEqual([true, 'new', p.playback.mix.drums]);
    const full = { ...p, tracks: Array.from({ length: 64 }, (_, i) => ({ ...p.tracks[0], id: `x${i}` })) };
    expect([placeBounce(full, 'x1', b), placeBounce(p, 'gone', b)]).toEqual([full, p]);
  });
});

it('the master keeps a level that was set by hand when its style changes', () => {
  const p = song();
  expect(setMasterStyle(p, 'clean').master).toEqual({ style: 'clean', volume: 1 });
  expect(setMasterStyle({ ...p, master: { style: 'classic', volume: 0.5 } }, 'clean').master).toEqual({ style: 'clean', volume: 0.5 });
  expect(setMasterStyle(p, 'classic')).toBe(p);
});
