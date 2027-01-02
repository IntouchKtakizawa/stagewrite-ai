// Measures finished beats, so that two versions of the generator can be compared and bad ones found. It says
// nothing about whether a beat is good music: that is for ears.
//   node scripts/beat-metrics.mjs <file or folder>... [--json out.json]
// Needs ffmpeg on the path.
import { execFile } from 'node:child_process';
import { readdirSync, statSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const RATE = 24000, N = 4096;
/** Edges in Hz, and the names the bands go by. */
export const BANDS = [['sub', 30, 60], ['bass', 60, 150], ['lowmid', 150, 400], ['mid', 400, 1000], ['upper', 1000, 3000], ['presence', 3000, 6000], ['air', 6000, 11500]];
const run = (cmd, args) => new Promise((ok, no) => execFile(cmd, args, { encoding: 'buffer', maxBuffer: 2 ** 30 }, (e, out, err) => (e ? no(new Error(`${cmd}: ${err}`)) : ok({ out, err: err.toString() }))));

const win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
/** Power spectrum of a real window, in place radix 2. */
export function power(x, at) {
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let i = 0, j = 0; i < N; i++) { re[j] = (x[at + i] ?? 0) * win[i]; let m = N >> 1; while (j & m) { j ^= m; m >>= 1; } j |= m; }
  for (let size = 2; size <= N; size *= 2) {
    const half = size / 2, a = (-2 * Math.PI) / size, wr = Math.cos(a), wi = Math.sin(a);
    for (let s = 0; s < N; s += size) { let cr = 1, ci = 0; for (let k = s; k < s + half; k++) { const r = re[k + half] * cr - im[k + half] * ci, i = re[k + half] * ci + im[k + half] * cr; re[k + half] = re[k] - r; im[k + half] = im[k] - i; re[k] += r; im[k] += i; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
  }
  return Float64Array.from({ length: N / 2 }, (_, i) => re[i] ** 2 + im[i] ** 2);
}
const db = (x) => 10 * Math.log10(Math.max(x, 1e-12)), r1 = (x) => Math.round(x * 10) / 10;

export function measure(left, right) {
  const mid = left.map((v, i) => (v + right[i]) / 2), side = left.map((v, i) => (v - right[i]) / 2), sum = new Float64Array(BANDS.length), sides = new Float64Array(BANDS.length), frames = [];
  for (let at = 0; at + N <= mid.length; at += N * 2) {
    const m = power(mid, at), s = power(side, at), now = BANDS.map(([, lo, hi], b) => { let p = 0, q = 0; for (let k = Math.ceil((lo * N) / RATE); k < (hi * N) / RATE; k++) { p += m[k]; q += s[k]; } sum[b] += p + q; sides[b] += q; return p + q; });
    frames.push(now);
  }
  const all = sum.reduce((a, b) => a + b, 0), balance = Object.fromEntries(BANDS.map(([n], b) => [n, r1(db(sum[b] / all))])), width = Object.fromEntries(BANDS.map(([n], b) => [n, Math.round((100 * sides[b]) / (sum[b] || 1))]));
  let ll = 0, rr = 0, lr = 0, top = 0; for (let i = 0; i < left.length; i++) { ll += left[i] ** 2; rr += right[i] ** 2; lr += left[i] * right[i]; top = Math.max(top, Math.abs(left[i]), Math.abs(right[i])); }
  // Loudness of stretches of about five seconds: how much the song moves as a whole.
  const block = Math.round((5 * RATE) / (N * 2)), loud = []; for (let i = 0; i + block <= frames.length; i += block) loud.push(db(frames.slice(i, i + block).flat().reduce((a, b) => a + b, 0) / block));
  const high = Math.max(...loud), moving = loud.filter((x) => x > high - 30);
  return { balance, width, correlation: Math.round((100 * lr) / Math.sqrt(ll * rr || 1)) / 100, monoLoss: r1(db((ll + rr + 2 * lr) / (2 * (ll + rr) || 1))), crest: r1(20 * Math.log10(top) - db((ll + rr) / 2 / left.length)), swing: r1(high - Math.min(...moving)) };
}
export async function measureFile(path) {
  const [{ out }, { err }] = await Promise.all([run('ffmpeg', ['-v', 'error', '-t', '240', '-i', path, '-ac', '2', '-ar', `${RATE}`, '-f', 'f32le', '-']), run('ffmpeg', ['-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'])]);
  const x = new Float32Array(out.buffer.slice(out.byteOffset, out.byteOffset + (out.length & ~7))), n = x.length / 2, left = new Float32Array(n), right = new Float32Array(n);
  for (let i = 0; i < n; i++) { left[i] = x[2 * i]; right[i] = x[2 * i + 1]; }
  const last = err.slice(err.lastIndexOf('Summary')), num = (re) => Number(re.exec(last)?.[1]);
  return { id: basename(path).replace(/\.\w+$/, ''), lufs: num(/I:\s+(-?[\d.]+)/), range: num(/LRA:\s+(-?[\d.]+)/), peak: num(/Peak:\s+(-?[\d.]+)/), ...measure(left, right) };
}
export const row = (m) => `${m.id.slice(0, 30).padEnd(30)} ${String(m.lufs).padStart(6)} ${String(m.range).padStart(5)} ${String(m.peak).padStart(5)} ${String(m.crest).padStart(5)} ${String(m.swing).padStart(5)} ${String(m.monoLoss).padStart(5)} | ${BANDS.map(([n]) => String(m.balance[n]).padStart(6)).join('')} | ${BANDS.slice(1).map(([n]) => String(m.width[n]).padStart(4)).join('')}`;
export const HEAD = `${'id'.padEnd(30)}   LUFS   LRA  peak crest moves  mono | ${BANDS.map(([n]) => n.slice(0, 5).padStart(6)).join('')} | side% ${BANDS.slice(1).map(([n]) => n.slice(0, 3)).join(' ')}`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2), j = args.indexOf('--json'), out = j >= 0 ? args.splice(j, 2)[1] : null;
  const files = args.flatMap((p) => (statSync(p).isDirectory() ? readdirSync(p).filter((f) => /\.(wav|mp3|flac|ogg|m4a)$/i.test(f)).map((f) => join(p, f)) : [p])), list = [], left = [...files];
  await Promise.all(Array.from({ length: Math.max(1, Math.min(4, cpus().length / 2)) }, async () => { for (let f; (f = left.shift());) try { list.push(await measureFile(f)); } catch (e) { console.error(`${basename(f)}: ${e.message.slice(0, 120)}`); } }));
  list.sort((a, b) => a.id.localeCompare(b.id));
  console.log(HEAD); for (const m of list) console.log(row(m));
  const mid = (of) => { const s = list.map(of).filter(Number.isFinite).sort((a, b) => a - b); return r1(s[s.length >> 1] ?? NaN); };
  if (list.length > 2) console.log(row({ id: 'MEDIAN', lufs: mid((m) => m.lufs), range: mid((m) => m.range), peak: mid((m) => m.peak), crest: mid((m) => m.crest), swing: mid((m) => m.swing), monoLoss: mid((m) => m.monoLoss), balance: Object.fromEntries(BANDS.map(([n]) => [n, mid((m) => m.balance[n])])), width: Object.fromEntries(BANDS.map(([n]) => [n, mid((m) => m.width[n])])) }));
  if (out) writeFileSync(out, JSON.stringify(list, null, 1));
}
