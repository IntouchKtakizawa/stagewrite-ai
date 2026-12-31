import { describe, expect, it } from 'vitest';
import { renderArrangement } from '../audio/arrange';
import { newProject } from './project';
import { parseProject } from './schema';
import { writeOut } from './writeOut';

const song = () => { const p = newProject(); return { ...p, playback: { ...p.playback, swing: 0.4 } }; };

describe('writing a part of the band out as a track', () => {
  for (const part of ['chords', 'bass'] as const) it(`${part}: the track plays the same notes at the same moments`, () => {
    const p = song(), done = writeOut(p, part)!;
    const read = (q: typeof p, channel: string) => renderArrangement(q).notes.filter((n) => n.channel === channel).map((n) => `${n.tick}:${n.pitch}`).sort();
    const first = read({ ...p, sections: p.sections.map((s) => ({ ...s, repeat: 1 })) }, part);
    expect(first.length).toBeGreaterThan(4);
    expect(read({ ...done.project, sections: done.project.sections.map((s) => ({ ...s, repeat: 1 })) }, done.id)).toEqual(first);
    expect(done.project.band).not.toContain(part);
    expect(renderArrangement(done.project).notes.some((n) => n.channel === part)).toBe(false);
  });
  it('drums become hits of a kit', () => {
    const p = song(), done = writeOut(p, 'drums')!, t = done.project.tracks.at(-1)!;
    expect(t).toMatchObject({ kind: 'drum', patch: { type: 'pads' } });
    const pads = new Set(t.patch!.type === 'pads' ? t.patch!.pads.map((x) => x.note) : []);
    const hits = done.project.sections.flatMap((s) => s.notes[t.id] ?? []);
    expect(hits.length).toBeGreaterThan(4);
    expect(hits.filter((n) => !pads.has(n.pitch))).toEqual([]);
  });
  it('keeps the place, the level and the effects, also as the key of another channel, and survives saving', () => {
    const p = song(), insert = { id: 'i', type: 'compressor', on: true, params: {} };
    const q = parseProject({ ...p, tracks: p.tracks, strips: { bass: { inserts: [insert], sends: [], output: 'master' }, chords: { inserts: [{ ...insert, id: 'j', side: 'bass' }], sends: [], output: 'master' } }, playback: { ...p.playback, mix: { ...p.playback.mix, bass: 0.31 } } })!;
    const done = writeOut(q, 'bass')!, r = parseProject(JSON.parse(JSON.stringify(done.project)))!;
    expect(r.strips[done.id].inserts[0].id).toBe('i');
    expect(r.strips.chords.inserts[0].side).toBe(done.id);
    expect(r.tracks.at(-1)!.volume).toBeCloseTo(0.31);
    expect(r.order.indexOf(done.id)).toBe(1);
  });
  it('does nothing for a part that is gone', () => { const p = song(); expect(writeOut({ ...p, band: ['chords'] }, 'bass')).toBeNull(); });
});
