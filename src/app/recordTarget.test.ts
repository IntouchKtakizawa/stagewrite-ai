import { describe, expect, it } from 'vitest';
import { newClip } from '../state/daw';
import { emptyProject, newProject, type Project } from '../state/project';
import { TEMPLATES } from '../state/templates';
import { trackToRecord } from './recordTarget';

const from = (id: string) => TEMPLATES.find((t) => t.id === id)!.build();
const goes = (p: Project, chosen: string | null = null) => p.tracks.find((t) => t.id === trackToRecord(p, chosen))?.name ?? null;
const named = (p: Project, name: string) => p.tracks.find((t) => t.name === name)!.id;
const withTake = (p: Project, name: string): Project => ({ ...p, clips: [...p.clips, newClip({ trackId: named(p, name), name, asset: 'a', start: 0, length: 1 })] });
const recording = TEMPLATES.filter((t) => t.build().tracks.some((x) => x.kind === 'audio'));

describe('where Record goes', () => {
  it('has templates to look at', () => expect(recording.length).toBeGreaterThanOrEqual(7));
  it.each(recording.map((t) => [t.name, t.build()] as const))('"%s" has a track ready, so none is added', (_, p) => {
    const id = trackToRecord(p, null);
    expect(p.tracks.find((t) => t.id === id)?.kind).toBe('audio');
    // Where a track was given effects for recording, it is that one.
    if (p.tracks.some((t) => t.kind === 'audio' && p.strips[t.id]?.inserts.length)) expect(p.strips[id!].inserts.length).toBeGreaterThan(0);
  });
  it('goes to the vocal and not to the beat, before and after the beat was brought in', () => {
    const p = TEMPLATES.map((t) => t.build()).find((x) => x.name === 'Record over a beat')!;
    expect([goes(p), goes(withTake(p, 'Beat'))]).toEqual(['Vocal', 'Vocal']);
    expect(goes(withTake(withTake(p, 'Beat'), 'Vocal'))).toBe('Vocal');
    expect(goes(p, named(p, 'Beat'))).toBe('Beat');
  });
  it('makes another take on the track that was chosen, and never over one that nobody chose', () => {
    const p = withTake(from('audio') ?? newProject(), 'Audio 1');
    expect([goes(p, named(p, 'Audio 1')), goes(p), goes(p, 'track-of-a-song-that-is-gone')]).toEqual(['Audio 1', null, null]);
  });
  it('needs a new track where there is none for recordings', () => {
    expect([goes(newProject()), goes(emptyProject())]).toEqual([null, null]);
  });
});
