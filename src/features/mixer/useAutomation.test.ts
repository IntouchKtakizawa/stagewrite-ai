// The recorder against a song that is played by hand: the test moves the playhead and tells the listeners.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { laneValue } from '../../audio/automation';
import { TempoMap } from '../../music/tempo';
import { addLane, addSend, laneOf, newBus, addBus } from '../../state/mixer';
import { newProject, type Project } from '../../state/project';

const fake = vi.hoisted(() => ({
  playing: false, tick: 0, ctx: { currentTime: 0 }, journey: [] as { tempo: unknown }[], round: null as { start: number; end: number } | null,
  heard: new Map<string, number>(), told: [] as ((p: unknown) => void)[],
  subscribe(l: (p: unknown) => void) { fake.told.push(l); return () => {}; },
  grip(c: string, t: string, v: number) { fake.heard.set(`${c} ${t}`, v); }, letGo(c: string, t: string) { fake.heard.delete(`${c} ${t}`); },
  update() {}, onEffectFailure() { return () => {}; }, effectFailure() {},
}));
vi.mock('../../audio/engine', () => ({ engine: fake }));
const { setView } = await import('./view');
const { letGoOf, lineNow, moveControl, setMode, modeOf } = await import('./useAutomation');

let song: Project, steps: number;
const api = { current: () => song, update: (fn: (p: Project) => Project) => { const next = fn(song); if (next !== song) steps++; song = next; return song; } };
/** 120 beats a minute: 960 ticks are a second. */
const go = (ticks: number) => { for (let n = 0; n < ticks; n += 16) { fake.tick += 16; fake.ctx.currentTime += 16 / 960; fake.told.forEach((l) => l({ countIn: false })); } };
const play = (tick = 0) => { fake.tick = tick; fake.playing = true; fake.told.forEach((l) => l({ countIn: false })); };
const stop = () => { fake.playing = false; fake.told.forEach((l) => l(null)); };
const at = (tick: number, channel = 'bass', target = 'volume') => laneValue(laneOf(song, channel, target)!, tick);

beforeEach(() => { stop(); song = newProject(); steps = 0; fake.round = null; fake.heard.clear(); fake.journey = [{ tempo: new TempoMap(120) }]; });

