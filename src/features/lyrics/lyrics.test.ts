import { describe, expect, it } from 'vitest';
import { blocks, changeEnd, insertHeading, matchSections, syllables, syllablesIn } from './lyrics';

describe('lyrics', () => {
  it('counts syllables in common words', () => {
    const words: [string, number][] = [['love', 1], ['walked', 1], ['wanted', 2], ['table', 2], ['roses', 2], ['changes', 2], ['tonight', 2], ['remember', 3], ['yellow', 2], ["don't", 1], ['beautiful', 3], ['time', 1], ['goodbye', 2], ['lonely', 2], ['café', 2], ['you', 1], ['wishes', 2], ['tables', 2], ['needed', 2]];
    expect(words.map(([w]) => [w, syllablesIn(w)])).toEqual(words);
  });
  it('counts lines, and says nothing where it cannot know', () => {
    expect(syllables('I walked along the river')).toBe(7);
    expect(['[Verse]', '', '  ', '...', '君を忘れない', 'ฉันรักเธอ', 'love 愛'].map(syllables)).toEqual(Array(7).fill(null));
  });
  it('cuts at headings and finds their sections, also when names repeat', () => {
    const b = blocks('intro words\n\n[Verse]\none\ntwo\n\n[verse]\nthree\n[Bridge]');
    expect(b.map((x) => [x.heading, x.lines.length])).toEqual([[null, 1], ['Verse', 2], ['verse', 1], ['Bridge', 0]]);
    const s = [{ name: 'Verse', n: 1 }, { name: 'Chorus', n: 2 }, { name: 'Verse', n: 3 }];
    expect(matchSections(b, s).map((x) => x?.n ?? null)).toEqual([null, 1, 3, null]);
  });
  it('puts a heading on its own line and loses nothing', () => {
    expect(insertHeading('', 0, 'Verse')).toEqual({ text: '[Verse]\n', caret: 8 });
    expect(insertHeading('one\ntwo', 3, 'Verse')).toEqual({ text: 'one\n\n[Verse]\ntwo', caret: 13 });
    expect(insertHeading('one two', 4, 'A').text).toBe('one \n\n[A]\ntwo');
    expect(insertHeading('one\n\n', 5, 'A').text).toBe('one\n\n[A]\n');
  });
  it('finds where a change ended', () => expect([changeEnd('ab', 'abc'), changeEnd('hello world', 'hello big world'), changeEnd('abc', '')]).toEqual([3, 9, 0]));
});
