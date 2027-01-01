import { describe, expect, it } from 'vitest';
import { addInserts, addLane, addPoint, laneOf } from '../../state/mixer';
import { newInsert } from '../../audio/fx/registry';
import { newProject } from '../../state/project';
import { heightOf, linePath, targetsOf, valueAt, valueText } from './automation';

const points = (...list: [number, number, ('linear' | 'smooth' | 'hold')?][]) => ({ points: list.map(([tick, value, curve = 'linear'], i) => ({ id: String(i), tick, value, curve })) });
const all = { start: 0, end: 1000 };

describe('drawing a line', () => {
  it('runs level to both edges', () => expect(linePath(points([100, 1], [200, 0]), 'pan', 1, all, 100, 0)).toBe('M0.0 0.0L100.0 0.0L200.0 100.0H1000.0'));
  it('jumps after a point that holds', () => expect(linePath(points([0, 1, 'hold'], [200, 0]), 'pan', 1, all, 100, 0)).toContain('H200.0V100.0'));
  it('bends smooth parts', () => expect(linePath(points([0, 0, 'smooth'], [500, 1]), 'pan', 1, all, 100, 0).match(/L/g)!.length).toBeGreaterThan(50));
  it('draws only what is in view, also in the middle of a slope', () => expect(linePath(points([0, 0], [1000, 1]), 'pan', 1, { start: 250, end: 500 }, 100, 0)).toBe('M250.0 75.0L500.0 50.0'));
  it('draws nothing without points', () => expect(linePath(points(), 'pan', 1, all, 100, 0)).toBe(''));
});

it('goes from a value to a height and back', () => { for (const t of ['volume', 'pan']) for (const v of [0, 0.1, 0.5, 1]) expect(valueAt(t, heightOf(t, v))).toBeCloseTo(v); });

it('offers level, place and every control of an effect', () => {
  const p = addInserts(newProject(), 'chords', [newInsert('filter')]), ids = targetsOf(p, 'chords');
  expect(ids.slice(0, 2).map((t) => t.id)).toEqual(['volume', 'pan']);
  expect(ids.some((t) => t.id.startsWith('fx:') && t.id.endsWith(':cutoff'))).toBe(true);
  expect(targetsOf(p, 'master').some((t) => t.id === 'pan')).toBe(false);
  // A noise that was learned has no lines, its controls do.
  const noisy = targetsOf(addInserts(newProject(), 'chords', [newInsert('denoise')]), 'chords').filter((t) => t.id.startsWith('fx:')).map((t) => t.id.split(':')[2]);
  expect(noisy).toEqual(['~on', '~mix', 'reduce', 'sense', 'smooth', 'hear']);
  const target = ids.find((t) => t.id.endsWith(':cutoff'))!.id, q = addLane(p, 'chords', target), l = laneOf(q, 'chords', target)!;
  expect(valueText(q, 'chords', target, 1)).toMatch(/Hz/); expect(valueText(q, 'chords', 'volume', 1)).toBe('0.0 dB'); expect(valueText(q, 'chords', 'pan', 0)).toBe('100 left');
  expect(laneOf(addPoint(q, l.id, 960, 0.2), 'chords', target)!.points).toHaveLength(2);
});
