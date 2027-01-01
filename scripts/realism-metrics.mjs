// Measures the files that tests/realism writes, from one folder or from a folder before and one after a change:
//   node scripts/realism-metrics.mjs <before> [<after>] [--out <path without extension>]
// Prints a Markdown table, and with --out also writes it as .md beside everything that was measured as .json.
// The numbers describe the sound. They do not say whether it is good.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const dB = (x) => 20 * Math.log10(Math.max(1e-10, x));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : null; };
const share = (xs, q) => { const s = [...xs].sort((a, b) => a - b), at = (s.length - 1) * q, i = Math.floor(at); return s[i] + ((s[i + 1] ?? s[i]) - s[i]) * (at - i); };

// ---------- files ----------

/** PCM of 16, 24 or 32 bits and 32-bit floating point, as one array for each channel. */
export function readWav(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), tag = (at) => String.fromCharCode(...bytes.subarray(at, at + 4));
  if (bytes.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV file');
  let kind = 0, count = 0, rate = 0, bits = 0;
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = v.getUint32(at + 4, true), body = at + 8;
    if (tag(at) === 'fmt ') { kind = v.getUint16(body, true); count = v.getUint16(body + 2, true); rate = v.getUint32(body + 4, true); bits = v.getUint16(body + 14, true); if (kind === 0xfffe) kind = v.getUint16(body + 24, true); }
    if (tag(at) === 'data') {
      const step = bits / 8, frames = Math.floor(Math.min(size, bytes.length - body) / (step * count));
      const read = kind === 3 && bits === 32 ? (i) => v.getFloat32(i, true) : kind !== 1 ? null : bits === 16 ? (i) => v.getInt16(i, true) / 32767 : bits === 24 ? (i) => (v.getUint16(i, true) | (v.getInt8(i + 2) << 16)) / 8388607 : bits === 32 ? (i) => v.getInt32(i, true) / 2147483647 : null;
      if (!read || !count) throw new Error(`a WAV file of ${bits} bits and kind ${kind} cannot be read`);
      const channels = Array.from({ length: count }, () => new Float64Array(frames));
      for (let i = 0; i < frames; i++) for (let c = 0; c < count; c++) channels[c][i] = read(body + (i * count + c) * step);
      return { rate, bits, channels };
    }
    at = body + size + (size % 2);
  }
  throw new Error('a WAV file without sound');
}

// ---------- the whole file ----------

export const peakOf = (ch) => { let p = 0; for (const x of ch) for (const v of x) p = Math.max(p, Math.abs(v)); return p; };
const power = (ch, a, b) => { let s = 0; for (const x of ch) for (let i = a; i < b; i++) s += x[i] * x[i]; return s / Math.max(1, (b - a) * ch.length); };

/** From the first to the last sample within 60 dB of the peak, so that silence at the end does not count. */
export function activeRange(ch) {
  const floor = peakOf(ch) / 1000, n = ch[0].length, loud = (i) => ch.some((x) => Math.abs(x[i]) > floor);
  let a = 0, b = n;
  while (a < n && !loud(a)) a++;
  while (b > a && !loud(b - 1)) b--;
  return [a, b];
}
export const rmsOf = (ch) => Math.sqrt(power(ch, ...activeRange(ch)));

/** Worst mean of a channel. */
export const dcOf = (ch) => ch.reduce((w, x) => { let s = 0; for (const v of x) s += v; const m = s / Math.max(1, x.length); return Math.abs(m) > Math.abs(w) ? m : w; }, 0);

/** Samples at full scale. What a file with whole numbers lost above it can only be known from before it was written. */
export const clippedOf = (ch) => { let n = 0; for (const x of ch) for (const v of x) if (Math.abs(v) >= 0.999999) n++; return n; };

