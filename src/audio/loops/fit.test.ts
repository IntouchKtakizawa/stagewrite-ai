import { describe, expect, it } from 'vitest';
import { TempoMap } from '../../music/tempo';
import { drift, fitTo, keyShift, nextStart, related } from './fit';

const C = { tonic: 0, mode: 'major' } as const, Am = { tonic: 9, mode: 'minor' } as const, D = { tonic: 2, mode: 'major' } as const;
describe('fitting a sound to the song', () => {
  it('stretches to the tempo and finds how many beats go round', () => {
    expect(fitTo({ seconds: 4.8, bpm: 100, key: null }, { bpm: 120, key: C })).toEqual({ stretch: 100 / 120, pitch: 0, beats: 8, from: 100 });
    expect(fitTo({ seconds: 4, bpm: 120, key: C }, { bpm: 120, key: Am })).toEqual({ stretch: 1, pitch: 0, beats: 8, from: 120 });
  });
  it('counts a sound at half or double its tempo when that is nearer', () => {
    expect(fitTo({ seconds: 8, bpm: 60, key: null }, { bpm: 125, key: C })).toMatchObject({ stretch: 120 / 125, beats: 16, from: 120 });
  });
  it('does not go round what is no whole number of beats', () => {
    expect(fitTo({ seconds: 4.4, bpm: 100, key: null }, { bpm: 100, key: C })!.beats).toBeNull();
  });
  it('moves by three semitones at most, and not at all between keys with the same notes', () => {
    expect(fitTo({ seconds: 4, bpm: 120, key: C }, { bpm: 120, key: D })!.pitch).toBe(2);
    expect(fitTo({ seconds: 4, bpm: 120, key: { tonic: 4, mode: 'major' } }, { bpm: 120, key: D })!.pitch).toBe(-2);
    expect(fitTo({ seconds: 4, bpm: 120, key: { tonic: 7, mode: 'major' } }, { bpm: 120, key: D })!.pitch).toBe(0);
    expect(keyShift(Am, C)).toBe(0);
    expect(keyShift({ tonic: 2, mode: 'dorian' }, C)).toBe(0);
    expect(related(C, { tonic: 7, mode: 'major' })).toBe(true);
    expect(related(C, D)).toBe(false);
  });
});

describe('coming in on the bar', () => {
  const metres = [{ tick: 0, ts: { num: 4, den: 4 } as const, bar: 0 }], tempo = new TempoMap(120), anchors = [{ time: 10, tick: 0, tempo }];
  it('waits for the next bar', () => {
    // A bar lasts two seconds.
    expect(nextStart({ anchors, metres, round: null }, 11)).toEqual({ time: 12, tick: 1920 });
    expect(nextStart({ anchors, metres, round: null }, 12)).toEqual({ time: 12, tick: 1920 });
    expect(nextStart({ anchors, metres, round: null }, 9.5)).toEqual({ time: 10, tick: 0 });
  });
  it('comes in where the loop turns round', () => {
    expect(nextStart({ anchors, metres, round: { start: 480, end: 1440 } }, 11)).toEqual({ time: 11.5, tick: 480 });
    expect(nextStart({ anchors: [...anchors, { time: 11.5, tick: 480, tempo }], metres, round: { start: 480, end: 3840 } }, 12)).toEqual({ time: 13, tick: 1920 });
  });
  it('notices when the song has jumped', () => {
    const start = { time: 12, tick: 1920 };
    expect(drift(start, 4, 120, 13, 2880)).toBeCloseTo(0);
    expect(drift(start, 4, 120, 17, 2880 + 1920 * 2)).toBeCloseTo(0);
    expect(drift(start, 4, 120, 13, 2400)).toBeCloseTo(480);
  });
});
