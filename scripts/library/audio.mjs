// What the library is made with: decoding, finding where a note begins and what pitch it has, loops and loudness.
// Recordings are only ever read as sound. Nothing here makes sound that was not recorded.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export const RATE = 44100;
/** Decode any file to samples between -1 and 1, one array for each channel. */
export function decode(path, channels) {
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=channels,sample_rate', '-of', 'json', path], { encoding: 'utf8' })).streams[0];
  const n = Math.min(2, probe.channels);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-ac', String(n), '-af', `aresample=${RATE}:filter_size=64:phase_shift=10:cutoff=0.97`, '-f', 'f32le', '-'], { maxBuffer: 2 ** 30 });
  if (r.status !== 0) throw new Error(`${path}: ${r.stderr}`);
  const all = new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + (r.stdout.length & ~3)));
  const out = Array.from({ length: n }, (_, c) => { const x = new Float32Array(Math.floor(all.length / n)); for (let i = 0; i < x.length; i++) x[i] = all[i * n + c]; return x; });
  // Two microphones far apart must not be added up: one of them is taken as it is.
  if (n === 2 && (channels === 'left' || channels === 'right')) return [out[channels === 'left' ? 0 : 1]];
  // Both sides the same is one side.
  if (n === 2 && (channels === 1 || alike(out[0], out[1]))) { const m = new Float32Array(out[0].length); for (let i = 0; i < m.length; i++) m[i] = (out[0][i] + out[1][i]) / 2; return [m]; }
  return out;
}
const alike = (a, b) => { let d = 0, s = 0; for (let i = 0; i < a.length; i++) { d += (a[i] - b[i]) ** 2; s += a[i] ** 2; } return d < s * 1e-6; };

export const db = (x) => 20 * Math.log10(Math.max(1e-9, x));
export const gain = (d) => 10 ** (d / 20);
export const mono = (x) => (x.length === 1 ? x[0] : x[0].map((v, i) => (v + x[1][i]) / 2));
export const peak = (x) => { let p = 0; for (const c of x) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > p) p = a; } return p; };
export const slice = (x, a, b) => x.map((c) => c.slice(Math.max(0, Math.round(a)), Math.min(c.length, Math.round(b))));

/** Loudness of short stretches, in steps of `hop` samples. */
export function envelope(m, hop = 64, size = 256) {
  const out = new Float32Array(Math.max(0, Math.floor((m.length - size) / hop)));
  for (let k = 0; k < out.length; k++) { let s = 0; for (let i = 0; i < size; i++) s += m[k * hop + i] ** 2; out[k] = Math.sqrt(s / size); }
  return out;
}

/** Cut off everything below `hz`: rumble and a direct voltage only cost loudness. */
export function highpass(x, hz) {
  const w = (2 * Math.PI * hz) / RATE, a = Math.sin(w) / Math.SQRT2, c = Math.cos(w), b0 = (1 + c) / 2 / (1 + a), b1 = -(1 + c) / (1 + a), a1 = (-2 * c) / (1 + a), a2 = (1 - a) / (1 + a);
  return x.map((ch) => { const out = new Float32Array(ch.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < ch.length; i++) { const v = ch[i], y = b0 * v + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; out[i] = y; } return out; });
}

/** Take the hiss of a quiet recording out of what rings on after the stroke: nothing above `hz` once `after` seconds have gone, over `over` seconds. The stroke keeps all it has. */
export function calm(x, hz, after = 0.12, over = 0.4) {
  if (hz > RATE * 0.4) return x;
  // Forwards and backwards, so that what is kept stays in step with what it is blended from.
  const w0 = (2 * Math.PI * hz) / RATE, a = Math.sin(w0) / Math.SQRT2, k = Math.cos(w0), b = (1 - k) / 2 / (1 + a), a1 = (-2 * k) / (1 + a), a2 = (1 - a) / (1 + a);
  const low = (c) => { const out = new Float32Array(c.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < c.length; i++) { const y = b * (c[i] + 2 * x1 + x2) - a1 * y1 - a2 * y2; x2 = x1; x1 = c[i]; y2 = y1; y1 = y; out[i] = y; } return out; }, turned = (c) => Float32Array.from(c).reverse();
  return x.map((c) => { const y = turned(low(turned(low(c)))); return c.map((v, i) => { const t = Math.min(1, Math.max(0, (i / RATE - after) / over)), w = t * t * (3 - 2 * t); return v * (1 - w) + y[i] * w; }); });
}

