import { describe, expect, it } from 'vitest';
import { assetsOf, newClip, parseDaw, parsePatch, wouldFeedBack, type ChannelStrip, type PadsPatch } from './daw';
import { decodeShare, encodeShare, parseProject, type Project } from './schema';
import { addTrack, duplicateTrack, newProject, newTrack, removeTrack, restoreTrack, setChannelVolume } from './project';

/** A song with one of everything the studio adds. */
function studioSong(): Project {
  let p: Project = { ...newProject(), tracks: [] };
  p = addTrack(p, { ...newTrack('piano', 'Vocal'), kind: 'audio' }) as Project;
  p = addTrack(p, { ...newTrack('piano', 'Keys') }) as Project;
  const [vocal, keys] = p.tracks;
  return {
    ...p,
    tempo: [{ id: 't1', tick: 1920, bpm: 90 }],
    markers: [{ id: 'm1', tick: 960, name: 'Drop' }],
    clips: [newClip({ trackId: vocal.id, name: 'Take 1', asset: 'file1', start: 480, length: 3, fadeIn: 0.1, warp: [{ src: 1, dst: 1.2 }] })],
    buses: [{ id: 'verb', name: 'Reverb', colour: 1, volume: 0.7, pan: 0, mute: false, solo: false }],
    strips: { [vocal.id]: { inserts: [{ id: 'eq1', type: 'eq3', on: true, params: { low: -3 } }], sends: [{ bus: 'verb', level: 0.4, pre: false }], output: 'master' } },
    automation: [{ id: 'l1', channel: vocal.id, target: 'fx:eq1:low', on: true, points: [{ id: 'p1', tick: 0, value: 0.2, curve: 'linear' }] }],
    patterns: [{ id: 'pat', name: 'Beat', steps: 16, swing: 0, humanize: 0, lanes: [{ note: 36, steps: [{ at: 0, vel: 110, prob: 1 }] }] }],
    blocks: [{ id: 'b1', trackId: keys.id, patternId: 'pat', start: 0, length: 1920 }],
    master: { style: 'clean', volume: 0.6 },
  };
}
const DAW = ['tempo', 'markers', 'clips', 'buses', 'strips', 'automation', 'patterns', 'blocks', 'master'] as const;

describe('studio songs', () => {
  it('come back from JSON exactly as they were', () => {
    const p = studioSong(), q = parseProject(JSON.parse(JSON.stringify(p)))!;
    for (const k of DAW) expect(q[k], k).toEqual(p[k]);
    expect(q.tracks).toEqual(p.tracks);
  });
  it('gives a version 3 song nothing but the mix it was made with', () => {
    const old: Record<string, unknown> = { ...JSON.parse(JSON.stringify(studioSong())), schemaVersion: 3 };
    const q = parseProject(old)!;
    expect(q.master).toEqual({ style: 'classic', volume: 0.9 });
    expect(q.clips).toEqual([]);
    expect(q.strips).toEqual({});
  });
  it('leaves recordings out of share links, which cannot carry them', () => {
    const q = decodeShare(encodeShare(studioSong()))!;
    expect(q.tracks.map((t) => t.name)).toEqual(['Keys']);
    expect(q.clips).toEqual([]);
  });
  it('names every file it needs', () => expect([...assetsOf(studioSong())]).toEqual(['file1']));
});

describe('pads', () => {
  it('keep being muted or soloed, and older pads are neither', () => {
    const pad = (over: object) => (parsePatch({ type: 'pads', name: 'Kit', pads: [{ note: 36, name: 'Kick', sound: 'drum:studio-kick', ...over }] }) as PadsPatch).pads[0];
    expect(pad({ mute: true, solo: true })).toMatchObject({ mute: true, solo: true });
    expect(pad({})).toMatchObject({ mute: false, solo: false });
    expect(pad({ mute: 'yes' }).mute).toBe(false);
  });
});

describe('damaged studio data', () => {
  it('keeps the good parts', () => {
    const d = parseDaw({ clips: [null, { asset: 'a', trackId: 't', start: -4, length: 1 }, { asset: 'a', trackId: 't', start: 3, length: 2, stretch: 99, fadeIn: 50 }], buses: 'no', automation: [{ channel: 'x' }] });
    expect(d.clips).toHaveLength(1);
    expect(d.clips[0]).toMatchObject({ stretch: 4, fadeIn: 2 });
    expect([d.buses, d.automation]).toEqual([[], []]);
  });
  it('drops clips, patterns and sends that point at nothing', () => {
    const p = studioSong();
    const q = parseProject({ ...p, tracks: [p.tracks[1]], buses: [] })!;
    expect([q.clips, q.automation, q.strips]).toEqual([[], [], {}]);
    expect(q.blocks).toHaveLength(1);
  });
  it('breaks a loop between buses and keeps the rest of the routing', () => {
    const bus = (id: string) => ({ id, name: id, colour: 0, volume: 1, pan: 0, mute: false, solo: false });
    const to = (output: string): ChannelStrip => ({ inserts: [], sends: [], output });
    const q = parseProject({ ...studioSong(), buses: [bus('a'), bus('b'), bus('c')], strips: { a: to('b'), b: to('c'), c: to('a') } })!;
    expect([q.strips.a.output, q.strips.b.output, q.strips.c.output]).toEqual(['b', 'c', 'master']);
    expect(wouldFeedBack(q.strips, 'c', 'a')).toBe(true);
    expect(wouldFeedBack(q.strips, 'a', 'c')).toBe(false);
  });
});

describe('editing a track', () => {
  it('takes its recordings, effects and automation along, and undoes that', () => {
    const p = studioSong(), id = p.tracks[0].id;
    const gone = removeTrack(p, id);
    expect([gone.clips, gone.automation, gone.strips]).toEqual([[], [], {}]);
    const back = restoreTrack(gone, p, id);
    for (const k of DAW) expect(back[k], k).toEqual(p[k]);
  });
  it('points the automation of a copy at the effects of the copy', () => {
    const p = studioSong(), q = duplicateTrack(p, p.tracks[0].id) as Project;
    const copy = q.tracks[1];
    const fx = q.strips[copy.id].inserts[0].id;
    expect(fx).not.toBe('eq1');
    expect(q.automation.find((l) => l.channel === copy.id)!.target).toBe(`fx:${fx}:low`);
    expect(q.clips.filter((c) => c.trackId === copy.id)).toHaveLength(1);
    expect(new Set(q.clips.map((c) => c.id)).size).toBe(2);
  });
  it('sets the level of buses and the master', () => {
    const p = setChannelVolume(setChannelVolume(studioSong(), 'verb', 0.2), 'master', 0.3);
    expect([p.buses[0].volume, p.master.volume]).toEqual([0.2, 0.3]);
  });
});
