import { expect, it } from 'vitest';
import { wavCut } from './importAudioFiles';

/** One second of mono 16-bit sound at 1000 Hz, with what its header says about its length. */
function wav(says: number, there: number): ArrayBuffer {
  const b = new DataView(new ArrayBuffer(44 + there)), put = (at: number, s: string) => [...s].forEach((c, i) => b.setUint8(at + i, c.charCodeAt(0)));
  put(0, 'RIFF'); b.setUint32(4, 36 + says, true); put(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, 1000, true); b.setUint32(28, 2000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); put(36, 'data'); b.setUint32(40, says, true);
  return b.buffer;
}

it('sees that a WAV file ends before its header says', () => {
  expect(wavCut(wav(20000, 10000))).toEqual({ seconds: 5, of: 10 });
  expect(wavCut(wav(20000, 20000))).toBeNull();
  // Written while it was being recorded, so the length was never filled in.
  for (const n of [0, 0xffffffff]) expect(wavCut(wav(n, 10000))).toBeNull();
  for (const n of [0, 11, 12, 30]) expect(wavCut(wav(20000, 10000).slice(0, n))).toBeNull();
  expect(wavCut(new TextEncoder().encode('not a sound file at all').buffer as ArrayBuffer)).toBeNull();
});
