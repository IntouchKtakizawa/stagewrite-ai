import { describe, expect, it } from 'vitest';
import { renderArrangement } from '../audio/arrange';
import { KITS, kitPatch } from '../audio/instruments/kits';
import { soundsOf } from '../audio/library/assign';
import { addInfo, LIBRARY } from '../audio/library/catalogue';
import type { Family } from '../audio/library/types';
import { presetsFor } from '../audio/performance';
import { BEHAVIOURS } from '../audio/performance/behaviours';
import { buildMidi } from '../audio/midi';
import { asPlayed } from '../audio/performance/played';
import { bandSound } from '../features/band/channels';
import { tempoOf } from '../music/tempo';
import type { NoteEvent } from '../music/notes';
import { newPerformance } from './performance';
import { newClip } from './daw';
import { newProject, newTrack, removeTrack, withPlayers } from './project';
import { copyRegions, pasteRegions } from './regions';
import { CONTROL, decodeShare, encodeShare, parseProject, type Project } from './schema';
import { songFrom } from './templates';
import { insertSong } from './time';
import { writeOut } from './writeOut';
import { addPlayers, changeStyle, chooseInstrument, chooseSet, chosenSet, choosePreset, newTake, playsOld, resetStyle, setPlayParam, setSectionTouch, usualSet, withoutPlayers, writePerformance } from './playing';

const SET = 'grand-salamander';
const note = (i: number, x: Partial<NoteEvent> = {}): NoteEvent => ({ id: `n${i}`, pitch: 60 + (i % 5) * 2, start: i * 120, dur: 110, vel: 90, ...x });
function song(change: (p: Project) => Project = (p) => p): Project {
  const p = newProject(), t = { ...newTrack('piano', 'Keys'), id: 'keys' };
  return change({ ...p, performance: newPerformance(77), tracks: [t], timeSig: { num: 4, den: 4 }, playback: { ...p.playback, swing: 0, humanize: true }, sections: [{ ...p.sections[0], id: 'a', repeat: 2, notes: { keys: Array.from({ length: 24 }, (_, i) => note(i)) } }] });
}
const heard = (p: Project, pass = 0) => {
  const arr = asPlayed(renderArrangement(p), tempoOf(p)), seg = arr.segments.filter((s) => s.pass === pass);
  return arr.notes.filter((n) => n.channel === 'keys' && seg.some((s) => n.written >= s.start && n.written < s.start + s.length)).sort((a, b) => a.written - b.written || a.pitch - b.pitch);
};
const write = (p: Project) => { const w = writePerformance(p, 'keys'); if ('reason' in w) throw new Error(w.reason); return w.project; };

