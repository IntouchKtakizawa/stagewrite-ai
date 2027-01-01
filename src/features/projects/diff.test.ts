import { describe, expect, it } from 'vitest';
import { newInsert } from '../../audio/fx/registry';
import { newClip } from '../../state/daw';
import type { NoteEvent } from '../../music/notes';
import { choosePreset, chooseSet, newTake, setSectionTouch } from '../../state/playing';
import { newProject, newTrack, withPlayers } from '../../state/project';
import { parseProject, type Project } from '../../state/schema';
import { describeChanges } from './diff';
import { clock, factsOf } from './facts';

const base = parseProject({
  ...newProject(), bpm: 120, tracks: [{ ...newTrack('piano', 'Voice'), id: 'v', kind: 'audio' }],
  clips: [newClip({ trackId: 'v', name: 'Verse', asset: 'a'.repeat(32), start: 0, length: 4 })],
  buses: [{ id: 'verb', name: 'Reverb', colour: 0, volume: 0.8, pan: 0, mute: false, solo: false }],
  strips: { v: { inserts: [newInsert('eq3')], sends: [], output: 'master' } }, master: { style: 'clean', volume: 1 },
})!;
const said = (over: Partial<Project>) => describeChanges(base, { ...base, ...over }).join('; ');

describe('changes between versions, in words', () => {
  it.each<[string, Partial<Project>, RegExp]>([
    ['a recording added', { clips: [...base.clips, newClip({ trackId: 'v', name: 'Chorus', asset: 'b'.repeat(32), start: 9600, length: 4 })] }, /recording|clip/i],
    ['a recording moved', { clips: base.clips.map((c) => ({ ...c, start: 480 })) }, /recording|clip/i],
    ['a bus removed', { buses: [] }, /Reverb/],
    ['an effect added', { strips: { v: { ...base.strips.v, inserts: [...base.strips.v.inserts, newInsert('compressor')] } } }, /compressor/i],
    ['an effect adjusted', { strips: { v: { ...base.strips.v, inserts: [{ ...base.strips.v.inserts[0], params: { low: 6 } }] } } }, /effect|EQ/i],
    ['a send', { strips: { v: { ...base.strips.v, sends: [{ bus: 'verb', level: 0.5, pre: false }] } } }, /send|Reverb/i],
    ['automation', { automation: [{ id: 'l', channel: 'v', target: 'volume', on: true, points: [{ id: 'p', tick: 0, value: 1, curve: 'linear' }] }] }, /automation/i],
    ['a pattern', { patterns: [{ id: 'p', name: 'Riff', steps: 16, swing: 0, humanize: 0, lanes: [] }] }, /pattern|Riff/i],
    ['a tempo change', { tempo: [{ id: 't', tick: 1920, bpm: 80 }] }, /tempo/i],
    ['a marker', { markers: [{ id: 'm', tick: 0, name: 'Drop' }] }, /marker|Drop/i],
    ['the master', { master: { style: 'classic', volume: 1 } }, /master/i],
  ])('name %s', (_what, over, words) => {
    const text = said(over);
    expect(text).toMatch(words);
    // Words for people, not the names of fields.
    expect(text).not.toMatch(/undefined|\[object|inserts|\bstrips\b|a{32}/);
  });
  it('never say that nothing changed when something did', () => {
    for (const k of Object.keys(base) as (keyof Project)[]) {
      if (['id', 'updatedAt', 'activeSection', 'schemaVersion'].includes(k)) continue;
      const x = base[k], other = typeof x === 'number' ? x + 1 : typeof x === 'boolean' ? !x : typeof x === 'string' ? `${x}x` : null;
      if (other !== null && parseProject({ ...base, [k]: other })?.[k] === other) expect(said({ [k]: other } as Partial<Project>), k).not.toBe('The same music');
    }
    expect(said({ updatedAt: base.updatedAt + 5 })).toBe('The same music');
  });
});

describe('facts of songs with sound', () => {
  it('count files, reach to the end of the last recording and follow the tempo', () => {
    const long = { ...base, clips: base.clips.map((c) => ({ ...c, length: 100 })) }, slow = { ...long, tempo: [{ id: 't', tick: 0, bpm: 60 }] };
    expect(factsOf(base).files).toBe(1);
    expect(factsOf({ ...base, clips: [] }).files).toBe(0);
    // Whole bars: 100 seconds are 50 bars at 120.
    expect(clock(factsOf(long).seconds)).toBe('1:40');
    expect(factsOf(slow).seconds).toBeCloseTo(100, 0);
    expect(factsOf(long).lanes.some((l) => l.spans.length)).toBe(true);
  });
});

describe('what version 5 added', () => {
  const s0 = base.sections[0], strip = base.strips.v;
  it.each<[string, Partial<Project>]>([
    ['Project notes changed', { memo: 'Ask Anna' }],
    ['"Drums" deleted', { band: ['chords', 'bass'] }],
    ['Input level or polarity changed on "Voice"', { strips: { v: { ...strip, trim: -6 } } }],
    ['Macro knobs changed on "Voice"', { strips: { v: { ...strip, macros: [{ id: 'm', name: 'Warm', value: 0.5, maps: [] }] } } }],
    [`Colour changed of "${s0.name}"`, { sections: [{ ...s0, colour: 3 }, ...base.sections.slice(1)] }],
    [`Drum beat changed in "${s0.name}"`, { sections: [{ ...s0, drums: { ...base.playback.drums, kick: base.playback.drums.kick.map((x) => !x) } }, ...base.sections.slice(1)] }],
    ['Arpeggiator changed on "Voice"', { tracks: [{ ...base.tracks[0], arp: { order: 'up', rate: 240, octaves: 2, gate: 0.5 } }] }],
    ['Tracks arranged, named or coloured differently', { looks: { v: { hidden: true } } }],
  ])('is said: %s', (words, over) => { expect(said(over)).toBe(words); });
});

describe('how a song is played', () => {
  const played = withPlayers(base), from = (p: Project, q: Project) => describeChanges(p, q).join('; ');
  it('is named, each part by itself', () => {
    expect(from(base, played)).toBe('Recorded instruments and a performance added');
    expect(from(played, base)).toBe('Recorded instruments and the performance removed');
    expect(from(played, choosePreset(played, null, 'live'))).toBe('Playing style of the song changed');
    expect(from(played, chooseSet(played, 'bass', 'bass-upright'))).toBe('Recordings or playing style changed on "Bass"');
    expect(from(played, setSectionTouch(played, played.sections[0].id, 0.5))).toBe(`Human touch changed in "${played.sections[0].name}"`);
    expect(from(played, newTake(played))).toBe('Another take of the performance');
  });
  it('is named for single notes', () => {
    const t = { ...newTrack('piano', 'Keys'), id: 'k' }, n = { id: 'n', pitch: 60, start: 0, dur: 240, vel: 90 }, song = (notes: NoteEvent[]): Project => ({ ...played, tracks: [t], sections: [{ ...played.sections[0], notes: { k: notes } }] });
    expect(from(song([n]), song([{ ...n, art: 'staccato' }]))).toBe('1 note played in another way');
    expect(from(song([n]), song([{ ...n, human: 0 }, { ...n, id: 'm', start: 240 }]))).toBe('1 note added; 1 note played in another way');
    expect(from(song([{ ...n, art: 'staccato' }]), song([{ ...n, art: 'staccato' }]))).toBe('The same music');
  });
});
