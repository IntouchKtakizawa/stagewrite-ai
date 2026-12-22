import { describe, expect, it } from 'vitest';
import { newProject, updateSection, type Project } from '../../state/project';
import { TEMPLATES } from '../../state/templates';
import { describeChanges } from './diff';
import { clock, factsOf, findIn, folderNames, sectionColour, songsIn, sortSongs, when } from './facts';

const make = (over: Partial<Project>): Project => ({ ...newProject(), ...over });
const template = (id: string) => TEMPLATES.find((t) => t.id === id)!.build();

describe('facts', () => {
  it('counts repeats in the length, and knows the metre', () => {
    const f = factsOf(template('waltz'));
    expect([f.metre, f.bars, clock(f.seconds)]).toEqual(['3/4', 64, '1:20']);
    expect(f.blocks.map((b) => b.repeat)).toEqual([2, 1, 1]);
    expect(f.blocks[1].start).toBe(f.blocks[0].length * 2);
  });
  it('shows where tracks play', () => {
    const f = factsOf(template('edm'));
    expect(f.lanes).toHaveLength(3);
    expect(f.lanes[1].spans).toHaveLength(2);
  });
  it('gives the same kind of section the same colour', () => {
    expect(sectionColour('Verse 1')).toBe(sectionColour('verse 2'));
    expect(sectionColour('Pre-chorus')).not.toBe(sectionColour('Chorus'));
    expect(sectionColour('Interlude 1')).toBe(sectionColour('Interlude 12'));
  });
  it('writes long times with hours', () => expect([clock(59.6), clock(3725)]).toEqual(['1:00', '1:02:05']));
  it('says when a song was edited', () => {
    const now = new Date(2026, 5, 15, 12).getTime();
    expect([when(new Date(2026, 5, 15, 9, 5).getTime(), now), when(new Date(2026, 5, 14, 23, 50).getTime(), now), when(new Date(2026, 5, 11, 8).getTime(), now), when(new Date(2025, 0, 2).getTime(), now)])
      .toEqual(['Today 09:05', 'Yesterday 23:50', 'Thursday 08:00', '2 Jan 2025']);
  });
});

describe('finding songs', () => {
  const p = make({ name: 'Harbour lights', folder: 'Album one', notes: 'We walked along the shore', sections: template('blues').sections });
  it('looks in names, folders, chords and lyrics', () => {
    expect(findIn(p, 'harb')).toEqual({ found: true, where: null });
    expect(findIn(p, 'harbour SHORE')).toEqual({ found: true, where: 'lyrics' });
    expect(findIn(p, 'album')).toEqual({ found: true, where: 'folder' });
    expect(findIn(p, 'D7')).toEqual({ found: true, where: 'chords' });
    expect(findIn(p, 'harbour storm').found).toBe(false);
    expect(findIn(p, '  ').found).toBe(true);
  });
  it('finds a chord under either spelling, from its root', () => {
    const q = make({ sections: template('lofi').sections });
    expect([findIn(q, 'E♭maj9').found, findIn(q, 'D#maj9').found, findIn(q, 'maj9').found]).toEqual([true, true, false]);
  });
  it('sorts numbers in names naturally and keeps ties in order', () => {
    const songs = ['Take 10', 'take 2', 'Alpha'].map((name, i) => make({ name, bpm: 100, updatedAt: i }));
    expect(sortSongs(songs, { by: 'name', down: false }).map((x) => x.name)).toEqual(['Alpha', 'take 2', 'Take 10']);
    expect(sortSongs(songs, { by: 'tempo', down: true }).map((x) => x.name)).toEqual(['Alpha', 'take 2', 'Take 10']);
    expect(sortSongs(songs, { by: 'edited', down: true }).map((x) => x.name)).toEqual(['Alpha', 'Take 10', 'take 2'].sort((a, b) => ['Alpha', 'take 2', 'Take 10'].indexOf(a) - ['Alpha', 'take 2', 'Take 10'].indexOf(b)));
  });
  it('counts opening a song as recent', () => {
    const songs = Array.from({ length: 30 }, (_, i) => make({ name: `S${i}`, updatedAt: i }));
    expect(songsIn(songs, { kind: 'recent' }, { [songs[0].id]: 99 }).slice(0, 2).map((x) => x.name)).toEqual(['S0', 'S29']);
    expect(songsIn(songs, { kind: 'recent' })).toHaveLength(20);
  });
  it('lists empty folders and folders only songs know about', () => {
    expect(folderNames(['Empty', 'B'], [make({ folder: 'b2' }), make({ folder: 'B' }), make({ folder: '' })])).toEqual(['B', 'b2', 'Empty']);
  });
});

describe('describeChanges', () => {
  const a = template('lead');
  it('has nothing to say about the same song', () => expect(describeChanges(a, { ...a, updatedAt: 5, activeSection: 1 })).toEqual(['The same music']));
  it('puts edits in plain words', () => {
    const t = a.tracks[0].id;
    const b = { ...updateSection(a, 0, (s) => ({ ...s, notes: { [t]: s.notes[t].slice(2) }, repeat: 1 })), bpm: 100, notes: 'la' };
    expect(describeChanges(a, b)).toEqual(['Tempo 100 instead of 92 BPM', '8 bars shorter', '"A" repeated a different number of times', '2 notes removed', 'Lyrics changed']);
  });
  it('names added, removed and renamed parts', () => {
    const b = { ...a, sections: [{ ...a.sections[1], name: 'Bridge' }, a.sections[0], { ...a.sections[2], id: 'new', name: 'Coda' }] };
    expect(describeChanges(a, b)).toEqual(expect.arrayContaining(['Section "Coda" added', 'Section "Last A" removed', 'Section "B" renamed "Bridge"', 'Sections in a different order']));
  });
  it('compares by counts when a copy has new ids', () => {
    expect(describeChanges(a, { ...a, sections: a.sections.slice(1).map((s) => ({ ...s, id: `${s.id}!` })) })).toContain('2 sections instead of 3');
  });
});
