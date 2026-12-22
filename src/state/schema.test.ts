import { describe, expect, it } from 'vitest';
import { decodeShare, encodeShare, parseProject, playbackForGenre, type Project } from './schema';

const valid = (): Project => ({
  schemaVersion: 2, id: 'song1', name: 'Test', tonic: 2, mode: 'dorian', genre: 'jazz', mood: 'bittersweet', complexity: 'rich', length: 8, bpm: 132,
  sections: [{ id: 's1', name: 'Verse', repeat: 2, chords: [{ id: 'c1', root: 2, quality: 'm7', beats: 4 }, { id: 'c2', root: 7, quality: '7', beats: 2, bass: 11, locked: true }] }],
  activeSection: 0, notes: 'la la', playback: playbackForGenre('jazz'), createdAt: 1, updatedAt: 2,
});

describe('parseProject', () => {
  it('keeps a valid song unchanged', () => {
    expect(parseProject(valid())).toEqual(valid());
  });

  it('rejects things that are not songs', () => {
    for (const x of [null, 42, 'song', [], {}, { sections: [] }, { sections: [{ chords: [] }] }]) expect(parseProject(x)).toBeNull();
  });

  it('repairs unknown enums instead of crashing the app', () => {
    const p = parseProject({ ...valid(), mode: 'locrian', genre: 'polka', mood: 'grumpy', complexity: 'extreme' })!;
    expect(p.mode).toBe('major');
    expect(p.genre).toBe('pop');
    expect(p.mood).toBe('happy');
    expect(p.complexity).toBe('standard');
  });

  it('clamps numbers and pitch classes', () => {
    const p = parseProject({ ...valid(), tonic: -3, bpm: 9999, activeSection: 7, sections: [{ name: 'X', repeat: 99, chords: [{ root: 14, quality: 'zzz', beats: -3, bass: 'nope' }] }] })!;
    expect(p.tonic).toBe(9);
    expect(p.bpm).toBe(240);
    expect(p.activeSection).toBe(0);
    expect(p.sections[0].repeat).toBe(8);
    expect(p.sections[0].chords[0]).toMatchObject({ root: 2, quality: '', beats: 4 });
    expect(p.sections[0].chords[0].bass).toBeUndefined();
  });

  it('drops damaged chords and empty sections but keeps the rest', () => {
    const p = parseProject({ ...valid(), sections: [{ chords: [{ quality: 'm' }] }, { name: 'Chorus', chords: [null, { root: 0 }] }] })!;
    expect(p.sections).toHaveLength(1);
    expect(p.sections[0].name).toBe('Chorus');
    expect(p.sections[0].chords).toHaveLength(1);
  });

  it('fills missing playback settings from the genre', () => {
    const p = parseProject({ sections: [{ chords: [{ root: 0 }] }], genre: 'rock' })!;
    expect(p.playback.instrument).toBe('guitar-overdrive');
    expect(p.playback.drums.kick).toHaveLength(16);
  });

  it('repairs a malformed drum grid', () => {
    const p = parseProject({ ...valid(), playback: { ...valid().playback, drums: { kick: [true, 'x', 1] }, instrument: 'kazoo', swing: 5 } })!;
    expect(p.playback.drums.kick.slice(0, 3)).toEqual([true, false, false]);
    expect(p.playback.drums.snare).toHaveLength(16);
    expect(p.playback.instrument).toBe('guitar-jazz');
    expect(p.playback.swing).toBe(1);
  });
});

describe('share links', () => {
  it('round-trips chords, sections, tempo and lyrics with a new id', () => {
    const p = valid();
    const back = decodeShare(encodeShare(p))!;
    expect(back.id).not.toBe(p.id);
    expect(back.name).toBe(p.name);
    expect(back.bpm).toBe(132);
    expect(back.notes).toBe('la la');
    expect(back.sections[0].repeat).toBe(2);
    expect(back.sections[0].chords.map((c) => [c.root, c.quality, c.beats, c.bass])).toEqual([[2, 'm7', 4, undefined], [7, '7', 2, 11]]);
  });

  it('returns null for damaged links instead of throwing', () => {
    expect(decodeShare('%%%')).toBeNull();
    expect(decodeShare(btoa('{"s": 5}'))).toBeNull();
  });

  it('repairs hostile values in a link', () => {
    const code = btoa(JSON.stringify({ n: 'Bad', t: -1, m: 'foo', g: 'pop', b: 1e9, s: [['V', 1, [[0, 'zzz', 4, -1], ['x', 'm', 4, -1]]]] }));
    const p = decodeShare(code)!;
    expect(p.mode).toBe('major');
    expect(p.tonic).toBe(11);
    expect(p.bpm).toBe(240);
    expect(p.sections[0].chords).toHaveLength(1);
  });
});
