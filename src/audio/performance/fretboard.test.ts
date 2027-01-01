import { describe, expect, it } from 'vitest';
import { QUALITIES, type Chord, type Quality } from '../../music/theory';
import { boardOf, fingerings, fingersOf, GUITAR_TUNINGS, holdNext, moveBetween, shapesFor, SHAPE_KINDS, spanOf, UKULELE_TUNINGS, type Board } from './fretboard';

const ALL = Object.keys(QUALITIES) as Quality[], chord = (root: number, quality: Quality, bass?: number) => ({ root, quality, bass, beats: 4 }) as Chord;
const guitar = boardOf(GUITAR_TUNINGS[0].strings), uke = boardOf(UKULELE_TUNINGS[0].strings);
const sounding = (b: Board, frets: readonly number[]) => frets.flatMap((f, i) => (f < 0 ? [] : [b.open[i] + f]));

describe('shapes of chords', () => {
  it('are known ones for the chords everybody knows', () => {
    const best = (root: number, q: Quality) => shapesFor(guitar, chord(root, q), 0)[0].frets.map((f) => (f < 0 ? 'x' : f)).join('');
    expect([best(0, ''), best(4, ''), best(9, 'm'), best(2, ''), best(4, 'm'), best(7, '')]).toEqual(['x32010', '022100', 'x02210', 'xx0232', '022000', '320003']);
    expect(shapesFor(uke, chord(0, ''), 0)[0].frets).toEqual([0, 0, 0, 3]);
  });
  it.each(SHAPE_KINDS.map((name, kind) => [name, kind] as const))('can be held for every chord in every key: %s', (_, kind) => {
    const wrong: string[] = [];
    for (const { name, strings } of GUITAR_TUNINGS) for (const capo of [0, 3]) {
      const board = boardOf(strings, capo);
      for (const q of ALL) for (let root = 0; root < 12; root++) {
        const list = shapesFor(board, chord(root, q), kind), tones = new Set([...QUALITIES[q].intervals, 7].map((i) => (root + i) % 12));
        const fine = list.length > 0 && list.every(({ frets }) => { const notes = sounding(board, frets); return fingersOf(frets) <= 4 && spanOf(frets) <= 4 && Math.min(...notes) % 12 === root && notes.every((p) => tones.has(p % 12)); });
        if (!fine) wrong.push(`${name} capo ${capo} ${root}${q}`);
      }
    }
    expect(wrong).toEqual([]);
  });
  it('have every tone that matters in standard tuning', () => {
    for (const q of ALL) for (let root = 0; root < 12; root++) for (const [board, kind] of [[guitar, 0], [guitar, 1], [guitar, 2], [uke, 0]] as const) {
      const heard = new Set(sounding(board, shapesFor(board, chord(root, q), kind)[0].frets).map((p) => p % 12));
      expect(heard.has((root + QUALITIES[q].intervals[1]) % 12), `${root}${q}`).toBe(true);
      expect(heard.size, `${root}${q}`).toBeGreaterThanOrEqual(Math.min(3, QUALITIES[q].intervals.length));
    }
  });
  it('keep a bass that is another note', () => {
    for (let bass = 0; bass < 12; bass++) for (const h of shapesFor(guitar, chord(0, '', bass), 0)) expect(Math.min(...sounding(guitar, h.frets)) % 12).toBe(bass);
  });
  it('are moved along the neck as a guitarist does', () => {
    const walk = (kind: number, l: [number, Quality][]) => { let was: readonly number[] | undefined; return l.map(([root, q]) => { was = holdNext(shapesFor(guitar, chord(root, q), kind), was)!.frets; return was.map((f) => (f < 0 ? 'x' : f)).join(''); }); };
    expect(walk(0, [[9, 'm'], [5, ''], [0, ''], [7, '']])).toEqual(['x02210', '133211', 'x32010', '320003']);
    expect(walk(1, [[9, 'm'], [5, ''], [0, ''], [7, '']]).at(-1)).toBe('355433');
    // Root and fifth lie on the low strings, side by side.
    for (const [root, q] of [[9, 'm'], [5, ''], [0, 'maj7'], [7, '7']] as [number, Quality][]) { const { frets } = shapesFor(guitar, chord(root, q), 3)[0]; expect(frets.findIndex((f) => f >= 0)).toBeLessThanOrEqual(1); expect(frets.slice(3).every((f) => f < 0) || frets[0] < 0).toBe(true); }
  });
  it('fit a ukulele in all its tunings', () => {
    for (const { strings } of UKULELE_TUNINGS) { const b = boardOf(strings, 0, 14); for (const q of ALL) for (let r = 0; r < 12; r++) { const [h] = shapesFor(b, chord(r, q), 0); expect(h && fingersOf(h.frets), `${strings} ${r}${q}`).toBeLessThanOrEqual(4); } }
  });
  it('are chosen near the hand', () => {
    const high = shapesFor(guitar, chord(9, ''), 1).find((h) => Math.min(...h.frets.filter((f) => f > 0)) >= 5)!, list = shapesFor(guitar, chord(2, ''), 1), next = holdNext(list, high.frets)!;
    for (const h of list) expect(next.cost + moveBetween(high.frets, next.frets)).toBeLessThanOrEqual(h.cost + moveBetween(high.frets, h.frets) + 1e-6);
    expect(Math.min(...next.frets.filter((f) => f > 0))).toBeGreaterThanOrEqual(4);
  });
});

describe('strings for written notes', () => {
  it('gives each note a string of its own that has it', () => {
    for (const p of [[40, 47, 52, 56, 59, 64], [48, 52, 55, 60, 64], [60, 64, 67], [45]]) for (const f of fingerings(guitar, p)) {
      expect(new Set(f.strings).size).toBe(p.length);
      f.strings.forEach((s, i) => { expect(guitar.open[s] + f.frets[i]).toBe(p[i]); });
    }
  });
  it('leaves notes without a string that the neck does not have, and never drops one', () => {
    expect(fingerings(guitar, [30])[0].strings).toEqual([-1]);
    expect(fingerings(guitar, [41, 42, 60])[0].strings.filter((s) => s < 0)).toHaveLength(1);
    expect(fingerings(uke, [60, 62, 64, 65, 67, 69])[0].strings).toHaveLength(6);
  });
  it('counts the strings of a ukulele by their sound', () => { expect(uke.rank).toEqual([2, 0, 1, 3]); });
  it('gives strings to the lowest and the highest of far too many notes, without trying every choice', () => {
    const all = Array.from({ length: 100 }, (_, i) => 20 + i), began = performance.now(), [best] = fingerings(guitar, all), held = all.filter((_, i) => best.strings[i] >= 0);
    expect(performance.now() - began).toBeLessThan(1000);
    expect(best.strings).toHaveLength(100);
    expect(held).toContain(40);
    expect(new Set(best.strings.filter((s) => s >= 0)).size).toBe(held.length);
    expect(held.length).toBeLessThanOrEqual(6);
    expect(fingerings(guitar, Array.from({ length: 40 }, () => 10))[0].strings.every((s) => s === -1)).toBe(true);
  });
});