/** The two weighting filters of ITU-R BS.1770, for any sample rate. */
function weighted(x, rate) {
  const biquad = (src, [b0, b1, b2, a1, a2]) => { const out = new Float64Array(src.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < src.length; i++) { const y = b0 * src[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = src[i]; y2 = y1; y1 = y; out[i] = y; } return out; };
  const k = Math.tan((Math.PI * 1681.974450955533) / rate), q = 0.7071752369554196, vh = 10 ** (3.999843853973347 / 20), vb = vh ** 0.4996667741545416, a0 = 1 + k / q + k * k;
  const shelf = [(vh + (vb * k) / q + k * k) / a0, (2 * (k * k - vh)) / a0, (vh - (vb * k) / q + k * k) / a0, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0];
  const j = Math.tan((Math.PI * 38.13547087602444) / rate), r = 0.5003270373238773, c0 = 1 + j / r + j * j;
  return biquad(biquad(x, shelf), [1, -2, 1, (2 * (j * j - 1)) / c0, (1 - j / r + j * j) / c0]);
}
/** Integrated loudness in LUFS with both gates. Null for silence. */
export function loudnessOf(ch, rate) {
  const w = ch.map((x) => weighted(x, rate)), size = Math.round(rate * 0.4), hop = Math.round(rate * 0.1), blocks = [];
  for (let at = 0; at + size <= ch[0].length; at += hop) { let s = 0; for (const x of w) for (let i = at; i < at + size; i++) s += x[i] * x[i]; blocks.push(s / size); }
  const level = (z) => -0.691 + 10 * Math.log10(z), mean = (l) => l.reduce((a, b) => a + b, 0) / l.length, heard = blocks.filter((z) => z > 0 && level(z) > -70);
  if (!heard.length) return null;
  const gate = level(mean(heard)) - 10;
  return level(mean(heard.filter((z) => level(z) > gate)));
}

/**
 * Places where the sound jumps, in seconds. A jump bends the line one way and straight back, which a corner of an
 * envelope does not. It counts above -60 dB when it is three times as large as any within 30 ms on both sides. The
 * edges of a low saw wave come back within that time, and the noise of a stroke goes on after its first sample, so
 * neither counts.
 */
export function clicksOf(ch, rate) {
  const block = Math.max(1, Math.round(rate / 1000)), found = new Set();
  for (const x of ch) {
    const n = Math.ceil(x.length / block), top = new Float64Array(n);
    for (let i = 2; i + 1 < x.length; i++) {
      const d = x[i] - 2 * x[i - 1] + x[i - 2], e = x[i + 1] - 2 * x[i] + x[i - 1], b = Math.floor(i / block);
      if (d * e < 0) top[b] = Math.max(top[b], Math.min(Math.abs(d), Math.abs(e)));
    }
    for (let b = 0; b < n; b++) {
      if (top[b] < 0.001) continue;
      let beside = 0;
      for (let k = Math.max(0, b - 30); k <= Math.min(n - 1, b + 30); k++) if (Math.abs(k - b) > 1) beside = Math.max(beside, top[k]);
      // One break can fall on the border of two blocks.
      if (top[b] > beside * 3 && !found.has(b - 1)) found.add(b);
    }
  }
  return [...found].sort((a, b) => a - b).map((b) => (b * block) / rate);
}

// ---------- the notes ----------

/** Notes of the score that begin together, as one stroke. `key` names what is played, so that the same stroke can be found again. */
export function strokesOf(notes) {
  const by = new Map();
  for (const n of notes) { const at = Math.round(n.t * 1e5); by.set(at, [...(by.get(at) ?? []), n]); }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => ({
    t: l[0].t, off: Math.max(...l.map((n) => n.off)), vel: Math.max(...l.map((n) => n.vel)), last: Math.max(...l.map((n) => n.t + (n.delay ?? 0))),
    // The order of a strum is part of what is played.
    key: [...l].sort((a, b) => (a.delay ?? 0) - (b.delay ?? 0) || (a.key < b.key ? -1 : 1)).map((n) => n.key).join(' '),
  }));
}

/** Highest level of 2 ms within the last 12 ms, at every half a millisecond from `a` to `b` seconds. Low notes then have no gaps between their waves, and a rise is still where it is. */
function envelope(ch, rate, a, b) {
  const hop = rate / 2000, half = Math.round(rate / 1000), n = ch[0].length, out = [];
  for (let k = -24; k <= (b - a) * 2000; k++) { const at = Math.round(a * rate + k * hop), i0 = Math.max(0, at - half), i1 = Math.min(n, at + half); out.push(i1 > i0 ? Math.sqrt(power(ch, i0, i1)) : 0); }
  return out.slice(24).map((_, i) => Math.max(...out.slice(i, i + 25)));
}
/**
 * Seconds from where a note is written to where it is heard: the last moment before its highest point at which the
 * level was still less than a fifth of the way up from the lowest point before. Null when it does not rise by 3 dB.
 */
