// Loops for bowed and blown notes, and the test that says whether one can be heard.
// makeLoop in audio.mjs asks for two places where the waves agree. That suits a steady tone. A section of players
// never agrees with itself, and the vibrato of a soloist only now and then, so here the places are also compared
// by loudness, by colour and by pitch, and slow swells inside the loop are evened out first.
import { db, envelope, gain, hzOf, mono, RATE } from './audio.mjs';

const SIZE = 4096, WINDOW = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
function spectrum(m, at) {
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE);
  for (let i = 0, bits = Math.log2(SIZE); i < SIZE; i++) { let r = 0; for (let b = 0, x = i; b < bits; b++, x >>= 1) r = (r << 1) | (x & 1); re[r] = (m[at + i] ?? 0) * WINDOW[i]; }
  for (let len = 2; len <= SIZE; len <<= 1) {
    const a = (-2 * Math.PI) / len, half = len >> 1;
    for (let k = 0; k < half; k++) { const c = Math.cos(a * k), s = Math.sin(a * k); for (let i = k; i < SIZE; i += len) { const j = i + half, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; } }
  }
  return Float64Array.from({ length: SIZE / 2 }, (_, i) => re[i] ** 2 + im[i] ** 2);
}
const EDGES = Array.from({ length: 23 }, (_, i) => Math.max(i + 2, Math.round((70 * 2 ** (i / 2.75) * SIZE) / RATE)));
/** Energy in 22 bands over a stretch, in dB. */
function colour(m, from, to) {
  const sum = new Float64Array(EDGES.length - 1);
  let n = 0;
  for (let at = Math.round(from); at + SIZE <= to || !n; at += SIZE / 2) { const p = spectrum(m, at); for (let b = 0; b < sum.length; b++) for (let i = EDGES[b]; i < EDGES[b + 1]; i++) sum[b] += p[i]; n++; }
  return Array.from(sum, (s) => 10 * Math.log10(s / n + 1e-12));
}
/** How far two colours are apart in dB, by the bands that are heard, whatever their loudness. */
function apart(a, b) {
  const top = Math.max(...a, ...b), at = a.map((_, i) => i).filter((i) => Math.max(a[i], b[i]) > top - 45);
  const shift = at.reduce((s, i) => s + a[i] - b[i], 0) / at.length;
  return at.reduce((s, i) => s + Math.abs(a[i] - b[i] - shift), 0) / at.length;
}
/** Seconds in which one place becomes the other. */
const blendOf = (solo) => (solo ? 0.1 : 0.4);
const rms = (m, from, to) => { let s = 0; const a = Math.max(0, Math.round(from)), b = Math.min(m.length, Math.round(to)); for (let i = a; i < b; i++) s += m[i] ** 2; return db(Math.sqrt(s / Math.max(1, b - a))); };

/**
 * Cents between a short note and its key, by where its first partials are strongest together. A plucked string or a
 * bounced bow is over before its periods can be counted, and its noise upsets any count of them.
 */
export function combOf(x, from, seconds, midi, reach = 150) {
  const o = Math.round(from * 44100), n = Math.min(Math.round(seconds * 44100), x.length - o), f0 = 440 * 2 ** ((midi - 69) / 12), all = [];
  if (n < 4410) return { cents: 0, sure: 0 };
  for (let c = -reach; c <= reach; c += 5) {
    let sum = 0;
    for (let h = 1; h <= 5; h++) {
      const w = 2 * Math.PI * f0 * h * 2 ** (c / 1200) / 44100;
      let a = 0, b = 0;
      for (let i = 0; i < n; i++) { const v = x[o + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n)); a += v * Math.cos(w * i); b += v * Math.sin(w * i); }
      sum += Math.hypot(a, b);
    }
    all.push(sum);
  }
  const at = all.indexOf(Math.max(...all)), [l, m, r] = [all[at - 1] ?? 0, all[at], all[at + 1] ?? 0], bend = l - 2 * m + r;
  return { cents: -reach + 5 * (at + (bend ? (l - r) / (2 * bend) : 0)), sure: at > 0 && at < all.length - 1 ? m / (all.reduce((s, v) => s + v, 0) / all.length) : 0 };
}

/**
 * Where the pitch lies on average, in cents from `midi`, and how sure that is (0..1). Vibrato goes round it, so it
 * is measured over the whole stretch: each of the first harmonics is turned down to rest and its turning counted.
 */
