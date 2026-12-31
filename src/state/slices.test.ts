import { describe, expect, it } from 'vitest';
import { parsePatch, type PadsPatch } from './daw';
import { addMarker, attackSlices, bankNotes, banksOf, beatSlices, dropPad, equalSlices, freeNote, markersOf, MAX_PADS, moveMarker, newPad, padsFromSlices, putPad, removeMarker, renderSlice, slicesFromCuts, withPad } from './slices';

const SOUND = 'asset:abc' as const;
const four = () => padsFromSlices(SOUND, 'Loop', equalSlices(4)).patch;
const cuts = (p: PadsPatch) => markersOf(p, SOUND).map((m) => +m.at.toFixed(4));

describe('ways to cut', () => {
  it('cuts equal parts that meet exactly', () => {
    for (const n of [4, 8, 16, 32]) { const s = equalSlices(n); expect(s).toHaveLength(n); expect(s[0].start).toBe(0); expect(s.at(-1)!.end).toBe(1); s.slice(1).forEach((x, i) => expect(x.start).toBe(s[i].end)); }
  });
  it('cuts at beats from the first beat', () => {
    const s = beatSlices(4.1, 120, 0.1, 1);
    expect(s).toHaveLength(8); expect(s[0].start * 4.1).toBeCloseTo(0.1); expect(s[1].start * 4.1).toBeCloseTo(0.6); expect(s[7].end).toBe(1);
    expect(beatSlices(4, 120, 0, 0.5)).toHaveLength(16); expect(beatSlices(4, 120, 0, 4)).toHaveLength(2);
    expect(beatSlices(4.02, 120, 0, 1)).toHaveLength(8);
    expect(beatSlices(0, 120, 0, 1)).toEqual([]); expect(beatSlices(4, 0, 0, 1)).toEqual([]);
  });
  it('cuts at attacks and leaves out what comes before the first', () => {
    expect(attackSlices([{ at: 0.1 }, { at: 0.5 }])).toEqual([{ start: 0.1, end: 0.5 }, { start: 0.5, end: 1 }]);
    expect(attackSlices([])).toEqual([]);
  });
  it('leaves out cuts that are too close together or outside', () => expect(slicesFromCuts([0.5, 0.2, 0.21, 0.99, 1.4, -1], { least: 0.05 })).toEqual([{ start: 0, end: 0.2 }, { start: 0.2, end: 0.5 }, { start: 0.5, end: 1 }]));
});

describe('pads', () => {
  it('maps from note 36 up and says what did not fit', () => {
    const { patch, left } = padsFromSlices(SOUND, 'Loop', equalSlices(100));
    expect(patch.pads).toHaveLength(MAX_PADS); expect(left).toBe(100 - MAX_PADS); expect(patch.pads[0].note).toBe(36); expect(patch.pads.at(-1)!.note).toBe(127); expect(freeNote(patch)).toBeNull();
    expect(four().pads.map((p) => p.note)).toEqual([36, 37, 38, 39]);
  });
  it('is read back by the song format as it was written', () => { const p = padsFromSlices(SOUND, 'Loop', equalSlices(32)).patch; expect(parsePatch(JSON.parse(JSON.stringify(p)))).toEqual(p); });
  it('has banks of sixteen, and one for pads below the first', () => {
    expect(banksOf(four())).toEqual([0]); expect(banksOf(padsFromSlices(SOUND, 'x', equalSlices(17)).patch)).toEqual([0, 1]);
    expect(banksOf(putPad(four(), newPad(35, SOUND, 'Low')))).toEqual([-1, 0]);
    expect(bankNotes(0)).toEqual(Array.from({ length: 16 }, (_, i) => 36 + i)); expect(bankNotes(5).at(-1)).toBe(127); expect(bankNotes(-3)[0]).toBe(0);
  });
  it('changes, replaces and drops one pad', () => {
    expect(withPad(four(), 37, { pitch: 3 }).pads.map((p) => p.pitch)).toEqual([0, 3, 0, 0]);
    expect(putPad(four(), newPad(37, 'asset:other', 'New')).pads[1].sound).toBe('asset:other');
    expect(dropPad(four(), 37).pads.map((p) => p.note)).toEqual([36, 38, 39]);
  });
});