/**
 * First sample of a note: where it rises out of what was there before. `slow` is for bows and breath, whose
 * beginning is soft and must not be cut into. `hold` is how many samples it must have been quiet before: between
 * two swings of a low string it is quiet as well.
 */
export function onset(x, { slow = false, from = 0, hold = 0 } = {}) {
  const m = mono(x), e = envelope(m), hop = 64, start = Math.floor(from / hop);
  let top = 0, at = start;
  // The peak of the first second and a half decides, or the whole note when it grows slowly.
  for (let k = start; k < Math.min(e.length, start + Math.round(((slow ? 3 : 1.5) * RATE) / hop)); k++) if (e[k] > top) { top = e[k]; at = k; }
  const line = top * gain(slow ? -38 : -30);
  let k = at, low = 0;
  for (; k > start; k--) { if (e[k] > line) low = 0; else if (++low * hop >= hold) break; }
  k += Math.max(0, low - 1);
  return Math.max(from, k * hop - (slow ? 220 : 60));
}
/** Sample after which nothing is left but what the room does. */
export function ending(x, floorDb = -62) {
  const e = envelope(mono(x), 512, 2048), top = Math.max(...e), line = top * gain(floorDb);
  let k = e.length - 1;
  while (k > 0 && e[k] < line) k--;
  return Math.min(x[0].length, (k + 4) * 512 + 2048);
}
export function fadeEnd(x, seconds) {
  const n = Math.min(x[0].length, Math.round(seconds * RATE));
  for (const c of x) for (let i = 0; i < n; i++) { const t = i / n; c[c.length - 1 - i] *= t * t * (3 - 2 * t); }
  return x;
}
export function fadeStart(x, seconds) { const n = Math.min(x[0].length, Math.round(seconds * RATE)); for (const c of x) for (let i = 0; i < n; i++) c[i] *= i / n; return x; }

/** Hz of a key. */
export const hzOf = (midi) => 440 * 2 ** ((midi - 69) / 12);
/**
 * Semitones, with fractions, at which a stretch sounds, looked for around `expect`, with how sure that is (0..1).
 * Without `expect` the whole range of music is searched.
 */
export function pitchOf(m, from, seconds, expect, width = 1.5, periods = 24) {
  const lo = expect === undefined ? 22 : expect - width, hi = expect === undefined ? 100 : expect + width;
  const longest = Math.ceil(RATE / hzOf(lo)), n = Math.min(Math.round(seconds * RATE), m.length - from - Math.max(longest * 4, expect === undefined ? 0 : Math.ceil(RATE / 36)) - 2);
  if (n < longest * 2) return { midi: expect ?? 0, sure: 0 };
  const score = (lag) => { let ab = 0, aa = 0, bb = 0; const step = n > 20000 ? 2 : 1; for (let i = 0; i < n; i += step) { const a = m[from + i], b = m[from + i + lag]; ab += a * b; aa += a * a; bb += b * b; } return ab / Math.sqrt(aa * bb + 1e-20); };
  const s = [], look = (a, b) => { let best = -1, at = a; for (let lag = a; lag <= b; lag++) { const v = s[lag] ??= score(lag); if (v > best) { best = v; at = lag; } } return [at, best]; };
  const fine = (at) => { const a = s[at - 1] ?? score(at - 1), b = s[at], c = s[at + 1] ?? score(at + 1), d = a - 2 * b + c; return at + (d ? Math.max(-1, Math.min(1, (0.5 * (a - c)) / d)) : 0); };
  let [at, best] = look(Math.max(2, Math.floor(RATE / hzOf(hi))), Math.ceil(RATE / hzOf(lo)));
  // Twice the period fits as well as the period itself: the shortest good one counts.
  if (expect === undefined) for (let lag = Math.max(3, Math.floor(RATE / hzOf(hi)) + 1); lag < at; lag++) if (s[lag] > best * 0.94 && s[lag] >= s[lag - 1] && s[lag] >= (s[lag + 1] ?? -1)) { at = lag; break; }
  let period = fine(at);
  // High notes are compared over several periods, or one sample would be a quarter of a semitone. The number grows
  // in steps, each within half a period of the last, because one period more or less fits as well.
  const many = expect === undefined ? 1 : Math.max(1, Math.min(24, Math.floor(RATE / 40 / period)));
  for (let times = 1; times < many;) { times = Math.min(many, times * 2); const half = Math.max(1, Math.min(period * 0.45, times * 0.35 + 1)); [at, best] = look(Math.max(2, Math.round(period * times - half)), Math.round(period * times + half)); period = fine(at) / times; }
  return { midi: 69 + 12 * Math.log2(RATE / period / 440), sure: Math.max(0, best) };
}