describe('writing the performance into the notes', () => {
  const cases: [string, Project][] = [
    ['plain', song()],
    ['swing', song((p) => ({ ...p, playback: { ...p.playback, swing: 0.6 } }))],
    ['behind the beat, with extra swing', song((p) => setPlayParam(setPlayParam(p, 'keys', 'push', 20), 'keys', 'swing', 50))],
    ['the style of the song', song((p) => choosePreset(p, null, 'live'))],
    ['a tempo change', song((p) => ({ ...p, tempo: [{ id: 't', tick: 960, bpm: 70 }] }))],
  ];
  for (const [name, p] of cases) it(`sounds the same afterwards: ${name}`, () => {
    const was = heard(p), now = heard(write(p));
    expect(now.length).toBe(was.length);
    was.forEach((n, i) => {
      // A note before the first beat of the section has nowhere to go but the beat.
      const start = Math.max(0, n.tick);
      expect(Math.abs(now[i].tick - start)).toBeLessThanOrEqual(2);
      expect(Math.abs(now[i].dur - n.dur)).toBeLessThanOrEqual(2);
      expect(Math.abs(now[i].vel - n.vel)).toBeLessThanOrEqual(0.005);
      expect(now[i].pitch).toBe(n.pitch);
    });
    expect(was.some((n) => Math.abs(n.tick - n.written) > 1)).toBe(true);
  });
  it('sounds the same in every style of every family, and no style is added twice', () => {
    for (const family of Object.keys(BEHAVIOURS) as Family[]) {
      const off = addInfo({ ...LIBRARY[0], id: `test-${family}`, family }), low = family === 'bass' ? 28 : family === 'drums' ? 36 : 60;
      const keys = [...[0, 960].flatMap((start, i) => [0, 4, 7].map((k) => note(i * 3 + k, { id: `c${i}${k}`, start, dur: 900, pitch: low + k + i }))), ...Array.from({ length: 12 }, (_, i) => note(i, { start: 1920 + i * 120, pitch: low + [0, 2, 4, 5, 7, 5][i % 6] }))];
      try {
        for (const style of [undefined, ...presetsFor(family).map((x) => x.id)]) {
          const p = choosePreset(chooseSet(song((x) => ({ ...x, sections: [{ ...x.sections[0], chords: [], repeat: 1, notes: { keys } }] })), 'keys', `test-${family}`), 'keys', style), was = heard(p), left = heard(write(p)), name = `${family}, ${style}`;
          expect(left.length, name).toBe(was.length);
          for (const n of was) {
            const same = left.filter((x) => x.pitch === n.pitch).sort((a, b) => Math.abs(a.tick - n.tick) - Math.abs(b.tick - n.tick))[0];
            expect(same, name).toBeDefined();
            left.splice(left.indexOf(same), 1);
            expect(Math.abs(same.tick - Math.max(0, n.tick)), name).toBeLessThanOrEqual(5);
            expect(Math.abs(same.vel - n.vel), name).toBeLessThanOrEqual(0.006);
            expect(Math.abs((same.held ?? same.dur) - (n.held ?? n.dur)), name).toBeLessThanOrEqual(6);
          }
        }
      } finally { off(); }
    }
  });
  it('keeps how the strings are tuned', () => {
    const off = addInfo({ ...LIBRARY[0], id: 'test-guitar', family: 'guitar' });
    try { expect(write(setPlayParam(choosePreset(chooseSet(song(), 'keys', 'test-guitar'), 'keys', 'muted'), 'keys', 'capo', 2)).performance!.channels.keys).toEqual({ preset: 'natural', params: { capo: 2, human: 0, push: 0, swing: 0 } }); } finally { off(); }
  });
  /** Chords that are let go before the next one, so that the pedal has something to join. */
  const chords = (change: (p: Project) => Project = (p) => p) => song((p) => change(chooseSet({ ...p, sections: [{ ...p.sections[0], repeat: 1, notes: { keys: [0, 960, 1920, 2880].flatMap((start, i) => [60, 64, 67].map((pitch, k) => note(i * 3 + k, { start, dur: 700, pitch: pitch + i }))) } }] }, 'keys', SET)));
  it('draws the pedal under the keys, which are written as long as they are held', () => {
    const p = chords(), was = heard(p), next = write(p), pedal = next.sections[0].controls!.keys, now = heard(next);
    expect(was.some((n) => n.play?.pedal && n.dur > n.held! + 50)).toBe(true);
    expect(pedal.map((x) => x.value).slice(0, 4)).toEqual([1, 0, 1, 0]);
    expect(now.length).toBe(was.length);
    for (const n of was) {
      const same = now.filter((x) => x.pitch === n.pitch).sort((a, b) => Math.abs(a.tick - n.tick) - Math.abs(b.tick - n.tick))[0];
      expect(Math.abs((same.held ?? same.dur) - (n.held ?? n.dur))).toBeLessThanOrEqual(2);
      // The pedal goes up for all keys at once, where a pedal pressed part of the way lets some of them fade before.
      expect(Math.abs(same.tick + same.dur - n.tick - n.dur)).toBeLessThanOrEqual(40);
    }
    expect(renderArrangement(next).notes.some((n) => n.held)).toBe(true);
  });
  it('leaves a pedal alone that somebody drew', () => {
    const own = [{ tick: 0, control: CONTROL.sustain, value: 1 }, { tick: 900, control: CONTROL.sustain, value: 0 }], p = chords((x) => ({ ...x, sections: [{ ...x.sections[0], controls: { keys: own } }] }));
    expect(write(p).sections[0].controls!.keys).toEqual(own);
    expect(asPlayed(renderArrangement(p), tempoOf(p)).moves!.controls.keys).toEqual(renderArrangement(p).moves!.controls.keys);
  });
  it('puts the pedal into a MIDI file of what is played, and no sounds of playing', () => {
    const p = chords(), plain = renderArrangement(p), played = asPlayed(plain, tempoOf(p)), count = (bytes: Uint8Array, a: number, b: number) => bytes.reduce((n, x, i) => n + (x === a && bytes[i + 1] === b ? 1 : 0), 0);
    expect(count(buildMidi(plain, p, { band: false }), 0xb0, 64)).toBe(0);
    expect(count(buildMidi(played, p, { band: false }), 0xb0, 64)).toBeGreaterThanOrEqual(6);
    expect(played.notes.some((n) => n.play?.noise)).toBe(false);
  });
  it('writes an arpeggiator out and takes it away', () => {
    const p = song((x) => ({ ...x, tracks: [{ ...x.tracks[0], arp: { pattern: 'up', rate: '1/16', octaves: 2, gate: 0.8, hold: false } as never }], sections: [{ ...x.sections[0], notes: { keys: [note(0, { dur: 960, pitch: 60 }), note(1, { start: 0, dur: 960, pitch: 64 })] } }] }));
    const next = write(p);
    expect(next.tracks[0].arp).toBeUndefined();
    expect(next.sections[0].notes.keys.length).toBe(heard(p).length);
  });
  it('keeps what a note says about its string and its way of playing, and not its amount', () => {
    const next = write(song((p) => ({ ...p, sections: [{ ...p.sections[0], notes: { keys: [note(4, { art: 'staccato', string: 2, stroke: 'up', human: 2 })] } }] })));
    expect(next.sections[0].notes.keys[0]).toMatchObject({ art: 'staccato', string: 2, stroke: 'up' });
    expect(next.sections[0].notes.keys[0].human).toBeUndefined();
  });
  it('says why when there is nothing to write', () => {
    expect(writePerformance(withoutPlayers(song()), 'keys')).toHaveProperty('reason');
    expect(writePerformance(song(), 'nobody')).toHaveProperty('reason');
  });
});

