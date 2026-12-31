// The files are read back here by a small decoder written from RFC 9639 and not from the encoder.
// tests/audio/encode.spec.ts asks the browser as well.
import { describe, expect, it } from 'vitest';
import { encodePcm } from '../wav';
import { encodeFlac } from './flac';
import { Md5 } from './md5';

const dice = (seed = 1) => () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const md5 = (b: Uint8Array) => hex(new Md5().update(b).finish());

/** Samples of a FLAC file, and what its head says. */
function decode(file: Uint8Array) {
  let at = 0;
  const get = (bits: number) => { let v = 0; for (; bits > 0; bits--, at++) v = v * 2 + ((file[at >> 3] >> (7 - (at & 7))) & 1); return v; };
  const signed = (bits: number) => { const v = get(bits); return v >= 2 ** (bits - 1) ? v - 2 ** bits : v; };
  expect(get(32)).toBe(0x664c6143);
  const head = { rate: 0, channels: 0, bits: 0, total: 0, md5: '', comments: [] as string[] };
  for (let last = 0; !last;) {
    last = get(1);
    const type = get(7), size = get(24), next = at + size * 8;
    if (type === 0) {
      at += 80;
      head.rate = get(20); head.channels = get(3) + 1; head.bits = get(5) + 1; head.total = get(36);
      head.md5 = hex(file.subarray(at / 8, at / 8 + 16));
    } else if (type === 4) {
      const b = file.slice(at / 8, at / 8 + size), v = new DataView(b.buffer);
      let i = 4 + v.getUint32(0, true);
      for (let n = v.getUint32((i += 4) - 4, true); n > 0; n--) { const l = v.getUint32(i, true); head.comments.push(new TextDecoder().decode(b.subarray(i + 4, i + 4 + l))); i += 4 + l; }
    }
    at = next;
  }
  const out = Array.from({ length: head.channels }, () => [] as number[]), kinds = new Set<string>();
  while (at < file.length * 8) {
    const from = at / 8;
    expect(get(14)).toBe(0x3ffe);
    get(2);
    const blockCode = get(4); get(4);
    const stereo = get(4); get(4);
    let ones = 0; while (get(1)) ones++;
    at += ones ? 7 - ones + (ones - 1) * 8 : 7;
    const n = blockCode === 7 ? get(16) + 1 : 4096;
    get(8);
    const x = Array.from({ length: head.channels }, (_, c) => {
      const width = head.bits + ((stereo === 8 && c === 1) || (stereo === 9 && c === 0) || (stereo === 10 && c === 1) ? 1 : 0);
      get(1); const type = get(6); get(1);
      if (type === 0) { kinds.add('constant'); return new Array<number>(n).fill(signed(width)); }
      if (type === 1) { kinds.add('verbatim'); return Array.from({ length: n }, () => signed(width)); }
      const lpc = type >= 32, order = lpc ? type - 31 : type - 8, y = Array.from({ length: order }, () => signed(width));
      kinds.add(lpc ? 'lpc' : 'fixed');
      let factors = [[], [1], [2, -1], [3, -3, 1], [4, -6, 4, -1]][order] ?? [], shift = 0;
      if (lpc) { const p = get(4) + 1; shift = signed(5); factors = Array.from({ length: order }, () => signed(p)); }
      const wide = get(2) === 1, splits = 2 ** get(4);
      for (let part = 0; part < splits; part++) {
        const k = get(wide ? 5 : 4);
        for (let i = part ? 0 : order; i < n / splits; i++) {
          let q = 0; while (!get(1)) q++;
          const u = q * 2 ** k + get(k), e = u % 2 ? -(u + 1) / 2 : u / 2;
          let sum = 0n; factors.forEach((f, j) => { sum += BigInt(f) * BigInt(y[y.length - 1 - j]); });
          y.push(e + Number(sum >> BigInt(shift)));
        }
      }
      return y;
    });
    at = Math.ceil(at / 8) * 8;
    let c = 0;
    for (let i = from; i < at / 8; i++) { c ^= file[i] << 8; for (let b = 0; b < 8; b++) c = (c & 0x8000 ? (c << 1) ^ 0x8005 : c << 1) & 0xffff; }
    expect(get(16)).toBe(c);
    if (stereo >= 8) kinds.add(['left', 'right', 'middle'][stereo - 8]);
    for (let i = 0; i < n; i++) {
      let [l, r] = [x[0][i], x[1]?.[i]];
      if (stereo === 8) r = l - r; else if (stereo === 9) l += r; else if (stereo === 10) { const m = l * 2 + (r & 1); [l, r] = [(m + r) / 2, (m - r) / 2]; }
      out[0].push(l); if (head.channels > 1) out[1].push(r);
    }
  }
  return { ...head, out, kinds };
}

