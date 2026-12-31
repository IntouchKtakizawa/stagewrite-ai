import { describe, expect, it } from 'vitest';
import { TempoMap } from '../music/tempo';
import { chooseTake, crossfade, placeAssets, reverseClip, splitClips, stretchClips, trimEnd, trimStart, updateClips } from './clips';
import { newClip, type AudioClip } from './daw';
import { newProject } from './project';
import { addRecording, clipsFrom, withoutUnder, type Leg } from './recording';
import { clearRegions, duplicateRegions, moveRegions } from './regions';
import type { Project } from './schema';

// At 120 bpm a second is 960 ticks.
const clip = (o: Partial<AudioClip> = {}) => newClip({ id: 'a', trackId: 't', name: 'A', asset: 'x', start: 960, length: 4, ...o } as AudioClip);
const song = (...clips: AudioClip[]): Project => ({ ...newProject(), bpm: 120, tempo: [], clips });
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 4);

describe('editing clips', () => {
  it('splits without moving or losing sound, and moves fades to the outer edges', () => {
    const r = splitClips(song(clip({ offset: 1, fadeIn: 0.5, fadeOut: 0.5 })), ['a'], 960 * 3), [l, rt] = r.project.clips;
    near(l.length, 2); near(rt.length, 2); near(rt.offset, 3); expect(rt.start).toBe(960 * 3);
    expect([l.fadeIn, l.fadeOut, rt.fadeIn, rt.fadeOut]).toEqual([0.5, 0, 0, 0.5]);
    expect(r.ids).toEqual([rt.id]);
  });
  it('leaves clips alone that do not sound at the split', () => { const p = song(clip()); expect(splitClips(p, ['a'], 0).project).toBe(p); });
  it('splits a loop in the middle of a round', () => {
    const { project } = splitClips(song(clip({ loopLength: 1 })), ['a'], 960 * 2.5), c = project.clips;
    near(c.reduce((n, x) => n + x.length, 0), 4);
    near(c[1].offset, 0.5); near(c[1].length, 0.5); expect(c[1].loopLength).toBe(0);
    near(c[2].offset, 0); near(c[2].length, 2); expect(c[2].loopLength).toBe(1); expect(c[2].start).toBe(960 * 3);
  });
  it('trims the front in place and brings it back, but not past the start of the file', () => {
    const cut = trimStart(song(clip()), 'a', 1920);
    expect(cut.clips[0]).toMatchObject({ start: 1920, offset: 1, length: 3 });
    expect(trimStart(cut, 'a', 0).clips[0]).toMatchObject({ start: 960, offset: 0, length: 4 });
  });
  it('trims the back up to the end of the sound, and a loop beyond it', () => {
    near(trimEnd(song(clip()), 'a', 960 * 20, 6).clips[0].length, 6);
    near(trimEnd(song(clip({ loopLength: 2 })), 'a', 960 * 21, 6).clips[0].length, 20);
  });
  it('moves together and stops at the start of the song', () => {
    const p = moveRegions(song(clip(), clip({ id: 'b', start: 2000 })), new Set(['a', 'b']), -5000);
    expect(p.clips.map((c) => c.start)).toEqual([0, 1040]);
  });
  it('stretches what is heard, and reverses it in place', () => {
    expect(stretchClips(song(clip({ offset: 1, fadeIn: 0.2 })), ['a'], 2).clips[0]).toMatchObject({ offset: 2, length: 8, fadeIn: 0.4 });
    const once = reverseClip(song(clip({ offset: 1 })), 'a', 10);
    near(once.clips[0].offset, 5);
    near(reverseClip(once, 'a', 10).clips[0].offset, 1);
  });
  it('fades overlapping clips across each other', () => {
    const p = crossfade(song(clip(), clip({ id: 'b', start: 960 * 4 })), ['a', 'b']);
    near(p.clips[0].fadeOut, 1); near(p.clips[1].fadeIn, 1);
  });
  it('duplicates after the originals, shortens fades to fit, and removes', () => {
    const r = duplicateRegions(song(clip()), new Set(['a']));
    expect(r.project.clips[1].start).toBe(960 * 5);
    expect(updateClips(song(clip({ fadeOut: 3 })), ['a'], { length: 2 }).clips[0].fadeOut).toBe(2);
    expect(clearRegions(r.project, new Set(r.ids)).clips).toHaveLength(1);
  });
  it('gives every imported file a track, or lines them up on one', () => {
    const files = ['kick.wav', 'snare.wav'].map((name, i) => ({ id: `f${i}`, name, type: '', size: 1, seconds: 2, sampleRate: 48000, channels: 2, source: 'import' as const, created: 0 }));
    const apart = placeAssets(song(), files, 0, null), t = apart.project.tracks.at(-1)!;
    expect(new Set(apart.trackIds).size).toBe(2);
    expect(t).toMatchObject({ kind: 'audio', name: 'snare' });
    expect(placeAssets(apart.project, files, 0, t.id).project.clips.slice(-2).map((c) => c.start)).toEqual([0, 1920]);
  });
});

