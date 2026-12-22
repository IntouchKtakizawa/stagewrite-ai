import { describe, expect, it } from 'vitest';
import { MASTER_DEFAULT, parseMaster } from './master';
import { dbLabel, dbText, dbToGain, detent, gainToDb, gainToPos, nudgeDb, panLabel, panText, posToGain } from './taper';

describe('fader taper', () => {
  it('goes from silence to unity and back without drift', () => {
    expect(posToGain(0)).toBe(0);
    expect(posToGain(1)).toBe(1);
    for (const g of [0.05, 0.3, 0.7, 0.8, 1]) expect(posToGain(gainToPos(g))).toBeCloseTo(g, 10);
  });
  it('gives the useful levels most of the travel', () => {
    expect(gainToDb(posToGain(0.5))).toBeCloseTo(-15.05, 1);
    expect(gainToPos(dbToGain(-12))).toBeGreaterThan(0.55);
  });
  it('labels levels', () => {
    expect([1, 0.8, 0.5, 0, 0.9999].map(dbLabel)).toEqual(['0.0', '-1.9', '-6.0', '-∞', '0.0']);
    expect(dbText(0)).toBe('Silent');
  });
  it('steps in decibels and stops at both ends', () => {
    expect(gainToDb(nudgeDb(dbToGain(-6), 0.5))).toBeCloseTo(-5.5);
    expect(nudgeDb(1, 3)).toBe(1);
    expect(nudgeDb(dbToGain(-59.5), -3)).toBe(0);
    expect(nudgeDb(0, 0.5)).toBeGreaterThan(0);
    expect(nudgeDb(0, -0.5)).toBe(0);
  });
});

describe('pan', () => {
  it('reads as left, centre and right', () => {
    expect([-1, 0, 0.4].map(panLabel)).toEqual(['L50', 'C', 'R20']);
    expect(panText(-0.5)).toBe('25 left');
  });
  it('has a centre detent', () => { expect([0.04, -0.03, 0.2, 3].map(detent)).toEqual([0, 0, 0.2, 1]); });
});

describe('saved master level', () => {
  it('falls back when the saved value is damaged', () => {
    expect([null, '', 'x', '0.5', '7', '0'].map(parseMaster)).toEqual([MASTER_DEFAULT, MASTER_DEFAULT, MASTER_DEFAULT, 0.5, 1, 0]);
  });
});