export function tuneOf(m, from, seconds, midi) {
  const hz = hzOf(midi), P = Math.max(2, Math.round(RATE / hz)), a = Math.round(from * RATE), n = Math.min(m.length - a, Math.round(seconds * RATE)), hop = Math.max(8, P);
  if (n < P * 8) return { cents: 0, sure: 0 };
  const parts = [];
  for (let h = 1; h <= 4 && hz * h < 9000; h++) {
    const w = (2 * Math.PI * hz * h) / RATE, re = new Float64Array(n + 1), im = new Float64Array(n + 1);
    for (let i = 0; i < n; i++) { const v = m[a + i]; re[i + 1] = re[i] + v * Math.cos(w * i); im[i + 1] = im[i] - v * Math.sin(w * i); }
    // The mean over whole periods is blind to every other harmonic.
    const L = P * Math.max(1, Math.min(3, Math.floor(0.012 * RATE / P))), low = (q, i) => { let s = 0; for (let k = 0; k < 4; k++) { const at = i + Math.round((k * L) / 4); s += q[at + L] - q[at]; } return s; };
    let x0 = 0, y0 = 0, turn = 0, power = 0;
    const each = [];
    for (let i = 0; i + 2 * L < n; i += hop) { const x = low(re, i), y = low(im, i); if (i) { const d = Math.atan2(y * x0 - x * y0, x * x0 + y * y0), e = Math.hypot(x, y) * Math.hypot(x0, y0); turn += d * e; power += e; each.push([d, e]); } x0 = x; y0 = y; }
    if (!power) continue;
    const cents = 1200 * Math.log2(1 + (turn / power) / hop / w), half = each.length >> 1, part = (l) => 1200 * Math.log2(1 + l.reduce((s, [d, e]) => s + d * e, 0) / (l.reduce((s, [, e]) => s + e, 0) + 1e-20) / hop / w);
    parts.push({ cents, power: power / h, drift: Math.abs(part(each.slice(0, half)) - part(each.slice(half))) });
  }
  const all = parts.reduce((s, p) => s + p.power, 0);
  if (!all) return { cents: 0, sure: 0 };
  const cents = parts.reduce((s, p) => s + p.cents * p.power, 0) / all, apart = parts.reduce((s, p) => s + (Math.abs(p.cents - cents) + p.drift * 0.5) * p.power, 0) / all;
  return { cents, sure: Math.max(0, 1 - apart / 60) };
}

/** Sample from which a slow note is heard `seconds` after it began: the bow or the breath before that is left out. */
export function speaks(x, seconds) {
  const e = envelope(mono(x), 441, 2205), top = [...e.slice(0, 200)].sort((a, b) => a - b), line = (top[Math.floor(top.length * 0.6)] ?? 0) * gain(-7), k = e.findIndex((v) => v > line);
  return Math.max(0, k * 441 + 1102 - Math.round(seconds * RATE));
}

/** Sample to begin at so that a pluck or a stroke is heard within `seconds`: the finger on the string before it is left out. */
export function strikes(x, seconds) {
  const m = mono(x).subarray(0, Math.round(0.4 * RATE));
  let top = 0;
  for (const v of m) top = Math.max(top, Math.abs(v));
  return Math.max(0, m.findIndex((v) => Math.abs(v) > top * 0.4) - Math.round(seconds * RATE));
}

/** The stretch in which the note is held: from `from` seconds until it falls `drop` dB below its middle. */
export function heldUntil(m, from, drop = 4) {
  const e = envelope(m, 2205, 4410), a = Math.round((from * RATE) / 2205), middle = [...e.slice(a, Math.max(a + 4, Math.round(e.length * 0.7)))].sort((x, y) => x - y), line = (middle[middle.length >> 1] ?? 0) * gain(-drop);
  let k = e.length - 1;
  while (k > a && e[k] < line) k--;
  return (k * 2205) / RATE;
}

