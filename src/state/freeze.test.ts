import { describe, expect, it } from 'vitest';
import { newPerformance, withStyle } from './performance';
import { newInsert } from '../audio/fx/registry';
import { assetsOf, newClip } from './daw';
import { freeze, thawChanged, unfreeze, withoutFreezes } from './freeze';
import { addInserts, addSend, setChannelPan, setInsertKey, setInsertParams, setOutput } from './mixer';
import { newProject, newTrack, parseProject, setChannelVolume, updatePlayback, updateSection, updateTrack, type Project } from './project';

const base = (): Project => {
  const p = newProject(), tracks = ['a', 'b', 'k'].map((id) => ({ ...newTrack('piano', id), id }));
  const q = { ...p, tracks, clips: [newClip({ trackId: 'b', name: 'x', asset: 'file', start: 0, length: 2 })], buses: [{ id: 'bus', name: 'bus', colour: 0, volume: 1, pan: 0, mute: false, solo: false }] };
  return ['a', 'b', 'chords', 'drums'].reduce((x, id) => freeze(x, id, { asset: `f-${id}`, seconds: 4 }), setInsertKey(addInserts(q as Project, 'b', [{ ...newInsert('compressor'), id: 'c' }]), 'c', 'k'));
};
const note = (pitch: number) => ({ id: `n${pitch}`, pitch, start: 0, dur: 480, vel: 90 });
const thawed = (change: (p: Project) => Project) => { const p = base(), n = thawChanged(p, change(p)); return Object.keys(p.freezes).filter((id) => !(id in n.freezes)); };

describe('a freeze holds until something that shaped it changes', () => {
  it.each<[string, (p: Project) => Project, string[]]>([
    ['level', (p) => setChannelVolume(p, 'a', 0.2), []],
    ['pan', (p) => setChannelPan(p, 'b', 0.5), []],
    ['mute', (p) => updateTrack(p, 'a', { mute: true }), []],
    ['names and lyrics', (p) => ({ ...p, name: 'Other', notes: 'words' }), []],
    ['notes of the track', (p) => updateSection(p, 0, (s) => ({ ...s, notes: { ...s.notes, a: [note(60)] } })), ['a']],
    ['notes of another track', (p) => updateSection(p, 0, (s) => ({ ...s, notes: { ...s.notes, z: [note(60)] } })), []],
    ['notes of the track that moves its effect', (p) => updateSection(p, 0, (s) => ({ ...s, notes: { ...s.notes, k: [note(60)] } })), ['b']],
    ['an effect', (p) => setInsertParams(p, 'c', { ratio: 9 }), ['b']],
    ['a clip', (p) => ({ ...p, clips: p.clips.map((c) => ({ ...c, gain: 0.5 })) }), ['b']],
    ['the instrument', (p) => updateTrack(p, 'a', { instrument: 'bass' as never }), ['a']],
    ['the beat', (p) => updatePlayback(p, { drumsOn: !p.playback.drumsOn }), ['chords', 'drums']],
    ['another take of the whole performance', (p) => ({ ...p, performance: newPerformance(5) }), ['a', 'b', 'chords', 'drums']],
    ['the tempo', (p) => ({ ...p, bpm: p.bpm + 1 }), ['a', 'b', 'chords', 'drums']],
    ['the length of a section', (p) => updateSection(p, 0, (s) => ({ ...s, repeat: s.repeat + 1 })), ['a', 'b', 'chords', 'drums']],
    ['the metre of a section', (p) => updateSection(p, 0, (s) => ({ ...s, timeSig: { num: 6, den: 8 } })), ['a', 'b', 'chords', 'drums']],
    ['a send before the fader, which changes how pan works', (p) => addSend(p, 'a', 'bus', 0.5, true), ['a']],
    ['the track itself', (p) => ({ ...p, tracks: p.tracks.filter((t) => t.id !== 'a') }), ['a']],
  ])('%s', (_, change, expected) => { expect(thawed(change).sort()).toEqual([...expected].sort()); });

  it('follows mute only where it takes a channel out of the bus that moves an effect', () => {
    const mute = (p: Project) => { const n = thawChanged(p, updateTrack(p, 'k', { mute: true })); return 'b' in n.freezes; };
    expect(mute(base())).toBe(true);
    const p = base(), viaBus = setInsertKey(setOutput(p, 'k', 'bus'), 'c', 'bus');
    expect(mute({ ...viaBus, freezes: p.freezes })).toBe(false);
  });
  it('comes back with undo, is read from a file and stays on this device', () => {
    const p = base();
    expect(parseProject(JSON.parse(JSON.stringify(p)))!.freezes).toEqual(p.freezes);
    expect(assetsOf(p).has('f-a')).toBe(true); expect(assetsOf(withoutFreezes(p)).has('f-a')).toBe(false);
    expect(Object.keys(unfreeze(p, ['a']).freezes)).not.toContain('a'); expect(unfreeze(p, ['zzz'])).toBe(p);
    expect(parseProject({ ...p, freezes: { a: { asset: 'x', seconds: -1 }, nope: { asset: 'x', seconds: 1 }, b: 7 } })!.freezes).toEqual({});
  });
});

describe('how a channel is performed', () => {
  const played = (): Project => { const p = base(), perf = newPerformance(5); return { ...p, performance: perf }; };
  const gone = (change: (p: Project) => Project) => { const p = played(), n = thawChanged(p, change(p)); return Object.keys(p.freezes).filter((id) => !(id in n.freezes)); };
  it('thaws the channel whose style or recordings change, and no other', () => {
    expect(gone((p) => ({ ...p, performance: withStyle(p.performance!, 'a', { preset: 'live' }) }))).toEqual(['a']);
    expect(gone((p) => ({ ...p, performance: withStyle(p.performance!, 'chords', { set: 'old' }) }))).toEqual(['chords']);
    expect(gone((p) => ({ ...p, performance: { ...p.performance!, sections: { [p.sections[0].id]: 0.5 } } }))).toEqual(['a', 'b', 'chords', 'drums']);
  });
});