/** Loudness as it is heard, in dB: middle frequencies count more than low ones. Over the first part of a note, where it is judged. */
export function loudness(x, from = 0.02, seconds = 0.5) {
  const part = slice(x, from * RATE, (from + seconds) * RATE), w = highpass(highpass(part, 90), 60);
  let s = 0, n = 0;
  for (const c of w) { let y1 = 0; for (let i = 0; i < c.length; i++) { const v = c[i] + 0.55 * (c[i] - y1); y1 = c[i]; s += v * v; } n += c.length; }
  return 10 * Math.log10(s / Math.max(1, n / x.length) / x.length + 1e-12);
}

/** Notes of a recording in which many are played one after another: [from, to] in samples. */
export function splitRun(x, count, { gapDb = -34, least = 0.35 } = {}) {
  const m = mono(x), hop = 256, e = envelope(m, hop, 1024), top = Math.max(...e);
  let best = null;
  for (let line = gapDb; line >= -62; line -= 2) for (const wait of [0.05, 0.12, 0.25]) {
    const on = [], limit = top * gain(line);
    let start = -1, quiet = 0;
    for (let k = 0; k < e.length; k++) {
      if (e[k] > limit) { if (start < 0) start = k; quiet = 0; } else if (start >= 0 && ++quiet * hop > wait * RATE) { if ((k - quiet - start) * hop > least * RATE) on.push([start * hop, (k - quiet) * hop]); start = -1; quiet = 0; }
    }
    if (start >= 0 && (e.length - start) * hop > least * RATE) on.push([start * hop, e.length * hop]);
    if (on.length === count) return on.map(([a], i) => [Math.max(0, a - 1200), i + 1 < on.length ? on[i + 1][0] - 1400 : m.length]);
    if (!best || Math.abs(on.length - count) < Math.abs(best.length - count)) best = on;
  }
  throw new Error(`Found ${best?.length} notes where ${count} were expected.`);
}

/**
 * Notes of a run on bars or bells, which ring into each other, so that no silence parts them. Each blow is a
 * sudden rise, and the one that belongs to key `lo + i` is where the pitch of that key comes in, all in their order.
 */
export function splitStruck(x, lo, count, { apart = 0.45, sharp = 0.12 } = {}) {
  const m = mono(x), hop = 220, hp = highpass([m], 500)[0], e = envelope(hp, hop, 441), rise = [];
  for (let k = 4; k < e.length - 2; k++) rise.push([k, e[k] / (Math.max(e[k - 3], e[k - 4]) + 1e-6)]);
  const blows = rise.filter(([, r], i) => r > 1.35 && rise.slice(Math.max(0, i - 8), i + 9).every(([, q]) => q <= r)).map(([k]) => k * hop);
  const size = (i) => Math.round(Math.min(0.7, Math.max(0.02, 1 / (hzOf(lo + i) * 0.022))) * RATE);
  /** How strongly the pitch of a key sounds from `at` on. */
  const strength = (i, at) => {
    const n = size(i), w = (2 * Math.PI * hzOf(lo + i + sharp)) / RATE;
    if (at < 0 || at + n > m.length) return 1e-9;
    let re = 0, im = 0;
    for (let j = 0; j < n; j++) { const v = m[at + j] * (0.5 - 0.5 * Math.cos((2 * Math.PI * j) / n)); re += v * Math.cos(w * j); im += v * Math.sin(w * j); }
    return Math.hypot(re, im) / n + 1e-9;
  };
  const after = Array.from({ length: count + 2 }, (_, i) => blows.map((b) => strength(i - 1, b + 300)));
  const score = (i, c) => { const a = after[i + 1][c], top = Math.max(...after[i + 1]); return Math.min(24, db(a / strength(i, blows[c] - size(i) - 300))) + Math.max(-30, db(a / top)) + Math.max(-12, Math.min(12, db(a / Math.max(after[i][c], after[i + 2][c])))); };
  // The best row of blows, one for each key, by what the best row up to there scores.
  let row = blows.map((_, c) => score(0, c)); const from = [];
  for (let i = 1; i < count; i++) {
    const back = [];
    row = blows.map((b, c) => { let best = -1e9, at = -1; for (let d = 0; d < c && blows[d] < b - apart * RATE; d++) if (row[d] > best) { best = row[d]; at = d; } back[c] = at; return best + score(i, c); });
    from.push(back);
  }
  let c = row.indexOf(Math.max(...row)); const at = [c];
  for (let i = count - 2; i >= 0; i--) at.unshift(c = from[i][c]);
  if (at.some((k) => k === undefined || k < 0)) throw new Error(`Found ${blows.length} blows, and no row of ${count} among them.`);
  return at.map((k, i) => [Math.max(0, blows[k] - 1500), i + 1 < count ? blows[at[i + 1]] - 900 : m.length]);
}