/** Hold the loudness: what swells or fades slower than about a second is taken out from `from` on, 8 dB at most. */
function steady(x, from, to) {
  const m = mono(x), hop = 1102, e = envelope(m, hop, 4410), L = Array.from(e, db), a = Math.round((from * RATE) / hop), b = Math.min(L.length - 1, Math.round((to * RATE) / hop)), R = 16;
  const smooth = L.map((_, k) => { let s = 0, n = 0; for (let i = Math.max(a, k - R); i <= Math.min(b, k + R); i++) { s += L[i]; n++; } return n ? s / n : 0; }), aim = smooth.slice(a, b).sort((p, q) => p - q)[(b - a) >> 1];
  const g = smooth.map((v, k) => { const d = Math.max(-8, Math.min(8, aim - v)); return k < a ? 0 : d * Math.min(1, (k - a) / 14); });
  return x.map((c) => c.map((v, i) => { const p = Math.max(0, Math.min(g.length - 1, (i - 2205) / hop)), k = Math.floor(p), y = g[k] + ((g[k + 1] ?? g[k]) - g[k]) * (p - k); return v * gain(y); }));
}

/**
 * A stretch that can go round, or null when none was found that passes `judge`. `solo`: one player, so the waves
 * and the vibrato have to meet. Otherwise a long blend hides where one place becomes the other.
 */
export function holdLoop(input, { midi, from, to, least = 1.4, most = 4, fade, solo = true }) {
  const end = Math.min(to ?? 1e3, heldUntil(mono(input), from), input[0].length / RATE - 0.05), F = Math.round((fade ?? blendOf(solo)) * RATE);
  if (end - from < least + F / RATE) return null;
  const x = steady(input, Math.min(from, 0.1), end), m = mono(x), a0 = Math.round(from * RATE) + F, b1 = Math.round(end * RATE), period = RATE / hzOf(midi), hop = 2205, near = Math.round(0.2 * RATE);
  const places = new Map(), look = (i) => { let p = places.get(i); if (!p) places.set(i, p = { level: rms(m, i - near, i + 1), tone: colour(m, i - near, i) }); return p; };
  const pairs = [];
  for (let s = a0; s + least * RATE <= b1; s += hop) for (let e = Math.round(s + least * RATE); e <= Math.min(b1, s + most * RATE); e += hop) { const p = look(s), q = look(e); pairs.push({ s, e, cost: Math.abs(p.level - q.level) * 0.8 + apart(p.tone, q.tone) - Math.min(2.5, (e - s) / RATE) * 0.7 }); }
  pairs.sort((p, q) => p.cost - q.cost);
  // Within a period or so of each place the one is taken where the waves agree best.
  const W = Math.min(F, 6600), agree = (s, e) => { let ab = 0, aa = 0, bb = 0; for (let i = -W; i < 0; i += 3) { const p = m[s + i], q = m[e + i]; ab += p * q; aa += p * p; bb += q * q; } return ab / Math.sqrt(aa * bb + 1e-20); };
  const found = [], reach = Math.round(Math.max(period, 90) * 0.55), step = Math.max(1, Math.round(period / 14));
  for (const p of pairs.slice(0, solo ? 220 : 40)) {
    let best = { like: -2 };
    for (let e = p.e - reach; e <= Math.min(b1, p.e + reach); e += step) { const v = agree(p.s, e); if (v > best.like) best = { like: v, e }; }
    if (best.e === undefined) continue;
    for (let e = best.e - step; e <= best.e + step; e++) if (e <= b1) { const v = agree(p.s, e); if (v > best.like) best = { like: v, e }; }
    found.push({ s: p.s, e: best.e, like: best.like, cost: p.cost + (1 - best.like) * (solo ? 9 : 0.8) });
  }
  found.sort((p, q) => p.cost - q.cost);
  let least1 = null;
  for (const { s, e } of found.slice(0, 14)) {
    const out = x.map((c) => {
      let ab = 0, aa = 0, bb = 0;
      for (let i = -F; i < 0; i++) { const p = c[s + i], q = c[e + i]; ab += p * q; aa += p * p; bb += q * q; }
      const like = Math.max(-0.5, Math.min(1, ab / Math.sqrt(aa * bb + 1e-20))), o = c.slice(0, e + 64);
      for (let i = 0; i < F; i++) { const t = (i + 1) / F, w = t * t * (3 - 2 * t), v = 1 - w; o[e - F + i] = (c[e - F + i] * v + c[s - F + i] * w) / Math.sqrt(v * v + w * w + 2 * like * v * w); }
      // A few samples past the end, for what reads between two samples.
      for (let i = 0; i < 64; i++) o[e + i] = c[s + i];
      return o;
    });
    const loop = [s / RATE, e / RATE], said = judge(out, loop, { midi, solo, fade: F / RATE });
    if (said.ok) return { x: out, loop, said };
    if (!least1 || said.worst < least1.worst) least1 = said;
  }
  return { x: null, said: least1 };
}