describe('choosing how a song is played', () => {
  it('adds players to an older song and takes them away again', () => {
    const old = withoutPlayers(song()), up = addPlayers(old);
    expect(up.performance).toBeDefined();
    expect(up.sections).toBe(old.sections);
    expect('performance' in withoutPlayers(up)).toBe(false);
  });
  it('changes only the channel that is chosen in an older song', () => {
    const old = withoutPlayers(song()), next = chooseSet(old, 'chords', SET);
    expect(Object.keys(soundsOf(next))).toEqual(['chords']);
    expect(chosenSet(next, 'bass')).toBe('old');
    const before = renderArrangement(old).notes.filter((n) => n.channel === 'keys'), after = asPlayed(renderArrangement(next), tempoOf(next)).notes.filter((n) => n.channel === 'keys');
    expect(after.map((n) => [n.tick, n.dur, n.pitch])).toEqual(before.map((n) => [n.tick, n.dur, n.pitch]));
  });
  it('puts recordings on a track as its sound, and takes them off', () => {
    const p = withPlayers(song()), on = chooseSet(p, 'keys', SET);
    expect(on.tracks[0].patch).toMatchObject({ type: 'samples', set: SET });
    expect(chosenSet(on, 'keys')).toBe(SET);
    const off = chooseSet(on, 'keys', 'old');
    expect(off.tracks[0].patch).toBeNull();
    expect(soundsOf(off).keys).toBeUndefined();
    expect(chosenSet(chooseSet(off, 'keys', undefined), 'keys')).toBeUndefined();
  });
  it('drops hand-made settings with the style they belonged to, and keeps the recordings', () => {
    const p = chooseSet(setPlayParam(song(), 'chords', 'push', 10), 'chords', 'old'), next = choosePreset(p, 'chords', 'tight');
    expect(next.performance!.channels.chords).toEqual({ preset: 'tight', set: 'old' });
    expect(setPlayParam(setPlayParam(song(), 'keys', 'push', 4), 'keys', 'push', undefined).performance!.channels).toEqual({});
  });
  it('keeps the amount of a section only when it differs, and always takes another number for a new take', () => {
    const p = setSectionTouch(song(), 'a', 0.5);
    expect(p.performance!.sections).toEqual({ a: 0.5 });
    expect(setSectionTouch(p, 'a', 1).performance!.sections).toEqual({});
    expect(newTake(p).performance!.seed).not.toBe(77);
    expect(changeStyle(withoutPlayers(p), null, () => ({ preset: 'live' }))).toEqual(withoutPlayers(p));
  });
});

describe('a drum track', () => {
  const kit = kitPatch(KITS[0]), drums = () => song((p) => ({ ...p, tracks: [{ ...newTrack('piano', 'Drums'), id: 'keys', kind: 'drum', patch: kit }] }));
  it('keeps its kit whatever recordings are asked for', () => {
    for (const p of [drums(), withoutPlayers(drums())]) for (const set of [SET, 'old', undefined]) expect(chooseSet(p, 'keys', set)).toBe(p);
    expect(usualSet(drums(), 'keys')).toBeUndefined();
  });
});

