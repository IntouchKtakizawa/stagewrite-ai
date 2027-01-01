import { describe, expect, it } from 'vitest';
import { newInsert } from '../../audio/fx/registry';
import { renderArrangement } from '../../audio/arrange';
import { newClip } from '../../state/daw';
import { newProject, newTrack, type Project, type Track } from '../../state/project';
import { parseProject } from '../../state/schema';
import { guessVoice, parseChosen, partsOf, silentVoice, withChoice } from './voices';

const A = 'a'.repeat(32);
const song = (name: string, { clip = {}, track = {}, fx = [] as string[] } = {}): { p: Project; t: Track } => {
  const t: Track = { ...newTrack('piano', name), id: 't', kind: 'audio', ...track };
  const p = parseProject({ ...newProject(), tracks: [t], clips: [{ ...newClip({ trackId: 't', name: 'Audio', asset: A, start: 0, length: 1 }), ...clip }], strips: { t: { inserts: fx.map((x) => newInsert(x)), sends: [], output: 'master' } } })!;
  return { p, t: p.tracks[0] };
};
const voice = (...a: Parameters<typeof song>) => { const { p, t } = song(...a); return guessVoice(p, t).voice; };

describe('which tracks are voices', () => {
  it('goes by the name first', () => {
    for (const n of ['Lead Vox', 'lead_vocal-02', 'Backing vocals', 'Ad-libs', 'Rap 2', 'BVs', 'A cappella', 'Acapella', 'Choir', 'Voice', 'Harmony 2', 'Hook vocs', 'ボーカル']) expect([n, voice(n)]).toEqual([n, true]);
    for (const n of ['Instrumental', 'Beat (no vocals)', 'Backing track', 'Guitar DI', 'Guitar harmony', 'Lead', 'Lead guitar', 'Scrap', 'Invoice', 'Wrapped pad', 'Audio 1']) expect([n, voice(n)]).toEqual([n, false]);
    // A guitar with an effect for voices is still a guitar.
    expect(voice('Guitar', { fx: ['deesser'] })).toBe(false);
  });
  it('then by the recording and the effects', () => {
    expect(voice('Audio 1', { clip: { character: 'voice' } })).toBe(true);
    expect(voice('Audio 1', { clip: { character: 'drums' }, fx: ['tune'] })).toBe(false);
    expect(voice('Audio 1', { clip: { name: 'my vocal take.wav' } })).toBe(true);
    for (const fx of ['tune', 'deesser', 'harmoniser']) expect([fx, voice('Audio 1', { fx: [fx] })]).toEqual([fx, true]);
    for (const fx of ['doubler', 'compressor', 'amp']) expect([fx, voice('Audio 1', { fx: [fx] })]).toEqual([fx, false]);
    const { p, t } = song('Audio 1');
    expect(guessVoice(p, t, new Set([A]))).toEqual({ voice: true, why: 'recorded here' });
    const g = song('Audio 1', { fx: ['amp', 'cab'] });
    expect(guessVoice(g.p, g.t, new Set([A])).voice).toBe(false);
  });
  it('never takes an instrument for a voice, unless it plays recordings of one', () => {
    expect(voice('Vocals', { track: { kind: undefined } })).toBe(false);
    expect(voice('Vocal chops', { track: { kind: undefined, patch: { type: 'sampler', name: 'x', sound: `asset:${A}`, root: 60, params: {} } } })).toBe(true);
  });
  it('believes the user over any guess, lists only what is heard, and finds a muted voice', () => {
    const { p } = song('Lead vocal'), arr = renderArrangement(p), none = new Set<string>();
    expect(partsOf(p, arr, none, {})).toEqual([{ id: 't', name: 'Lead vocal', voice: true, why: 'named like a voice', chosen: false }]);
    expect(partsOf(p, arr, none, { t: false })[0]).toMatchObject({ voice: false, why: 'your choice', chosen: true });
    const quiet = { ...p, tracks: p.tracks.map((t) => ({ ...t, mute: true })) };
    expect(partsOf(quiet, renderArrangement(quiet), none, {})).toEqual([]);
    expect(silentVoice(quiet, renderArrangement(quiet), none, {})).toBe('Lead vocal');
    expect(silentVoice(quiet, renderArrangement(quiet), none, { t: false })).toBeNull();
  });
  it('knows a harmony that the app made from a voice by the recording they share', () => {
    const { p } = song('Lead vocal'), made = parseProject({ ...p, tracks: [...p.tracks, { ...newTrack('piano', 'Third above'), id: 'h', kind: 'audio' }], clips: [...p.clips, newClip({ trackId: 'h', name: 'Third above', asset: A, start: 0, length: 1 })] })!;
    const voices = (x: Record<string, boolean>) => partsOf(made, renderArrangement(made), new Set(), x).map((v) => v.voice);
    expect(voices({})).toEqual([true, true]);
    expect(voices({ t: false })).toEqual([false, false]);
    expect(voices({ h: false })).toEqual([true, false]);
  });
  it('is remembered by song and track, and survives storage that cannot be read', () => {
    let all = withChoice({}, 'one', 't', true);
    all = withChoice(all, 'one', 'u', false);
    expect(all).toEqual({ one: { t: true, u: false } });
    expect(withChoice(withChoice(all, 'one', 't', null), 'one', 'u', null)).toEqual({});
    for (let i = 0; i < 250; i++) all = withChoice(all, `s${i}`, 't', true);
    expect(Object.keys(all).length).toBe(200);
    expect(all.s249).toEqual({ t: true });
    for (const raw of [null, '', '[]', '{"a":3}', 'nonsense', '{"a":{"t":"yes"}}']) expect(Object.values(parseChosen(raw)).flatMap((x) => Object.keys(x))).toEqual([]);
  });
});
