import { describe, expect, it } from 'vitest';
import { change, COALESCE_MS, redo, startHistory, undo } from './history';

describe('history', () => {
  it('undoes and redoes one change at a time', () => {
    let h = change(startHistory('a'), 'b', {}, 0);
    h = change(h, 'c', {}, 1);
    expect(undo(h).present).toBe('b');
    expect(undo(undo(h)).present).toBe('a');
    expect(redo(undo(h)).present).toBe('c');
  });
  it('joins changes that share a key into one step', () => {
    let h = startHistory('');
    for (const [i, t] of ['l', 'ly', 'lyr'].entries()) h = change(h, t, { key: 'lyrics' }, i * 100);
    expect(h.past).toEqual(['']);
    expect(undo(h).present).toBe('');
  });
  it('starts a new step after a pause, another key or an undo', () => {
    let h = change(startHistory(0), 1, { key: 'x' }, 0);
    h = change(h, 2, { key: 'x' }, COALESCE_MS + 1);
    h = change(h, 3, { key: 'y' }, COALESCE_MS + 2);
    expect(h.past).toEqual([0, 1, 2]);
    h = change(undo(h), 9, { key: 'y' }, COALESCE_MS + 3);
    expect(h.past).toEqual([0, 1, 2]);
  });
  it('never reverts typed text when an earlier edit is undone out of a mixed sequence', () => {
    let h = startHistory({ chord: 'C', lyrics: '' });
    h = change(h, { chord: 'F', lyrics: '' }, {}, 0);
    h = change(h, { chord: 'F', lyrics: 'hello' }, { key: 'lyrics' }, 10);
    expect(undo(h).present).toEqual({ chord: 'F', lyrics: '' });
    expect(redo(undo(h)).present.lyrics).toBe('hello');
  });
});
