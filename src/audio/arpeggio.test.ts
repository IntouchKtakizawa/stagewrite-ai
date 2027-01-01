import { describe, expect, it } from 'vitest';
import { makeNote } from '../music/notes';
import { PPQ } from '../music/timing';
import type { Arp } from '../state/schema';
import { arpeggiate } from './arpeggio';

const chord = [60, 64, 67].map((p) => makeNote({ pitch: p, start: 0, dur: 2 * PPQ, vel: 90 }));
const arp = (over: Partial<Arp> = {}): Arp => ({ order: 'up', rate: PPQ / 2, octaves: 1, gate: 0.5, ...over });
const pitches = (a: Arp, notes = chord, length = 4 * PPQ) => arpeggiate(notes, a, length).map((n) => n.pitch);

describe('the arpeggiator', () => {
  it('goes through the held notes in each order', () => {
    expect(pitches(arp())).toEqual([60, 64, 67, 60]);
    expect(pitches(arp({ order: 'down' }))).toEqual([67, 64, 60, 67]);
    expect(pitches(arp({ order: 'updown', rate: PPQ / 4 }))).toEqual([60, 64, 67, 64, 60, 64, 67, 64]);
    expect(pitches(arp({ order: 'played' }), [chord[2], chord[0]])).toEqual([67, 60, 67, 60]);
    expect(pitches(arp({ octaves: 2 }))).toEqual([60, 64, 67, 72]);
  });
  it('chooses the same notes by chance every time', () => {
    const a = pitches(arp({ order: 'random', rate: PPQ / 4 }));
    expect(pitches(arp({ order: 'random', rate: PPQ / 4 }))).toEqual(a);
    expect(a.every((p) => [60, 64, 67].includes(p))).toBe(true);
  });
  it('is on the beat, as short as asked, and ends with the notes and the section', () => {
    const out = arpeggiate(chord, arp(), PPQ);
    expect(out.map((n) => [n.start, n.dur])).toEqual([[0, PPQ / 4], [PPQ / 2, PPQ / 4]]);
    expect(new Set(out.map((n) => n.id)).size).toBe(2);
  });
  it('loses no note that falls between two steps, and leaves out octaves that no key has', () => {
    expect(pitches(arp(), [makeNote({ pitch: 50, start: 130, dur: 20, vel: 90 })])).toEqual([50]);
    expect(pitches(arp({ octaves: 4 }), [makeNote({ pitch: 120, start: 0, dur: 2 * PPQ, vel: 90 })])).toEqual([120, 120, 120, 120]);
  });
  it('plays nothing for nothing', () => { expect(pitches(arp(), [])).toEqual([]); });
});