export function onsetLag(ch, rate, t, until = t + 0.15) {
  const from = Math.max(0, t - 0.03), env = envelope(ch, rate, from, Math.min(t + 0.15, until));
  let top = 0;
  for (let i = 0; i < env.length; i++) if (env[i] > env[top]) top = i;
  let low = Infinity;
  for (let i = 0; i < top; i++) low = Math.min(low, env[i]);
  if (env[top] <= 1e-5 || !(env[top] >= low * 1.41)) return null;
  const line = low + (env[top] - low) * 0.2;
  let i = top;
  while (i > 0 && env[i - 1] >= line) i--;
  return i ? from + (i - 1 + (line - env[i - 1]) / Math.max(1e-12, env[i] - env[i - 1])) / 2000 - t : null;
}

/** How alike two stretches are at the best place within `reach` samples, 1 when one is the other at some level. Looks between samples too. */
export function similarity(ch, a, b, length, reach) {
  const n = ch[0].length, r = new Float64Array(reach * 2 + 1), e = new Float64Array(reach * 2 + 1);
  let own = 0;
  for (const x of ch) {
    for (let i = 0; i < length; i++) { const v = x[a + i] ?? 0; own += v * v; }
    for (let k = -reach; k <= reach; k++) { let s = 0, q = 0; for (let i = Math.max(0, -b - k); i < length && b + k + i < n; i++) { const v = x[b + k + i]; s += (x[a + i] ?? 0) * v; q += v * v; } r[k + reach] += s; e[k + reach] += q; }
  }
  let best = 0, at = 0;
  for (let i = 0; i < r.length; i++) { const c = e[i] > 0 && own > 0 ? r[i] / Math.sqrt(own * e[i]) : 0; if (c > best) { best = c; at = i; } }
  // The product over the lags has no more treble than the sound itself, so it can be read between two samples.
  const e0 = e[at];
  for (let f = -15; f <= 15; f++) {
    const p = at + f / 16;
    if (!f || p < 8 || p > r.length - 9) continue;
    let s = 0;
    for (let i = Math.floor(p) - 7; i <= Math.floor(p) + 8; i++) { const d = p - i; s += r[i] * (Math.sin(Math.PI * d) / (Math.PI * d)) * (0.5 + 0.5 * Math.cos((Math.PI * d) / 8.5)); }
    best = Math.max(best, s / Math.sqrt(own * e0));
  }
  return Math.min(1, best);
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) for (let half = len >> 1, k = 0; k < half; k++) {
    const c = Math.cos((-2 * Math.PI * k) / len), s = Math.sin((-2 * Math.PI * k) / len);
    for (let i = k; i < n; i += len) { const j = i + half, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; }
  }
}
/** Middle of the spectrum in Hz, weighted by magnitude, from 20 Hz to 20 kHz. */
export function centroidOf(ch, rate, from, length) {
  let size = 2; while (size < length) size <<= 1;
  let top = 0, sum = 0;
  for (const x of ch) {
    const re = new Float64Array(size), im = new Float64Array(size);
    for (let i = 0; i < length; i++) re[i] = (x[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / length));
    fft(re, im);
    for (let k = 1; k < size / 2; k++) { const hz = (k * rate) / size; if (hz < 20 || hz > 20000) continue; const m = Math.hypot(re[k], im[k]); top += m * hz; sum += m; }
  }
  return sum > 1e-9 ? top / sum : null;
}

/**
 * Seconds for 60 dB, from the slope of the level between `from` and `to`. It is read from 5 dB below the highest point to
 * 35 dB below it, or as far as the sound gets, and continued. Null when that is less than 10 dB, or not falling.
 */
