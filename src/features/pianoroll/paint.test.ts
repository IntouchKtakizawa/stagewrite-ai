import { expect, test } from 'vitest';
import { COMMON_TIME } from '../../music/timing';
import { indexNotes } from './geometry';
import { describeNote } from './names';
import { contrast, paintGrid, rgb, shades, type Scene, type Theme } from './paint';

test('the name on a note is readable at every loudness, on every track, in both themes', async () => {
  // Read from disk, because vitest replaces imported style sheets with nothing. The name is a variable so that
  // Node's types stay out of the app.
  const module: string = 'node:fs';
  const fs = await import(/* @vite-ignore */ module) as { readFileSync: (path: string, encoding: string) => string };
  const css = fs.readFileSync('src/styles/tokens.css', 'utf8');
  // The light theme comes first in the file, then the dark one.
  const both = (name: string) => [...css.matchAll(new RegExp(`--${name}: (#[0-9a-f]{6})`, 'g'))].map((m) => m[1]);
  for (const theme of [0, 1]) {
    const t = { paper: both('paper')[theme], text: both('text')[theme] };
    for (let track = 0; track < 8; track++) {
      for (const { fill, ink } of shades(both(`track-${track}`)[theme], t)) {
        expect(contrast(fill.match(/\d+/g)!.map(Number), rgb(ink)), `theme ${theme} track ${track}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(rgb(both('accent')[theme]), rgb(both('accent-ink')[theme]))).toBeGreaterThanOrEqual(4.5);
  }
});

const FOUR = COMMON_TIME;
const note = (id: string, more = {}) => ({ id, pitch: 60, start: 0, dur: 480, vel: 90, ...more });

test('a note that says how it is played has a mark, and the others cost nothing more', () => {
  const marks = (notes: ReturnType<typeof note>[]) => {
    let closed = 0;
    const ctx = new Proxy({}, { get: (_, k) => (k === 'closePath' ? () => { closed++; } : k === 'measureText' ? () => ({ width: 10 }) : () => {}), set: () => true }) as CanvasRenderingContext2D;
    const c = '#336699', theme = new Proxy({ dark: false }, { get: (_, k) => (k === 'dark' ? false : k === 'tracks' ? [c] : c) }) as unknown as Theme;
    const scene: Scene = { view: { x: 0, y: (127 - 66) * 16, ppt: 0.1, row: 16, w: 800, h: 200 }, theme, notes: indexNotes(notes), selected: new Set(), ghosts: [], colour: c, ts: FOUR, bar: 1920, beat: 480, grid: 120, length: 7680, content: 7680, scale: null, flats: false, chords: [], firstBar: 1, loop: null, marquee: null, lit: new Set(), hover: null };
    paintGrid(ctx, scene);
    return closed;
  };
  expect(marks([note('a'), note('b', { start: 960 })])).toBe(0);
  expect(marks([note('a', { art: 'staccato' }), note('b', { start: 960 }), note('c', { start: 1920, human: 0.5 })])).toBe(2);
});

test('the spoken name of a note says how it is played', () => {
  const name = (more: object) => describeNote(note('a', more), FOUR, false);
  expect(name({})).toMatch(/velocity 90$/);
  expect(name({ art: 'mute', stroke: 'up', human: 0.5 })).toMatch(/velocity 90, muted, up stroke, human touch 50%$/);
});