/**
 * Plucked notes of a recording from key `lo` to `hi`, found by where the level jumps and told apart by their pitch:
 * key to [from, to] in samples. For strings that ring into the next stroke, or strokes too soft to count by silence.
 */
export function strokesOf(x, lo, hi) {
  const hop = 441, m = highpass(x, 60)[0], d = Array.from(envelope(m, hop, 1764), db), top = Math.max(...d);
  let best = new Map();
  for (const [jump, floor, clear] of [[8, -34, 0.9], [6, -38, 0.9], [5, -44, 0.9], [5, -44, 0.7], [3.5, -48, 0.7]]) {
    const on = [], found = new Map();
    for (let k = 0; k < d.length - 8; k++) { const was = k < 3 ? top + floor - jump : Math.max(...d.slice(Math.max(0, k - 12), k - 2)); if (d[k + 4] > top + floor && d[k + 4] - was > jump && (!on.length || k - on.at(-1) > 60)) on.push(k); }
    const heard = on.map((k) => pitchOf(m, (k + 20) * hop, 0.4)), off = heard.filter((p) => p.sure > 0.9).map((p) => p.midi - Math.round(p.midi)).sort((a, b) => a - b), out = off[off.length >> 1] ?? 0;
    heard.forEach((p, i) => {
      // A soft note can be heard an octave low.
      const tone = p.midi - out < lo - 0.5 ? p.midi + 12 : p.midi, key = Math.round(tone - out), from = Math.max(0, on[i] * hop - 1500), to = i + 1 < on.length ? on[i + 1] * hop - 1400 : m.length, was = found.get(key);
      if (p.sure > clear && Math.abs(tone - out - key) < 0.35 && key >= lo && key <= hi && (!was || to - from > was[1] - was[0])) found.set(key, [from, to]);
    });
    if (found.size > best.size) best = found;
    if (best.size === hi - lo + 1) break;
  }
  return best;
}

/**
 * A stretch that can go round, blended into itself, or null when the sound changes too much for that.
 * Returns the recording up to the end of the loop, and the loop in seconds.
 */
export function makeLoop(x, { from, to, least = 0.9, fade = 0.12, period }) {
  const m = mono(x), F = Math.round(fade * RATE), a0 = Math.round(from * RATE), b1 = Math.min(m.length - 2, Math.round(to * RATE));
  if (b1 - a0 < least * RATE + F) return null;
  let best = { score: -2 };
  const starts = 24, W = Math.min(F, 6000);
  // The end is compared with the place it jumps to, over the whole stretch in which one becomes the other.
  const match = (s, e) => { let ab = 0, aa = 0, bb = 0; for (let i = -W; i < 0; i += 3) { const p = m[s + i], q = m[e + i]; ab += p * q; aa += p * p; bb += q * q; } return (ab / Math.sqrt(aa * bb + 1e-20)) - Math.abs(Math.log2((aa + 1e-12) / (bb + 1e-12))) * 0.12; };
  const step = Math.max(1, Math.round((period ?? 200) / 12));
  for (let k = 0; k < starts; k++) {
    const s = a0 + F + Math.round(((b1 - a0 - F - least * RATE) * k) / starts / 1.5);
    for (let e = Math.max(s + Math.round(least * RATE), b1 - Math.round(1.2 * RATE)); e <= b1; e += step) { const v = match(s, e) + ((e - s) / RATE) * 0.004; if (v > best.score) best = { score: v, s, e }; }
  }
  if (!best.s) return null;
  for (let e = best.e - step; e <= best.e + step; e++) if (e <= b1) { const v = match(best.s, e) + ((e - best.s) / RATE) * 0.004; if (v > best.score) best = { ...best, score: v, e }; }
  const { s, e } = best;
  let ab = 0, aa = 0, bb = 0;
  for (let i = -F; i < 0; i++) { const p = m[s + i], q = m[e + i]; ab += p * q; aa += p * p; bb += q * q; }
  const like = Math.min(1, Math.max(0, ab / Math.sqrt(aa * bb + 1e-20)));
  const out = x.map((c) => {
    const o = c.slice(0, e + 64);
    for (let i = 0; i < F; i++) { const w = (i + 1) / F, v = 1 - w; o[e - F + i] = (c[e - F + i] * v + c[s - F + i] * w) / Math.sqrt(v * v + w * w + 2 * like * v * w); }
    // A few samples past the end, for what reads between two samples.
    for (let i = 0; i < 64; i++) o[e + i] = c[s + i];
    return o;
  });
  return { x: out, loop: [s / RATE, e / RATE], like, score: best.score };
}