export function decayTime(ch, rate, from, to) {
  const step = 0.02, lv = [];
  for (let t = from; t + step <= to; t += step) lv.push(10 * Math.log10(Math.max(1e-12, power(ch, Math.round(t * rate), Math.min(ch[0].length, Math.round((t + step) * rate))))));
  if (lv.length < 3) return null;
  const top = lv.indexOf(Math.max(...lv)), pts = [];
  for (let i = top; i < lv.length && lv[i] > lv[top] - 35 && lv[i] > -90; i++) if (lv[i] <= lv[top] - 5) pts.push([i * step, lv[i]]);
  if (pts.length < 3 || Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1])) < 10) return null;
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const slope = pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
  return slope < 0 ? -60 / slope : null;
}

/** Everything that needs to know what was played. `seconds` is where the music ends and only ringing is left. */
export function scoreMetrics(ch, rate, notes) {
  const strokes = strokesOf(notes), at = (t) => Math.round(t * rate), end = ch[0].length / rate;
  const room = strokes.map((s, i) => Math.min(end, strokes[i + 1]?.t ?? end) - s.t);
  // Loudness of each stroke over its first 120 ms, or up to the next one.
  const level = strokes.map((s, i) => dB(Math.sqrt(power(ch, at(s.t), at(s.t + Math.min(0.12, room[i])))))).filter((l) => l > -90);
  // Of a strum only the first string is waited for: the others come later on purpose.
  const lags = strokes.map((s, i) => onsetLag(ch, rate, s.t, s.t + Math.min(room[i], s.last > s.t ? 0.03 : Infinity))).filter((l) => l !== null).map((l) => l * 1000), lag = median(lags);

  const alike = [], again = [], colour = new Map(), all = [];
  const before = new Map();
  strokes.forEach((s, i) => {
    const length = at(Math.min(0.15, room[i]));
    if (room[i] >= 0.08) {
      const c = centroidOf(ch, rate, at(s.t), at(Math.min(0.2, room[i])));
      if (c !== null) { all.push(c); colour.set(s.key, [...(colour.get(s.key) ?? []), { vel: s.vel, c }]); }
      // Struck much harder or softer it may well be another sound, which is not what is asked here. The last is compared
      // for itself, and the best of three shows sounds that only take turns.
      const same = (before.get(s.key) ?? []).slice(-3), like = same.filter((p) => Math.abs(p.s.vel - s.vel) <= 0.04).map((p) => ({ p, v: similarity(ch, at(p.s.t), at(s.t), Math.min(p.length, length), at(0.016)) }));
      if (like.length && like[like.length - 1].p === same[same.length - 1]) alike.push(like[like.length - 1].v);
      if (like.length > 1) again.push(Math.max(...like.map((x) => x.v)));
      before.set(s.key, [...same, { s, length }]);
    }
  });
  const turns = [...colour.values()].map((l) => [...l].sort((a, b) => a.vel - b.vel)).filter((l) => l[l.length - 1].vel - l[0].vel >= 0.2).map((l) => l[l.length - 1].c / l[0].c);
  const last = strokes[strokes.length - 1];
  return {
    strokes: strokes.length, onsetRange: level.length > 1 ? share(level, 0.95) - share(level, 0.05) : null,
    centroid: median(all), centroidTurn: median(turns), centroidPairs: turns.length,
    alike: median(alike), alikeMin: alike.length ? Math.min(...alike) : null, alikeMax: alike.length ? Math.max(...alike) : null, alikePairs: alike.length, again: median(again),
    lag, lagSpread: lags.length > 1 ? median(lags.map((l) => Math.abs(l - lag))) : null, lagWorst: lags.length > 1 ? Math.max(...lags.map((l) => Math.abs(l - lag))) : null, lagCount: lags.length,
    // The export fades its last quarter of a second, which is not a decay of the instrument.
    ring: last ? decayTime(ch, rate, last.t, Math.min(last.off, end - 0.25)) : null, release: last ? decayTime(ch, rate, last.off, end - 0.25) : null,
  };
}

export function measureFile({ rate, channels: ch }, score) {
  const peak = peakOf(ch), rms = rmsOf(ch), clicks = clicksOf(ch, rate), starts = score?.notes.map((n) => n.t + (n.delay ?? 0));
  return {
    seconds: ch[0].length / rate, peak: dB(peak), rms: dB(rms), lufs: loudnessOf(ch, rate), crest: dB(peak) - dB(rms), clicks: clicks.length,
    // A break where a note begins may be its own stroke. Anywhere else nothing explains it.
    clicksAway: starts ? clicks.filter((c) => !starts.some((t) => c > t - 0.01 && c < t + 0.012)).length : null,
    clickTimes: clicks.slice(0, 50), clipped: score?.over ?? clippedOf(ch), dc: dcOf(ch), ...(score ? scoreMetrics(ch, rate, score.notes) : {}),
  };
}