describe('placing recordings', () => {
  const tempo = new TempoMap(120), leg = (time: number, tick: number): Leg => ({ time, tick, tempo });
  const base = { trackId: 't', name: 'Vocal', asset: 'x', from: 9, seconds: 20, latency: 0.1, punch: null };
  it('takes the delay out, so what was sung on the beat lands on it', () => {
    // The song starts at 10 s; a note due then is captured at 10.1 s, 1.1 s into the file.
    const [c] = clipsFrom({ ...base, legs: [leg(10, 1920)], until: 14 });
    expect(c.start).toBe(1920); near(c.offset, 1.1); near(c.length, 4);
  });
  it('makes a take of every round and hears the last whole one', () => {
    const c = clipsFrom({ ...base, legs: [leg(10, 0), leg(12, 0), leg(14, 0)], until: 14.5 });
    expect(c).toHaveLength(3);
    expect(new Set(c.map((x) => x.takes)).size).toBe(1);
    expect(c.map((x) => x.mute)).toEqual([true, false, true]);
    expect(c.map((x) => +x.offset.toFixed(3))).toEqual([1.1, 3.1, 5.1]);
  });
  it('keeps going through a change of tempo, and apart after a jump', () => {
    expect(clipsFrom({ ...base, legs: [leg(10, 0), { time: 12, tick: 1920, tempo: new TempoMap(60) }], until: 14 })).toHaveLength(1);
    const jumped = clipsFrom({ ...base, legs: [leg(10, 0), leg(12, 9600)], until: 14 });
    expect(jumped.map((c) => [c.start, c.mute, c.takes])).toEqual([[0, false, null], [9600, false, null]]);
  });
  it('keeps only what is inside the punch region', () => {
    const [c] = clipsFrom({ ...base, legs: [leg(10, 0)], until: 18, punch: { start: 1920, end: 3840 } });
    expect(c.start).toBe(1920); near(c.length, 2); near(c.offset, 3.1);
    expect(clipsFrom({ ...base, legs: [leg(10, 0)], until: 11, punch: { start: 1920, end: 3840 } })).toEqual([]);
  });
  it('puts a new recording over an old one as a take, and gives it back', () => {
    const old = song(clip({ start: 0, length: 8 })), fresh = [clip({ id: 'n', start: 1920, length: 2, asset: 'y' })];
    const p = addRecording(old, fresh), heard = p.clips.filter((c) => !c.mute).sort((a, b) => a.start - b.start);
    expect(heard.map((c) => [c.start, c.asset])).toEqual([[0, 'x'], [1920, 'y'], [3840, 'x']]);
    const under = p.clips.find((c) => c.id === 'a')!;
    expect(under.takes).toBe(p.clips.find((c) => c.id === 'n')!.takes);
    expect(chooseTake(p, under.id).clips.find((c) => c.id === 'n')!.mute).toBe(true);
    // The old take stays whole, so its joints with the new one can be moved.
    expect(under).toMatchObject({ start: 0, length: 8, mute: true });
  });
  it('plays the lead-in but not what is being replaced', () => {
    const c = withoutUnder(song(clip({ start: 0, length: 8 })), 't', 1920, 3840);
    expect(c.map((x) => [x.start, +x.length.toFixed(3)])).toEqual([[0, 2], [3840, 4]]);
    expect(withoutUnder(song(clip({ start: 0, length: 8 })), 't', 1920, Infinity)).toHaveLength(1);
  });
});
