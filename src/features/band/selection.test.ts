import { describe, expect, it } from 'vitest';
import { chosenAfter, extended, howOf } from './selection';

const list = ['a', 'b', 'c', 'd'];
const after = (picked: string[], lead: string | null, id: string, how: 'only' | 'toggle' | 'range') => { const r = chosenAfter(new Set(picked), lead, list, id, how); return [[...r.picked].join(''), r.lead]; };

describe('choosing several channels', () => {
  it('starts from the selected one', () => {
    expect(after([], 'a', 'c', 'toggle')).toEqual(['ac', 'c']);
    expect(after([], 'b', 'd', 'range')).toEqual(['bcd', 'b']);
    expect(after([], 'd', 'b', 'range')).toEqual(['bcd', 'd']);
    expect(after([], 'a', 'a', 'toggle')).toEqual(['a', 'a']);
    expect(after([], null, 'b', 'range')).toEqual(['', 'b']);
  });
  it('draws a range again from the same end', () => expect(after(['b', 'c', 'd'], 'b', 'a', 'range')).toEqual(['ab', 'b']));
  it('takes one out again, and always keeps a selected one that is chosen', () => {
    expect(after(['a', 'c'], 'c', 'c', 'toggle')).toEqual(['a', 'a']);
    expect(after(['a', 'c'], 'c', 'a', 'toggle')).toEqual(['c', 'c']);
    expect(after(['a'], 'a', 'a', 'toggle')).toEqual(['', 'a']);
  });
  it('grows and shrinks from the selected one with the keyboard', () => {
    expect(extended(new Set(), 'b', list, 1).join('')).toBe('bc');
    expect(extended(new Set(['b', 'c']), 'b', list, -1).join('')).toBe('b');
    expect(extended(new Set(['b']), 'b', list, -1).join('')).toBe('ab');
    expect(extended(new Set(['a', 'b']), 'a', list, -1).join('')).toBe('a');
    expect(extended(new Set(list), 'a', list, 1).join('')).toBe('abcd');
  });
  it('ends with a plain click', () => expect(after(['a', 'b'], 'a', 'b', 'only')).toEqual(['', 'b']));
  it('reads the keys', () => {
    expect(howOf({ shiftKey: true, metaKey: false, ctrlKey: false })).toBe('range');
    expect(howOf({ shiftKey: false, metaKey: true, ctrlKey: false })).toBe('toggle');
    expect(howOf({ shiftKey: false, metaKey: false, ctrlKey: false })).toBe('only');
  });
});