// ---------- folders and tables ----------

export function measureFolder(dir) {
  return readdirSync(dir).filter((f) => f.endsWith('.wav')).sort().map((f) => {
    const id = f.slice(0, -4), side = join(dir, `${id}.json`), score = existsSync(side) ? JSON.parse(readFileSync(side, 'utf8')) : undefined;
    return { id, family: score?.family ?? '', sound: score?.sound ?? '', made: score?.made ?? '', humanized: score?.humanized ?? null, ...measureFile(readWav(readFileSync(join(dir, f))), score) };
  });
}

const n = (d) => (x) => (x === null || x === undefined || !Number.isFinite(x) ? '-' : x.toFixed(d).replace(/^-(0\.?0*)$/, '$1'));
/** Heading, value, and how to write it. */
export const COLUMNS = [
  ['Peak dB', 'peak', n(1)], ['RMS dB', 'rms', n(1)], ['LUFS', 'lufs', n(1)], ['Crest dB', 'crest', n(1)], ['Onset range dB', 'onsetRange', n(1)], ['Centroid Hz', 'centroid', n(0)], ['Hard/soft centroid', 'centroidTurn', n(2)],
  ['Repeat similarity', 'alike', n(3)], ['Pairs', 'alikePairs', n(0)], ['Best of three', 'again', n(3)], ['Lag ms', 'lag', n(1)], ['Lag spread ms', 'lagSpread', n(1)], ['Ring T60 s', 'ring', n(2)], ['Release T60 s', 'release', n(2)],
  ['Clicks', 'clicks', n(0)], ['Away from notes', 'clicksAway', n(0)], ['Clipped', 'clipped', n(0)], ['DC', 'dc', n(5)],
];
const grid = (rows) => rows.map((r) => `| ${r.join(' | ')} |`).join('\n');
/** One row for each file, or with `after` the value before and the value after in each place. */
export function table(before, after) {
  const head = ['File', ...COLUMNS.map((c) => c[0])], line = head.map((_, i) => (i ? '---:' : '---'));
  if (!after) return grid([head, line, ...before.map((r) => [r.id, ...COLUMNS.map(([, k, f]) => f(r[k]))])]);
  const then = new Map(before.map((r) => [r.id, r])), now = new Map(after.map((r) => [r.id, r])), both = before.filter((r) => now.has(r.id));
  const missing = [...before.filter((r) => !now.has(r.id)).map((r) => `- ${r.id}: only before`), ...after.filter((r) => !then.has(r.id)).map((r) => `- ${r.id}: only after`)];
  const rows = both.map((r) => [r.id, ...COLUMNS.map(([, k, f]) => { const a = f(r[k]), b = f(now.get(r.id)[k]); return a === b ? a : `${a} → ${b}`; })]);
  return `${grid([head, line, ...rows])}${missing.length ? `\n\nNot in both folders:\n\n${missing.join('\n')}` : ''}`;
}

function main(args) {
  const at = args.indexOf('--out'), out = at < 0 ? null : args[at + 1], dirs = args.filter((_, i) => at < 0 || (i !== at && i !== at + 1));
  if (!dirs.length || dirs.length > 2 || (at >= 0 && !out)) { console.error('Use: node scripts/realism-metrics.mjs <before> [<after>] [--out <path without extension>]'); return 1; }
  const sets = dirs.map(measureFolder);
  if (sets.some((s) => !s.length)) { console.error('There are no WAV files in one of the folders.'); return 1; }
  const text = table(...sets);
  console.log(text);
  if (out) {
    mkdirSync(dirname(resolve(out)), { recursive: true });
    writeFileSync(`${out}.md`, `${text}\n`);
    // Only the last part of each folder: where it lies on a disk is nobody's business.
    writeFileSync(`${out}.json`, `${JSON.stringify(Object.fromEntries(sets.map((files, i) => [i ? 'after' : 'before', { folder: basename(resolve(dirs[i])), files }])), null, 1)}\n`);
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
