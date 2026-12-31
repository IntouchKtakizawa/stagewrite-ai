import { describe, expect, it } from 'vitest';
import type { NoteEvent } from '../../music/notes';
import {
  activePass, clampView, drawEnd, fitView, gridSteps, hitTest, indexNotes, locate, MOUSE, notesInRect, pitchToY, PPT_MAX, snapDrag, tickToX, TOUCH, xToTick, yToPitch, zoomAt, type View,
} from './geometry';

const note = (id: string, start: number, pitch: number, dur = 480): NoteEvent => ({ id, start, pitch, dur, vel: 90 });
const v: View = { x: 0, y: (127 - 72) * 16, ppt: 0.1, row: 16, w: 400, h: 300 };

describe('piano roll geometry', () => {
  it('counts the top edge of a row as that row, at any zoom and scroll', () => {
    for (const row of [6.1, 7.3, 11.7, 16, 23.9]) for (const y of [0, 0.1, 33.3, 517.7]) for (let pitch = 1; pitch < 128; pitch++) {
      const v: View = { x: 0, y, ppt: 0.1, row, w: 800, h: 400 };
      expect(yToPitch(v, pitchToY(v, pitch))).toBe(pitch);
    }
  });
  it('maps both ways', () => {
    expect(xToTick(v, tickToX(v, 960))).toBeCloseTo(960);
    expect(yToPitch(v, pitchToY(v, 60) + 1)).toBe(60);
    expect(yToPitch(v, -1e6)).toBe(127);
  });
  it('hits bodies, edges and nothing', () => {
    const ix = indexNotes([note('a', 0, 60), note('b', 480, 60)]);
    const y = pitchToY(v, 60) + 8;
    expect(hitTest(ix, v, 24, y, MOUSE)).toMatchObject({ note: { id: 'a' }, zone: 'body' });
    expect(hitTest(ix, v, 45, y, MOUSE)).toMatchObject({ note: { id: 'a' }, zone: 'end' });
    expect(hitTest(ix, v, 50, y, MOUSE)).toMatchObject({ note: { id: 'b' }, zone: 'start' });
    expect(hitTest(ix, v, 98, y, MOUSE)).toMatchObject({ note: { id: 'b' }, zone: 'end' });
    expect(hitTest(ix, v, 24, y - 16, MOUSE)).toBeNull();
    expect(hitTest(ix, v, 24, y - 16, TOUCH)).toMatchObject({ note: { id: 'a' } });
  });
  it('finds a long note that started far to the left', () => {
    const ix = indexNotes([note('long', 0, 60, 9000), ...Array.from({ length: 50 }, (_, i) => note(`n${i}`, 100 + i * 100, 70, 50))]);
    // A finger covers a short note, so all of it moves the note and its length is held beside it.
    const short = indexNotes([note('s', 480, 60, 240)]), sv = { ...v, x: 0, ppt: 0.1 }, sy = pitchToY(sv, 60) + 5;
    expect([49, 60, 71, 80, 40].map((x) => hitTest(short, sv, x, sy, TOUCH)?.zone)).toEqual(['body', 'body', 'body', 'end', 'start']);
    expect(hitTest(short, sv, 71, sy, MOUSE)?.zone).toBe('end');
    expect(hitTest(ix, { ...v, x: 500 }, 350, pitchToY(v, 60) + 5, MOUSE)?.note.id).toBe('long');
  });
  it('can always move a very short note', () => {
    const ix = indexNotes([note('a', 0, 60, 30)]);
    expect(hitTest(ix, v, 1, pitchToY(v, 60) + 8, MOUSE)?.zone).toBe('body');
  });
  it('selects by rectangle from any corner', () => {
    const ix = indexNotes([note('a', 0, 60), note('b', 480, 62), note('c', 960, 64)]);
    expect(notesInRect(ix, 1000, 470, 64, 61).map((n) => n.id)).toEqual(['b', 'c']);
    expect(notesInRect(ix, 480, 500, 59, 61)).toEqual([]);
  });
  it('zooms around the pointer and stops at the limits', () => {
    const z = zoomAt(v, 2, 1, 200, 100, 20000);
    expect(xToTick(z, 200)).toBeCloseTo(xToTick(v, 200));
    expect(zoomAt(v, 1e6, 1e6, 0, 0, 20000)).toMatchObject({ ppt: PPT_MAX, row: 44 });
    const out = zoomAt(v, 0, 0, 0, 0, 20000);
    expect(out.ppt).toBeCloseTo(400 / 20000);
    expect(out.x).toBe(0);
  });
  it('survives a pane with no size', () => {
    const z = clampView({ ...v, w: 0, h: 0 }, 0);
    for (const k of Object.values(z)) expect(Number.isFinite(k)).toBe(true);
    for (const k of Object.values(fitView({ ...v, w: 0, h: 0 }, { start: 0, end: 0, low: 60, high: 60 }, 1920))) expect(Number.isFinite(k)).toBe(true);
  });
  it('fits a span inside the view', () => {
    const z = fitView(v, { start: 1920, end: 3840, low: 60, high: 72 }, 9600);
    expect(tickToX(z, 1920)).toBeGreaterThanOrEqual(0);
    expect(tickToX(z, 3840)).toBeLessThanOrEqual(v.w);
    expect(pitchToY(z, 72)).toBeGreaterThanOrEqual(0);
    expect(pitchToY(z, 60) + z.row).toBeLessThanOrEqual(v.h);
  });
  it('thins out grid lines when zoomed out', () => {
    expect(gridSteps(0.1, 120, 480, 1920)).toEqual({ sub: 120, beat: true, bars: 1 });
    expect(gridSteps(0.01, 120, 480, 1920)).toEqual({ sub: 960, beat: false, bars: 1 });
    expect(gridSteps(0.002, 120, 480, 1920).bars).toBe(4);
  });
  it('snaps to the grid, or keeps a played offset', () => {
    const s = { grid: 120, bar: 1920 };
    expect(snapDrag(13, 13 + 2, s)).toBe(13);
    expect(snapDrag(13, 130, s)).toBe(133);
    expect(snapDrag(13, 118, s)).toBe(120);
    expect(snapDrag(13, 118, null)).toBe(118);
    expect(snapDrag(0, 1660, { grid: 480, bar: 1680 })).toBe(1680);
  });
  it('draws at least one step', () => {
    expect(drawEnd(120, 90, { grid: 120, bar: 1920 }, 30)).toBe(240);
    expect(drawEnd(1440, 1500, { grid: 480, bar: 1680 }, 30)).toBe(1680);
    expect(drawEnd(100, 90, null, 30)).toBe(130);
  });
  it('finds the playing repeat of a section', () => {
    const seg = (sectionIndex: number, pass: number, start: number) => ({ sectionIndex, sectionId: `s${sectionIndex}`, pass, start, length: 1920 });
    const segs = [seg(0, 0, 0), seg(1, 0, 1920), seg(1, 1, 3840)];
    expect(locate(segs, 1, 4000)).toMatchObject({ seg: { pass: 1 }, local: 160 });
    expect(locate(segs, 1, 100)).toBeNull();
    expect(activePass(segs, 1, 100)?.start).toBe(1920);
    expect(activePass(segs, 1, 5000)?.start).toBe(3840);
  });
});
