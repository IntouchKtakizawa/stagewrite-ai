import { describe, expect, it } from 'vitest';
import { FILE_KINDS, fileName, partNames, safeName } from './fileNames';

const wav = (s: string, suffix = '') => fileName(s, FILE_KINDS.wav, suffix), size = (s: string) => new TextEncoder().encode(s).length;

describe('file names', () => {
  it('keep capitals, spaces and every script', () => {
    for (const s of ['My Song', 'Été à Paris', '夜の歌', 'เพลงที่น้ำ', 'हिन्दी गीत', 'أغنية', 'می‌خواهم', 'שיר', '👩‍👩‍👧 Family', "Don't (Live) [2] & more, #1"]) expect(wav(s)).toBe(`${s}.wav`);
  });
  it('have exactly one ending, and the right one', () => {
    for (const [from, to] of [['My Song.wav', 'My Song.wav'], ['My Song.WAV', 'My Song.wav'], ['a.wav.wav', 'a.wav'], ['a.mp3', 'a.wav'], ['a.wav.mp3', 'a.wav'], ['a.wav ', 'a.wav'], ['Mix v1.2', 'Mix v1.2.wav'], ['Mr. Blue', 'Mr. Blue.wav'], ['St. Ives', 'St. Ives.wav'], ['a...', 'a.wav'], ['.wav', 'wav.wav']]) expect(wav(from), from).toBe(to);
    expect(fileName('Tune.midi', FILE_KINDS.midi)).toBe('Tune.mid');
    for (const kind of Object.values(FILE_KINDS)) { const once = fileName('My Song', kind); expect([once, fileName(once, kind)]).toEqual([`My Song${kind.extension}`, `My Song${kind.extension}`]); }
  });
  it('hold nothing that a disk refuses or that deceives the eye', () => {
    for (const [from, to] of [['A/B', 'A-B'], ['Song: Part 2', 'Song - Part 2'], ['../x', 'x'], ['C:\\x', 'C-x'], ['What?', 'What'], ['"x" <y> *z*|', 'x y z'], ['a\u0000b\nc\td', 'ab c d'], ['gpj\u202e3pm.exe', 'gpj3pm.exe'], ['\ud800x', 'x'], ['  ', 'Song'], ['???', 'Song'], ['.hidden', 'hidden'], ['e\u0301', '\u00e9']]) expect(wav(from), JSON.stringify(from)).toBe(`${to}.wav`);
    for (const s of ['CON', 'nul', 'Com1', 'LPT9', 'aux.x', 'con ']) expect(wav(s)).toMatch(/^_/);
    expect([wav('Console'), wav('Com10'), wav('con', ' (Vocals)')]).toEqual(['Console.wav', 'Com10.wav', '_con (Vocals).wav']);
  });
  it('are cut between letters, and keep what they are of the song', () => {
    for (const letter of ['a', '夜', 'ที่', '👩‍👩‍👧', 'नि']) {
      const name = wav(letter.repeat(200), ' (Vocals)'), stem = name.slice(0, -' (Vocals).wav'.length);
      expect(size(name)).toBeLessThanOrEqual(180);
      expect(name.endsWith(' (Vocals).wav')).toBe(true);
      expect(stem).toBe(letter.repeat(stem.length / letter.length));
      expect(wav(name)).toBe(name);
    }
  });
  it('say what the file is', () => {
    expect([wav('My Song.mp3', ' (Vocals)'), fileName('My Song', FILE_KINDS.zip, ' - Stems')]).toEqual(['My Song (Vocals).wav', 'My Song - Stems.zip']);
    expect(partNames([{ name: 'เสียงร้อง' }, { name: 'A/B.wav' }, { name: '??' }], 'My/Song', FILE_KINDS.flac)).toEqual(['01 My-Song - เสียงร้อง.flac', '02 My-Song - A-B.flac', '03 My-Song - Part.flac']);
    const long = partNames([{ name: 'x'.repeat(300) }, { name: 'x'.repeat(300) }], 'y'.repeat(300), FILE_KINDS.wav);
    expect([new Set(long).size, Math.max(...long.map(size)) <= 180]).toEqual([2, true]);
  });
  it('are fit for folders too', () => { expect(safeName('a/b. ')).toBe('a-b'); });
});
