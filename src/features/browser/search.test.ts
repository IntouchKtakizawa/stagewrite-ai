import { describe, expect, it } from 'vitest';
import { STARTER } from '../../audio/loops/starter';
import { parseMeta, type Sound } from '../sampler/library';
import { factsOf, fitsSong, matches, parseSearch, starterFacts, starterFits } from './search';

const sound = (name: string, meta: Record<string, unknown> = {}, seconds = 4): Sound => { const info = { id: name, name, seconds, source: 'import' as const, created: 0, size: 1, channels: 1, sampleRate: 44100, type: 'audio/wav' }; return { info, meta: parseMeta(meta, info) } as Sound; };
const finds = (q: string, s: Sound) => matches(parseSearch(q), factsOf(s)), C = { tonic: 0, mode: 'major' as const };

describe('the search', () => {
  it('finds words in the name, the category, the folder and the tags', () => {
    const s = sound('Dusty break.wav', { category: 'Beats', folder: 'Crate', tags: ['vinyl'] });
    for (const q of ['', 'dusty', 'DUSTY vinyl', 'crate beats']) expect(finds(q, s), q).toBe(true);
    expect(finds('dusty clean', s)).toBe(false);
  });
  it('finds a tempo, alone or in a range, and still finds numbers in names', () => {
    const s = sound('Loop.wav', { bpm: 120 });
    for (const q of ['120', '120 bpm', '120bpm', '119', '110-130', '130 - 110', '110 to 130', 'loop 120']) expect(finds(q, s), q).toBe(true);
    for (const q of ['100', '121-140', '12']) expect(finds(q, s), q).toBe(false);
    expect(finds('808', sound('Kick 808.wav'))).toBe(true);
  });
  it('finds a key however it is written, and does not take a word for one', () => {
    const s = sound('Loop.wav', { key: { tonic: 9, mode: 'minor' } }), b = sound('Loop.wav', { key: { tonic: 10, mode: 'major' } });
    for (const q of ['Am', 'a minor', 'A min', 'loop am']) expect(finds(q, s), q).toBe(true);
    for (const q of ['C major', 'a major', 'Bbm']) expect(finds(q, s), q).toBe(false);
    for (const q of ['Bb', 'A#', 'b♭ major', 'Bbmaj']) expect(finds(q, b), q).toBe(true);
    expect(parseSearch('a bass')).toEqual([{ word: 'a' }, { word: 'bass' }]);
  });
  it('finds the starter library by kind, style, tempo and the key it will have', () => {
    const names = (q: string) => STARTER.filter((l) => matches(parseSearch(q), starterFacts(l, { tonic: 9, mode: 'minor' }))).map((l) => l.id);
    expect(names('house bass')).toContain('b-house');
    expect(names('drums 120-126')).toEqual(expect.arrayContaining(['d-rock', 'd-house']));
    expect(names('am')).toContain('c-lofi');
    expect(names('c major bass')).toEqual([]);
  });
});

describe('what fits the song', () => {
  const song = { bpm: 120, key: C };
  it('goes by tempo, at half and double too, and by related keys', () => {
    expect(fitsSong(sound('a', { bpm: 124 }), song)).toBe(true);
    expect(fitsSong(sound('a', { bpm: 62 }), song)).toBe(true);
    expect(fitsSong(sound('a', { bpm: 96 }), song)).toBe(false);
    expect(fitsSong(sound('a'), song)).toBe(false);
    expect(fitsSong(sound('a', { bpm: 120, key: { tonic: 9, mode: 'minor' } }), song)).toBe(true);
    expect(fitsSong(sound('a', { bpm: 120, key: { tonic: 7, mode: 'major' } }), song)).toBe(true);
    expect(fitsSong(sound('a', { bpm: 120, key: { tonic: 6, mode: 'major' }, category: 'Loops' }), song)).toBe(false);
    expect(fitsSong(sound('a', { bpm: 120, key: { tonic: 6, mode: 'major' }, category: 'Beats' }), song)).toBe(true);
  });
  it('leaves something of the starter library at every usual tempo', () => {
    for (let bpm = 60; bpm <= 180; bpm += 5) expect(STARTER.filter((l) => starterFits(l, bpm)).length, `${bpm}`).toBeGreaterThan(4);
  });
});