describe('moves while the song plays', () => {
  it('are nothing to do with automation in Read, or while nothing plays', () => {
    expect(moveControl(api, 'bass', 'volume', 0.3)).toBe(false);
    play();
    expect(moveControl(api, 'bass', 'volume', 0.3)).toBe(false);
    setMode(api, ['bass'], 'touch'); stop();
    expect(moveControl(api, 'bass', 'volume', 0.3)).toBe(false);
  });
  it('touch keeps them until the hand is off, and a pass is one step however long the pause', () => {
    const was = song.playback.mix.bass;
    setMode(api, 'all', 'touch'); play(); go(960);
    expect(moveControl(api, 'bass', 'volume', 0.3)).toBe(true);
    expect(fake.heard.get('bass volume')).toBe(0.3); expect(lineNow(song, 'bass', 'volume')).toBe(0.3);
    go(960); letGoOf('bass', 'volume'); go(4800);
    expect(fake.heard.size).toBe(0);
    moveControl(api, 'bass', 'volume', 0.6); go(480); letGoOf('bass', 'volume'); go(960);
    expect(steps).toBe(0);
    stop();
    expect(steps).toBe(1);
    expect([900, 1500, 1900, 3000, 6900, 7900].map((t) => Number(at(t).toFixed(3)))).toEqual([was, 0.3, 0.3, was, 0.6, was]);
    expect(song.playback.mix.bass).toBe(was);
  });
  it('latch goes on until the song stops', () => {
    setMode(api, ['bass'], 'latch'); play(); go(480); moveControl(api, 'bass', 'volume', 0.2); letGoOf('bass', 'volume'); go(4800); stop();
    expect(at(5000)).toBeCloseTo(0.2, 6); expect(laneOf(song, 'bass', 'volume')!.points.length).toBeLessThan(6);
  });
  it('a loop writes each round, and a hand that stays on goes on in the next', () => {
    fake.round = { start: 0, end: 3840 };
    setMode(api, ['bass'], 'latch'); play(); go(1920); moveControl(api, 'bass', 'volume', 0.2); letGoOf('bass', 'volume'); go(1904);
    fake.tick = 0; fake.ctx.currentTime += 16 / 960; fake.told.forEach((l) => l({ countIn: false }));
    expect(steps).toBe(1); expect(at(3839)).toBeCloseTo(0.2, 6); expect(fake.heard.size).toBe(0);
    setMode(api, ['bass'], 'touch'); go(2880); moveControl(api, 'bass', 'volume', 0.9); go(944);
    fake.tick = 0; fake.ctx.currentTime += 16 / 960; fake.told.forEach((l) => l({ countIn: false }));
    expect(steps).toBe(2); expect(fake.heard.get('bass volume')).toBe(0.9);
    go(480); letGoOf('bass', 'volume'); stop();
    expect(steps).toBe(3); expect(at(200)).toBeCloseTo(0.9, 6); expect(at(3500)).toBeCloseTo(0.9, 6); expect(at(1000)).not.toBeCloseTo(0.9, 1);
  });
  it('a jump of the playhead writes nothing over what was skipped', () => {
    setMode(api, ['bass'], 'latch'); play(); go(480); moveControl(api, 'bass', 'volume', 0.2); letGoOf('bass', 'volume'); go(480);
    fake.tick = 9600; fake.told.forEach((l) => l({ countIn: false })); go(480); stop();
    const { points } = laneOf(song, 'bass', 'volume')!;
    expect(points[points.length - 1].tick).toBeLessThan(1100);
  });
  it('a hand in Read is heard over a line and changes nothing', () => {
    song = addLane(song, 'bass', 'volume'); const was = song;
    setMode(api, ['bass'], 'read'); play(); go(480);
    expect(moveControl(api, 'bass', 'volume', 0.1)).toBe(true); expect(fake.heard.get('bass volume')).toBe(0.1);
    go(480); letGoOf('bass', 'volume'); go(480); stop();
    expect(song).toBe(was); expect(fake.heard.size).toBe(0);
  });
  it('write replaces the line from the start, once', () => {
    song = addLane(song, 'bass', 'volume');
    song = { ...song, automation: song.automation.map((l) => ({ ...l, points: [{ id: 'a', tick: 0, value: 0.5, curve: 'linear' as const }, { id: 'b', tick: 960, value: 0.9, curve: 'linear' as const }, { id: 'c', tick: 1920, value: 0.1, curve: 'linear' as const }] })) };
    setMode(api, ['bass'], 'write'); play(); go(2880); stop();
    expect([0, 960, 1920, 2880].map((t) => Number(at(t).toFixed(3)))).toEqual([0.5, 0.5, 0.5, 0.5]);
    expect(modeOf(song.id, 'bass')).toBe('touch');
  });
  it('keeps sends, pan of a track, and only what automation can move', () => {
    const bus = newBus(song); song = addSend(addBus(song, bus), 'bass', bus.id);
    setMode(api, 'all', 'latch'); play(); go(160);
    expect(moveControl(api, 'bass', `send:${bus.id}`, 0.9)).toBe(true); expect(moveControl(api, bus.id, 'pan', 0.1)).toBe(true); expect(moveControl(api, 'click', 'volume', 0.1)).toBe(false);
    go(960); stop();
    expect(steps).toBe(1); expect(at(900, 'bass', `send:${bus.id}`)).toBeCloseTo(0.9, 6); expect(at(900, bus.id, 'pan')).toBeCloseTo(0.1, 6);
  });
  it('keeps every fader that goes along, in one step, with the balance they had', () => {
    setView({ picked: new Set(['bass', 'chords']) });
    const was = song.playback.mix;
    setMode(api, 'all', 'latch'); play(); go(480);
    moveControl(api, 'bass', 'volume', 0); go(160); moveControl(api, 'bass', 'volume', was.bass / 2); letGoOf('bass', 'volume'); go(960); stop();
    setView({ picked: new Set() });
    expect(steps).toBe(1); expect(song.automation.map((l) => l.channel).sort()).toEqual(['bass', 'chords']);
    expect(at(1400)).toBeCloseTo(was.bass / 2, 6); expect(at(1400, 'chords')).toBeCloseTo(was.chords / 2, 6);
  });
  it('a hand that is still on when the song stops changes nothing more', () => {
    vi.useFakeTimers();
    setMode(api, ['bass'], 'touch'); play(); go(960); moveControl(api, 'bass', 'volume', 0.3); go(960); stop();
    const { automation } = song;
    fake.tick = 0;
    expect(moveControl(api, 'bass', 'volume', 0.4)).toBe(true); expect(moveControl(api, 'bass', 'volume', 0.4, true)).toBe(true);
    letGoOf('bass', 'volume'); vi.runAllTimers(); vi.useRealTimers();
    expect(steps).toBe(1); expect(song.automation).toBe(automation);
    // The next touch counts again.
    fake.tick = 5000; moveControl(api, 'bass', 'volume', 0.9); letGoOf('bass', 'volume');
    expect(at(5000)).toBe(0.9);
  });
  it('a hand that was there before the song began is kept', () => {
    song = addLane(song, 'bass', 'volume'); setMode(api, ['bass'], 'touch');
    moveControl(api, 'bass', 'volume', 0.3); play(); go(960); moveControl(api, 'bass', 'volume', 0.2); go(480); letGoOf('bass', 'volume'); go(960); stop();
    expect(steps).toBe(1); expect(at(500)).toBeCloseTo(0.3, 6); expect(at(1300)).toBeCloseTo(0.2, 6);
  });
  it('a key press counts as a short touch', () => {
    vi.useFakeTimers();
    setMode(api, ['bass'], 'touch'); play(); go(480); moveControl(api, 'bass', 'volume', 0.4, true); go(384); vi.advanceTimersByTime(401); go(480); stop();
    vi.useRealTimers();
    expect(at(700)).toBeCloseTo(0.4, 6); expect(at(1300)).toBeCloseTo(newProject().playback.mix.bass, 3);
  });
  it('while nothing plays, a move says how the line is at the playhead', () => {
    song = addLane(song, 'bass', 'volume'); fake.tick = 960; setMode(api, ['bass'], 'touch');
    expect(moveControl(api, 'bass', 'volume', 0.25)).toBe(true); letGoOf('bass', 'volume');
    expect(at(960)).toBe(0.25); expect(laneOf(song, 'bass', 'volume')!.points).toHaveLength(2);
  });
});
