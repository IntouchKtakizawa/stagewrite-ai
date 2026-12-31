import { describe, expect, it } from 'vitest';
import { click, gainAt, run, SR, tone } from '../testing';
import { GRAPHIC_HZ, graphicFx, graphicResponse } from './graphicEq';

const set = (...db: number[]) => Object.fromEntries(db.map((v, i) => [`b${i + 1}`, v]));

describe('graphic EQ', () => {
  it('does nothing until it is asked to', () => {
    const x = tone(440, 0.5, 0.2);
    expect(run(graphicFx, {}, x).l).toEqual(x);
    expect(graphicResponse({}, 1000, SR)).toBe(0);
  });
  it.each([44100, 48000, 96000])('gives at every frequency what its slider says, at %i Hz', (sr) => {
    let worst = 0;
    for (const s of [set(12, 12, 12, 12, 12, 12, 12, 12, 12, 12), set(-12, -12, -12, -12, -12, -12, -12, -12, -12, -12), set(0, 0, 0, 0, 0, 9), set(12, -12, 12, -12, 12, -12, 12, -12, 12, -12), ...graphicFx.presets!.map((p) => p.params)]) {
      const heard = run(graphicFx, s, click(1, 1, sr), undefined, sr).l;
      GRAPHIC_HZ.forEach((hz, i) => { worst = Math.max(worst, Math.abs(gainAt(heard, hz, sr) - ((s as Record<string, number>)[`b${i + 1}`] ?? 0))); });
      // Between the bands as well, the curve on the screen is the one that is heard.
      for (const hz of [45, 180, 700, 2800, 11000]) expect(Math.abs(gainAt(heard, hz, sr) - graphicResponse(s, hz, sr)), `${hz}`).toBeLessThan(0.1);
    }
    expect(worst).toBeLessThan(0.3);
  });
});