const N = 4096 * 3 + 1234;
const noise = (seed: number, level = 1) => { const d = dice(seed); return Float32Array.from({ length: N }, () => (d() * 2 - 1) * level); };
const tone = (hz: number, level: number, n = N) => Float32Array.from({ length: n }, (_, i) => level * Math.sin((i * hz * 2 * Math.PI) / 48000));
const square = Float32Array.from({ length: N }, (_, i) => (i % 100 < 50 ? 1 : -1));
const SOUNDS: Record<string, Float32Array[]> = {
  silence: [new Float32Array(N), new Float32Array(N)],
  'noise at full level': [noise(1), noise(2)],
  'a tone': [tone(440, 0.5), tone(441, 0.4)],
  'one side only': [tone(300, 0.9), new Float32Array(N)],
  'both sides the same': [tone(300, 0.9), tone(300, 0.9)],
  'sides against each other at full level': [square, square.map((v) => -v)],
  'above full level': [noise(3, 1.5), tone(100, 2)],
  'a few loud clicks in near silence': [noise(4, 1e-6).map((v, i) => (i % 3000 === 7 ? 1 : v)), noise(5, 1e-6)],
  'one sample': [new Float32Array([0.5]), new Float32Array([-0.25])],
  'seventeen samples': [tone(1000, 0.7, 17), tone(900, 0.7, 17)],
  mono: [tone(220, 0.8)],
};

describe('FLAC', () => {
  for (const [name, sound] of Object.entries(SOUNDS)) for (const bits of [16, 24] as const) it(`gives back every sample of ${name} at ${bits} bits`, async () => {
    const pcm = encodePcm(sound, 0, sound[0].length, bits, dice(9), 0.9), blob = encodeFlac(sound, { rate: 48000, bits, gain: 0.9, random: dice(9) });
    const r = decode(new Uint8Array(await blob.arrayBuffer()));
    expect(r).toMatchObject({ rate: 48000, channels: sound.length, bits, total: sound[0].length, md5: md5(pcm) });
    const w = bits / 8, at = (i: number) => (w === 2 ? (pcm[i] | (pcm[i + 1] << 8)) << 16 >> 16 : (pcm[i] | (pcm[i + 1] << 8) | (pcm[i + 2] << 16)) << 8 >> 8);
    const wrong = r.out.flatMap((ch, c) => ch.filter((v, i) => v !== at((i * sound.length + c) * w)));
    expect(wrong).toEqual([]);
    expect(blob.size).toBeLessThan(pcm.length + 400);
  });

  it('uses each way of describing sound where it is the shortest', async () => {
    const kinds = async (name: string) => decode(new Uint8Array(await encodeFlac(SOUNDS[name], { rate: 44100, bits: 24 }).arrayBuffer())).kinds;
    expect([...await kinds('silence')]).toEqual(['constant']);
    expect([...await kinds('noise at full level')]).toEqual(['verbatim']);
    expect([...await kinds('a tone')]).toContain('lpc');
    expect([...await kinds('both sides the same')]).toEqual(expect.arrayContaining(['constant']));
  });

  it('makes ordinary sound clearly smaller', async () => {
    const x = noise(6, 0.01), y = tone(200, 0.3).map((v, i) => v + x[i]);
    expect((await encodeFlac([y, y.map((v) => v * 0.8)], { rate: 48000, bits: 16 })).size).toBeLessThan(N * 4 * 0.7);
  });

  it('carries title, artist and tempo in any script', async () => {
    const r = decode(new Uint8Array(await encodeFlac(SOUNDS['a tone'], { rate: 48000, bits: 16, tags: { title: '雨の歌', artist: 'Zoë', bpm: 92.5 } }).arrayBuffer()));
    expect(r.comments).toEqual(['TITLE=雨の歌', 'ARTIST=Zoë', 'BPM=92.5']);
  });
});

it('MD5 gives the results printed in RFC 1321, however the bytes are cut', () => {
  const known = {
    '': 'd41d8cd98f00b204e9800998ecf8427e', a: '0cc175b9c0f1b6a831c399e269772661', 'message digest': 'f96b697d7cb7938d525a2f31aaf161d0',
    ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789: 'd174ab98d277d9f5a5611c2c9f419d9f',
    [('1234567890').repeat(8)]: '57edf4a22be3c955ac49da2e2107b67a',
  };
  for (const [text, sum] of Object.entries(known)) {
    const b = new TextEncoder().encode(text), d = dice(3), m = new Md5();
    expect(md5(b)).toBe(sum);
    for (let i = 0; i < b.length;) { const next = Math.min(b.length, i + Math.floor(d() * 30)); m.update(b.subarray(i, next)); i = next; }
    expect(hex(m.finish())).toBe(sum);
  }
});