/**
 * Would the turn be heard? The sound is laid out as it is played, three times round, and around every turn
 * compared with what it does by itself elsewhere in the loop. `worst` is 1 at the limit.
 *   join    how little the last few waves before the turn are those that lead to where it goes, 0 when they are
 *   wave    sharpest corner of the wave at the turn, against the sharpest elsewhere
 *   level   dB that the loudness of 60 ms leaves its surroundings near the turn, beyond what it does elsewhere
 *   step    dB between the loudness before the blend and after the turn
 *   tone    dB between the colours before the blend and after the turn, beyond what it does elsewhere
 *   pitch   cents between the two, for one player
 */
export function judge(x, [from, to], { midi, solo = true, fade = blendOf(solo) }) {
  const m = mono(x), s = Math.round(from * RATE), e = Math.round(to * RATE), n = e - s, F = Math.round(fade * RATE), head = Math.min(s, Math.round(0.5 * RATE));
  const long = new Float32Array(head + n * 3);
  long.set(m.subarray(s - head, e));
  long.set(m.subarray(s, e), head + n); long.set(m.subarray(s, e), head + 2 * n);
  const turn = head + n, corner = (i) => Math.abs(long[i + 1] - 2 * long[i] + long[i - 1]);
  let here = 0, other = 0;
  for (let i = turn - 30; i < turn + 30; i++) here = Math.max(here, corner(i));
  for (let i = head + 40; i < turn - 40; i++) other = Math.max(other, corner(i));
  let ab = 0, aa = 0, bb = 0;
  for (let i = 1, k = Math.min(s, Math.max(120, Math.round((3 * RATE) / hzOf(midi)))); i <= k; i++) { const p = m[s - i], q = m[e - i]; ab += p * q; aa += p * p; bb += q * q; }
  const hop = 441, L = Array.from(envelope(long, hop, 2646), db), at = (i) => Math.round((i - 1323) / hop);
  const off = (k) => { let q = 0, c = 0; for (let i = Math.max(0, k - 25); i <= Math.min(L.length - 1, k + 25); i++) { q += L[i]; c++; } return Math.abs(L[k] - q / c); };
  let near = 0;
  const usual = [];
  for (let k = at(head) + 5; k < at(turn + n); k++) { const d = off(k), p = k * hop + 1323; if (p > turn - F - 2205 && p < turn + 4410) near = Math.max(near, d); else usual.push(d); }
  usual.sort((a, b) => a - b);
  const most = usual[Math.floor(usual.length * 0.98)] ?? 0, span = Math.round(0.25 * RATE);
  const step = Math.abs(rms(long, turn - F - span, turn - F) - rms(long, turn, turn + span)), tone = apart(colour(long, turn - F - span, turn - F), colour(long, turn, turn + span));
  const own = [];
  for (let i = head; i + F + 2 * span < turn - F; i += Math.round(span / 2)) own.push(apart(colour(long, i, i + span), colour(long, i + F + span, i + F + 2 * span)));
  own.sort((a, b) => a - b);
  const usualTone = own[Math.floor(own.length * 0.9)] ?? 0;
  const out = { join: 1 - ab / Math.sqrt(aa * bb + 1e-20), wave: here / (other + 1e-9), level: near - most, step, tone: tone - usualTone, pitch: 0 };
  if (solo) { const one = (i) => tuneOf(long, i / RATE, 0.25, midi).cents, all = []; for (let i = head; i + span * 2 < turn - F; i += span) all.push(Math.abs(one(i) - one(i + span))); out.pitch = Math.max(0, Math.abs(one(turn - F - span) - one(turn)) - Math.min(15, Math.max(0, ...all))); }
  out.worst = Math.max(out.join / 0.1, out.wave / 1.3, out.level / 1.2, out.step / 1.8, out.tone / 1.5, out.pitch / 12);
  out.ok = out.worst <= 1;
  for (const k of ['join', 'wave', 'level', 'step', 'tone', 'pitch', 'worst']) out[k] = +out[k].toFixed(2);
  return out;
}
