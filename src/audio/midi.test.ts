import { describe, expect, it } from 'vitest';
import { buildMidi } from './midi';
import { DRUM_PRESETS } from './presets';
import type { Chord } from '../music/theory';

const c = (root: number, beats = 4): Chord => ({ id: String(root), root, quality: '', beats });

describe('buildMidi', () => {
  it('writes a format-1 file with one track per part', () => {
    const bytes = buildMidi([{ chord: c(0), sectionIndex: 0, chordIndex: 0, startBeat: 0 }], 120, DRUM_PRESETS.pop.pattern);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('MThd');
    expect(bytes[9]).toBe(1); // format 1
    expect(bytes[11]).toBe(4); // tempo, chords, bass, drums
  });

  it('does not write drum notes past the end of the song', () => {
    // 6 beats long: the second bar is only half used, so drums must stop at beat 6.
    const events = [{ chord: c(0, 4), sectionIndex: 0, chordIndex: 0, startBeat: 0 }, { chord: c(7, 2), sectionIndex: 0, chordIndex: 1, startBeat: 4 }];
    const bytes = buildMidi(events, 100, DRUM_PRESETS.four.pattern);
    // Walk the last track (drums) and sum delta times.
    let off = 14;
    let lastTrackStart = 0, lastTrackLen = 0;
    while (off < bytes.length) {
      const len = (bytes[off + 4] << 24) | (bytes[off + 5] << 16) | (bytes[off + 6] << 8) | bytes[off + 7];
      lastTrackStart = off + 8; lastTrackLen = len; off += 8 + len;
    }
    let i = lastTrackStart, tick = 0, maxTick = 0;
    const end = lastTrackStart + lastTrackLen;
    const vlq = () => { let v = 0, b; do { b = bytes[i++]; v = (v << 7) | (b & 0x7f); } while (b & 0x80); return v; };
    while (i < end) {
      tick += vlq();
      const status = bytes[i];
      if (status === 0xff) { const len = bytes[i + 2]; i += 3 + len; continue; }
      i += 3;
      maxTick = Math.max(maxTick, tick);
    }
    expect(maxTick).toBeLessThanOrEqual(6 * 480);
  });
});
