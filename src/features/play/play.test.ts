import { describe, expect, it } from 'vitest';
import type { Chord } from '../../music/theory';
import { emptyProject, emptySection } from '../../state/project';
import { bassOf, Fingers, padLayout, pianoLayout, pianoRows, scaleLayout, scaleRows, songChords, velocityAt, voiced } from './play';

const heard = () => { const log: string[] = []; return { log, fingers: new Fingers({ press: (p, v) => log.push(`+${p}@${v}`), lift: (p) => log.push(`-${p}`) }) }; };
const chord = (root: number, quality: Chord['quality'] = '', bass?: number): Chord => ({ id: `${root}${quality}${bass ?? ''}${Math.random()}`, root, quality, beats: 4, ...(bass === undefined ? {} : { bass }) });

describe('fingers', () => {
  it('ends a note that two of them hold only when the last lets go', () => {
    const { log, fingers } = heard();
    fingers.hold(1, [60, 64, 67], 90, 0);
    fingers.hold(2, [64, 67, 71], 80, 1);
    log.length = 0;
    fingers.release(1, 2);
    expect(log).toEqual(['-60']);
    fingers.release(2, 3);
    expect(log).toEqual(['-60', '-64', '-67', '-71']);
  });
  it('slides from one note to the next, and forgets a finger that it never saw', () => {
    const { log, fingers } = heard();
    fingers.hold(1, [60], 90, 0);
    fingers.hold(1, [62], 90, 1);
    fingers.release(9, 2);
    expect(log).toEqual(['+60@90', '-60', '+62@90']);
    expect([fingers.has(1), fingers.has(9)]).toEqual([true, false]);
  });
});

it('plays softer at the top of a key and louder at its foot', () => {
  expect([velocityAt(-1), velocityAt(0), velocityAt(0.5), velocityAt(1), velocityAt(2)]).toEqual([40, 40, 80, 120, 120]);
});

describe('what lies where', () => {
  it('keeps the keys of a scale at least 44 pixels wide', () => {
    for (const w of [328, 344, 374, 804, 1164]) for (const { columns } of [scaleLayout(w, 300), pianoLayout(w, 300)]) expect(w / columns).toBeGreaterThanOrEqual(44);
  });
  it('writes the notes of the key, an octave higher in each row', () => {
    expect(scaleRows({ tonic: 9, mode: 'minor' }, 3, { columns: 8, rows: 2 })).toEqual([[69, 71, 72, 74, 76, 77, 79, 81], [57, 59, 60, 62, 64, 65, 67, 69]]);
    expect(scaleRows({ tonic: 0, mode: 'major' }, 4, { columns: 15, rows: 1 })[0].at(-1)).toBe(84);
    expect(Math.max(...scaleRows({ tonic: 11, mode: 'major' }, 8, { columns: 8, rows: 1 })[0])).toBeLessThan(128);
  });
  it('draws whole rows of a piano', () => {
    const [high, low] = pianoRows(3, { columns: 8, rows: 2 });
    expect([low[0], low.at(-1), low.length, high[0]]).toEqual([48, 60, 13, 60]);
    expect(pianoRows(3, { columns: 22, rows: 1 })[0].at(-1)).toBe(84);
  });
  it('fits pads into the room there is, and puts the rest on another page', () => {
    expect(padLayout(16, 380, 400, { width: 76, height: 60 })).toEqual({ columns: 4, perPage: 24 });
    expect(padLayout(16, 1160, 200, { width: 76, height: 60 }).columns).toBe(8);
    const small = padLayout(40, 344, 200, { width: 76, height: 60 });
    expect(small).toEqual({ columns: 4, perPage: 12 });
  });
});

describe('chords to play along with', () => {
  const p = { ...emptyProject(), sections: [{ ...emptySection('Verse', 4), id: 'v', chords: [chord(0), chord(9, 'm'), chord(0), chord(0, '', 4)] }, { ...emptySection('Break', 4), id: 'b' }, { ...emptySection('Chorus', 4), id: 'c', chords: [chord(5)] }] };
  const names = (id: string) => songChords(p, id)?.map((c) => `${c.root}${c.quality}${c.bass === undefined ? '' : `/${c.bass}`}`);
  it('are those of the open section, each of them once and in their order', () => { expect(names('v')).toEqual(['0', '9m', '0/4']); });
  it('are those of the song where a section has none, and nothing where the song has none', () => {
    expect(names('b')).toEqual(['0', '9m', '0/4', '5']);
    expect(songChords(emptyProject(), 'x')).toBeNull();
  });
  it('are led from one to the next', () => {
    const [c, f] = voiced([chord(0), chord(5)], 'piano');
    expect(new Set(f.notes.map((n) => n % 12))).toEqual(new Set([5, 9, 0]));
    expect(Math.abs(Math.min(...f.notes) - Math.min(...c.notes))).toBeLessThanOrEqual(4);
  });
  it('have the note after the slash as their bass', () => { expect([bassOf(chord(9, 'm')), bassOf(chord(0, '', 4))]).toEqual([45, 40]); });
});