describe('a bass and the kick', () => {
  it('writes the bass where it is heard, with the drums of the band playing', () => {
    const notes = Array.from({ length: 16 }, (_, i) => note(i, { pitch: 33 + (i % 3), start: i * 240, dur: 200 }));
    const p = song((x) => ({ ...x, tracks: [{ ...newTrack('bass', 'Bass'), id: 'keys' }], playback: { ...x.playback, drumsOn: true }, sections: [{ ...x.sections[0], notes: { keys: notes } }] }));
    const ticks = (q: Project) => heard(q).map((n) => Math.max(0, Math.round(n.tick)));
    // The kick moves the bass, or this would say nothing.
    expect(ticks(p)).not.toEqual(ticks({ ...p, band: [] }));
    expect(write(p).sections[0].notes.keys.map((n) => n.start)).toEqual(ticks(p));
  });
});

describe('an old song of which one part has recordings', () => {
  const one = () => choosePreset(chooseSet(withoutPlayers(song()), 'chords', 'guitar-nylon'), 'chords', 'tight');
  it('can still be played with them as a whole, and keeps what was chosen', () => {
    const p = one(), up = addPlayers(p);
    expect(playsOld(p)).toBe(true);
    expect(p.performance!.song).toEqual({ set: 'old', params: { human: 0 } });
    expect(up.performance!.song).toEqual({});
    expect(up.performance!.channels).toEqual(p.performance!.channels);
    expect(Object.keys(soundsOf(up)).sort()).toEqual(['bass', 'chords', 'drums', 'keys']);
    expect(playsOld(up)).toBe(false);
    expect(addPlayers(up)).toMatchObject({ performance: up.performance });
  });
  it('goes back to straight playing when the style of the song is reset', () => {
    const p = resetStyle(choosePreset(one(), null, 'live'), null);
    expect(p.performance!.song).toEqual({ set: 'old', params: { human: 0 } });
    expect(resetStyle(choosePreset(song(), null, 'live'), null).performance!.song).toEqual({});
  });
});

describe('another instrument', () => {
  it('is heard in place of the recordings that were chosen', () => {
    const p = chooseInstrument(chooseSet(song(), 'chords', SET), 'chords', 'vibraphone');
    expect(p.playback.instrument).toBe('vibraphone');
    expect(soundsOf(p).chords).toMatchObject({ set: 'vibraphone' });
    expect(soundsOf(chooseInstrument(chooseSet(song(), 'keys', SET), 'keys', 'ukulele')).keys).toMatchObject({ set: 'ukulele' });
  });
  it('is recorded too in an old song whose chords had recordings, and stays old where the old sound was chosen', () => {
    const p = chooseInstrument(chooseSet(withoutPlayers(song()), 'chords', SET), 'chords', 'vibraphone');
    expect(soundsOf(p)).toEqual({ chords: expect.objectContaining({ set: 'vibraphone' }) });
    expect(soundsOf(chooseInstrument(chooseSet(song(), 'chords', 'old'), 'chords', 'vibraphone')).chords).toBeUndefined();
  });
  it('is named as what is heard', () => {
    const p = chooseSet(chooseSet(song(), 'chords', 'guitar-nylon'), 'bass', 'bass-upright');
    expect(bandSound(p, 'chords')).toBe('Classical guitar');
    expect(bandSound(p, 'bass')).toMatch(/^Upright bass, /);
    expect(bandSound(chooseSet(p, 'chords', undefined), 'chords')).toBe(bandSound(song(), 'chords'));
  });
});