/** The loop a maker wrote into a WAV file, or a FLAC made from one, as [from, to] in samples. */
export function loopOf(path) {
  const b = readFileSync(path), at = b.indexOf('smpl');
  if (at < 0 || at + 64 > b.length || !b.readUInt32LE(at + 36)) return null;
  const s = b.readUInt32LE(at + 52), e = b.readUInt32LE(at + 56) + 1;
  return e - s > 16 ? [s, e] : null;
}
/**
 * A recording that its maker cut short and looped, played on for `seconds` with that loop. Each round is as much
 * softer than the last as the loop itself falls, or as the recording fell before it, so the note dies away as it began to.
 */
export function ringOn(x, [s, e], seconds) {
  const n = e - s, m = mono(x), F = Math.min(600, n >> 2, s), level = (a, b) => { let q = 0; for (let i = a; i < b; i++) q += m[i] ** 2; return Math.sqrt(q / (b - a)) + 1e-9; };
  // How it falls over its second half, for one round.
  const mid = Math.round(s * 0.5), w = Math.min(n, 2048, s - mid), g = Math.min(0.9995, Math.max(0.8, (level(e - w, e) / level(mid, mid + w)) ** (n / (e - w - mid))));
  const inside = level(s + (n >> 1), e) / level(s, s + (n >> 1)), flat = Math.max(0.5, Math.min(1, inside ** 2));
  return x.map((c) => {
    const len = Math.max(e, Math.round(seconds * RATE)), out = new Float32Array(len);
    out.set(c.subarray(0, e));
    // The loop made even, then given the fall of the note, so that no round is heard to begin.
    for (let i = e; i < len; i++) { const k = (i - e) % n, v = c[s + k] * flat ** (-k / n); out[i] = v * flat * g ** ((i - e) / n); }
    for (let i = 0; i < F; i++) { const t = i / F, a = e - F + i; out[a] = out[a] * (1 - t) + c[s - F + i] * flat * t; }
    return out;
  });
}

/**
 * 16-bit FLAC with a little noise that keeps quiet endings smooth. The noise is always the same, so a build can be
 * repeated. With fewer `bits` the last ones stay empty, which makes a noisy recording a quarter smaller: every file
 * is as loud as it can be, so 14 still leave the steps 80 dB below it, under the noise of the room it was made in.
 */
export function encodeFlac(x, path, bits = 16) {
  const step = 2 ** (16 - bits);
  const n = x[0].length, pcm = Buffer.alloc(n * x.length * 2);
  let a = 0x2f6e2b1;
  const rnd = () => { a = (Math.imul(a, 1664525) + 1013904223) | 0; return (a >>> 0) / 4294967296; };
  for (let i = 0; i < n; i++) for (let c = 0; c < x.length; c++) pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round((x[c][i] * 32767) / step + rnd() - rnd()) * step)), (i * x.length + c) * 2);
  const r = spawnSync('flac', ['-s', '-f', '-8', '-e', '--no-padding', '--no-seektable', '--force-raw-format', '--endian=little', '--sign=signed', `--channels=${x.length}`, '--bps=16', `--sample-rate=${RATE}`, '-o', path, '-'], { input: pcm, maxBuffer: 2 ** 28 });
  if (r.status !== 0) throw new Error(`flac: ${r.stderr}`);
}
