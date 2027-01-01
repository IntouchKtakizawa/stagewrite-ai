import { describe, expect, it } from 'vitest';
import type { Family } from '../library/types';
import { paramsFor, performed, presetsFor } from '.';
import { BEHAVIOURS } from './behaviours';
import { BAR, arrangement, type Written } from './testSong';

const FAMILIES = Object.keys(BEHAVIOURS) as Family[];
/** Chords, a line with rests, a run of off-beat sixteenths and a long note: something for every control to work on. */
const notesFor = (family: Family): Written[] => {
  const at = family === 'bass' ? 28 : 55, drum = family === 'drums', out: Written[] = [];
  for (let b = 0; b < 8; b++) {
    if (drum) for (let i = 0; i < 16; i++) { out.push({ pitch: 42, tick: b * BAR + i * 120, dur: 60, vel: 0.6 }); if (i % 8 === 4) out.push({ pitch: 38, tick: b * BAR + i * 120, dur: 60, vel: 0.8 }); if (i % 8 === 0) out.push({ pitch: 36, tick: b * BAR + i * 120, dur: 60, vel: 0.8 }); }
    else if (b < 3) for (const k of family === 'bass' ? [0] : [0, 4, 7]) for (const t of [0, 720, 1200]) out.push({ pitch: at + k, tick: b * BAR + t, dur: 420, vel: 0.5 + b / 10 });
    else if (b < 6) for (let i = 0; i < 12; i++) out.push({ pitch: at + (i * 2) % 12, tick: b * BAR + i * 120, dur: 50 + (i % 3) * 35, vel: 0.65 });
    else out.push({ pitch: at + 5, tick: b * BAR, dur: 1800, vel: 0.7 });
  }
  return out;
};
const shape = (family: Family, params: Record<string, number>) =>
  JSON.stringify(performed(arrangement(family, notesFor(family), { style: { params }, chords: [0, 5, 7, 0, 0, 5, 7, 0], bars: 8 })).notes);

describe('the controls of how an instrument is played', () => {
  it.each(FAMILIES)('%s: every shared control it offers changes what is heard', (family) => {
    const idle = paramsFor(family).filter((d) => !BEHAVIOURS[family].params.includes(d) && shape(family, { [d.id]: d.min }) === shape(family, { [d.id]: d.max })).map((d) => d.id);
    expect(idle).toEqual([]);
  });
  it.each(FAMILIES)('%s: has styles with names of their own, and none of them is over its limits', (family) => {
    const list = presetsFor(family), defs = new Map(paramsFor(family).map((d) => [d.id, d]));
    expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
    for (const x of list) for (const [k, v] of Object.entries(x.params)) { const d = defs.get(k); if (d) { expect(v, `${x.id} ${k}`).toBeGreaterThanOrEqual(d.min); expect(v, `${x.id} ${k}`).toBeLessThanOrEqual(d.max); } }
  });
});