describe('a song whose parts get other ids', () => {
  const styled = () => setSectionTouch(choosePreset(setPlayParam(song(), 'keys', 'push', 9), 'chords', 'tight'), 'a', 0.4);
  it('is played the same from a template, and so is a template of that', () => {
    const p = styled(), q = songFrom(songFrom(p)), keys = q.tracks[0].id;
    expect(keys).not.toBe('keys');
    expect(q.performance).toEqual({ seed: 77, song: {}, channels: { chords: p.performance!.channels.chords, [keys]: p.performance!.channels.keys }, sections: { [q.sections[0].id]: 0.4 } });
    expect(parseProject(JSON.parse(JSON.stringify(q)))!.performance).toEqual(q.performance);
  });
  it('keeps what else goes by the track in a template', () => {
    const points = [{ tick: 0, control: CONTROL.sustain, value: 1 }], p = { ...styled(), order: ['keys', 'chords', 'bass', 'drums'], looks: { keys: { icon: 'keys', stack: 's' } }, stacks: [{ id: 's', name: 'Folder', colour: 1, closed: false }] };
    const q = songFrom({ ...p, sections: [{ ...p.sections[0], controls: { keys: points } }] }), id = q.tracks[0].id;
    expect(q.sections[0].controls).toEqual({ [id]: points });
    expect(q.order).toEqual([id, 'chords', 'bass', 'drums']);
    expect(q.looks).toEqual({ [id]: { icon: 'keys', stack: q.stacks[0].id } });
    expect(q.stacks[0].id).not.toBe('s');
  });
  it('keeps the human touch in both halves of a section that time is put into', () => {
    const p = styled(), bar = 1920, done = insertSong({ ...p, sections: [{ ...p.sections[0], repeat: 1, bars: 4, chords: [] }] }, bar, bar);
    if ('why' in done) throw new Error(done.why);
    const own = done.project.sections.filter((s) => s.notes.keys?.length);
    expect(own.length).toBe(2);
    expect(own.map((s) => done.project.performance!.sections[s.id])).toEqual([0.4, 0.4]);
  });
  it('keeps the style and the recordings of a part of the band that becomes a track', () => {
    const out = writeOut(chooseSet(styled(), 'chords', 'guitar-nylon'), 'chords')!;
    expect(out.project.performance!.channels).toEqual({ keys: { params: { push: 9 } }, [out.id]: { preset: 'tight' } });
    expect(soundsOf(out.project)[out.id]).toMatchObject({ set: 'guitar-nylon' });
  });
  it('keeps the style of a track that is made anew for what was copied from it', () => {
    const p = { ...styled(), clips: [newClip({ id: 'c', trackId: 'keys', name: 'c', asset: 'x', start: 0, length: 1 })] }, board = copyRegions(p, new Set(['c']))!;
    const gone = { ...removeTrack(p, 'keys') }, { project } = pasteRegions(gone, board, 0);
    expect(project.performance!.channels[project.tracks.at(-1)!.id]).toEqual({ params: { push: 9 } });
  });
});

describe('a link to a song', () => {
  const sent = () => { const p = setSectionTouch(choosePreset(setPlayParam(chooseSet(chooseSet(song(), 'keys', 'guitar-nylon'), 'chords', 'harp'), 'keys', 'push', 9), null, 'live'), 'a', 0.4); return p; };
  const code = (c: unknown) => btoa(JSON.stringify(c)).replace(/\+/g, '-').replace(/\//g, '_'), body = (p: Project) => JSON.parse(atob(encodeShare(p).replace(/-/g, '+').replace(/_/g, '/'))) as Record<string, unknown>;
  it('carries the recordings and how they are played', () => {
    const p = sent(), q = decodeShare(encodeShare(p))!, keys = q.tracks[0].id;
    expect(q.performance).toEqual({ seed: 77, song: { preset: 'live' }, channels: { chords: { set: 'harp' }, [keys]: { params: { push: 9 } } }, sections: { [q.sections[0].id]: 0.4 } });
    expect(Object.values(soundsOf(q)).map((x) => x.name).sort()).toEqual(Object.values(soundsOf(p)).map((x) => x.name).sort());
  });
  it('from before version 6 stays without players', () => {
    const { f, ...old } = body(sent());
    expect(f).toBeDefined();
    expect('performance' in decodeShare(code(old))!).toBe(false);
    expect('performance' in decodeShare(encodeShare(withoutPlayers(song())))!).toBe(false);
  });
  it('that is damaged gives a song within bounds, or none of the performance', () => {
    const made = body(sent()), open = (f: unknown) => decodeShare(code({ ...made, f }))!;
    for (const f of [null, 7, 'x', {}]) expect(open(f).performance).toBeUndefined();
    expect(open([]).performance).toEqual({ seed: 1, song: {}, channels: {}, sections: {} });
    const wild = open([1e99, [{}, ['x'], 'y'], Array.from({ length: 5000 }, (_, i) => [i - 3, ['a'.repeat(900), 'b c', Object.fromEntries(Array.from({ length: 500 }, (_x, k) => [`p${k}`, k]))]]), [[0, 99], [9, 1], ['__proto__', 1], null]]).performance!;
    expect(wild.seed).toBe(999_999);
    expect(wild.song).toEqual({});
    expect(Object.keys(wild.channels).length).toBeLessThanOrEqual(4);
    for (const s of Object.values(wild.channels)) { expect(Object.keys(s)).toEqual(['params']); expect(Object.keys(s.params!).length).toBe(64); }
    expect(Object.values(wild.sections)).toEqual([2]);
    expect(decodeShare(code({ ...made, k: [['Keys', 'piano', 1, 0, 'treble', 'nobody-has-this', 3]] }))!.tracks[0].patch).toBeNull();
  });
});