describe('markers', () => {
  it('moves both neighbours of a cut and stops at the next one', () => {
    const moved = moveMarker(four(), SOUND, 0.25, 0.3, 0.01);
    expect(moved.pads[0].end).toBe(0.3); expect(moved.pads[1].start).toBe(0.3);
    expect(cuts(moveMarker(four(), SOUND, 0.25, 0.9, 0.01))).toEqual([0, 0.49, 0.5, 0.75, 1]);
    expect(cuts(moveMarker(four(), SOUND, 0, 0.1, 0.01))[0]).toBe(0.1);
    expect(moveMarker(four(), SOUND, 0.33, 0.4, 0.01)).toEqual(four());
  });
  it('leaves pads with another sound alone', () => { const p = putPad(four(), newPad(40, 'asset:other', 'x', { start: 0.25, end: 0.5 })); expect(moveMarker(p, SOUND, 0.25, 0.3, 0.01).pads[4].start).toBe(0.25); });
  it('cuts a pad in two without moving any other pad to another note', () => {
    const r = addMarker(withPad(four(), 37, { pitch: 5 }), SOUND, 0.3, 0.01);
    if (typeof r === 'string') throw new Error(r);
    expect(r.note).toBe(40); expect(r.patch.pads.map((p) => p.note)).toEqual([36, 37, 38, 39, 40]);
    expect(r.patch.pads[1]).toMatchObject({ start: 0.25, end: 0.3, pitch: 5 }); expect(r.patch.pads[4]).toMatchObject({ start: 0.3, end: 0.5, pitch: 5 });
  });
  it('fills a gap, and refuses a cut on top of another or when every note is taken', () => {
    const gap = dropPad(four(), 37), r = addMarker(gap, SOUND, 0.3, 0.01);
    if (typeof r === 'string') throw new Error(r);
    expect(r.patch.pads.find((p) => p.note === r.note)).toMatchObject({ note: 37, start: 0.3, end: 0.5 });
    expect(addMarker(four(), SOUND, 0.251, 0.01)).toBe('close'); expect(addMarker(four(), SOUND, 0.25, 0)).not.toBe('full');
    expect(addMarker(padsFromSlices(SOUND, 'x', equalSlices(92)).patch, SOUND, 0.5051, 0.0001)).toBe('full');
  });
  it('joins the pads on both sides of a cut that goes', () => {
    const p = removeMarker(four(), SOUND, 0.5);
    expect(p.pads.map((x) => [x.note, x.start, x.end])).toEqual([[36, 0, 0.25], [37, 0.25, 0.75], [39, 0.75, 1]]);
    expect(removeMarker(four(), SOUND, 0).pads.map((x) => x.note)).toEqual([37, 38, 39]);
    expect(removeMarker(four(), SOUND, 1)).toEqual(four());
  });
});

describe('a piece as sound', () => {
  const pad = newPad(36, SOUND, 'x', { start: 0.25, end: 0.75 }), ramp = Float32Array.from({ length: 1000 }, (_, i) => i / 1000);
  it('is the same samples when nothing is changed', () => expect(renderSlice([ramp, ramp], 1000, { ...pad, release: 0 })).toEqual([ramp.slice(250, 750), ramp.slice(250, 750)]));
  it('plays backwards, louder, and with fades', () => {
    expect(renderSlice([ramp], 1000, { ...pad, release: 0, reverse: true })[0][0]).toBeCloseTo(0.749); 
    expect(renderSlice([ramp], 1000, { ...pad, release: 0, gain: 2 })[0][100]).toBeCloseTo(0.7);
    const f = renderSlice([new Float32Array(1000).fill(1)], 1000, { ...pad, attack: 0.1, release: 0.1 })[0];
    expect(f[0]).toBe(0); expect(f[50]).toBeCloseTo(0.5); expect(f[250]).toBe(1); expect(f[450]).toBeCloseTo(0.5);
  });
  it('is half as long an octave up, at twice the frequency', () => {
    const sine = Float32Array.from({ length: 44100 }, (_, i) => Math.sin((2 * Math.PI * 441 * i) / 44100));
    const up = renderSlice([sine], 44100, { ...pad, start: 0, end: 1, release: 0, pitch: 12 })[0];
    expect(up).toHaveLength(22050); up.forEach((v, i) => { if (i < 22000) expect(Math.abs(v - Math.sin((2 * Math.PI * 882 * i) / 44100))).toBeLessThan(0.01); });
  });
  it('is darker with a lower tone, and empty for an empty sound', () => {
    const sine = Float32Array.from({ length: 4410 }, (_, i) => Math.sin((2 * Math.PI * 8000 * i) / 44100));
    expect(Math.max(...renderSlice([sine], 44100, { ...pad, tone: 500 })[0].slice(200))).toBeLessThan(0.02);
    expect(renderSlice([new Float32Array(0)], 44100, pad)[0]).toHaveLength(0);
  });
});
