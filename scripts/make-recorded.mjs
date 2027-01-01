// Makes the recorded instruments in public/samples from the files of their authors, and writes down what
// it made in src/audio/instruments/recorded-files.ts and recorded-hashes.json. Needs ffmpeg and flac.
//
//   node scripts/make-recorded.mjs <folder with rhodes, guitar, drums and vcsl>
//
// Where the files come from is in SAMPLE-LICENSES.md. They are kept as FLAC: every browser decodes it, it
// adds nothing before the first sample, and a loop comes back to the very sample it was cut at. Browsers
// keep files of public/samples for good, so a file whose content changes needs a new name: raise EDITION.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const EDITION = 1;
const root = join(dirname(fileURLToPath(import.meta.url)), '..'), from = process.argv[2], tmp = mkdtempSync(join(tmpdir(), 'recorded-'));
if (!from) throw new Error('Name the folder that holds rhodes, guitar, drums and vcsl.');

// ---------- reading and writing ----------

/** All channels of a file at a rate, as -1..1. The resampler makes up for its own delay. */
function read(file, rate, channels = 1) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-af', `aresample=${rate}:filter_size=128:cutoff=0.96`, '-ac', String(channels), '-f', 'f32le', '-'], { maxBuffer: 2 ** 30 });
  const all = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
  return Array.from({ length: channels }, (_, c) => Float64Array.from({ length: all.length / channels }, (_, i) => all[i * channels + c]));
}
/** The loop that the author set, in samples, both ends included. It is in a block that other programs pass over. */
function authorsLoop(file) {
  const b = readFileSync(file);
  for (let at = 4, last = false; !last;) {
    last = (b[at] & 128) !== 0;
    const type = b[at] & 127, size = b.readUIntBE(at + 1, 3), body = at + 4;
    if (type === 2 && b.toString('latin1', body, body + 8) === 'riffsmpl' && b.readUInt32LE(body + 40)) return [b.readUInt32LE(body + 56), b.readUInt32LE(body + 60) + 1];
    at = body + size;
  }
  return null;
}
const files = [];
/** Write 16 bits, of which the lowest ones may be left empty. The recordings hiss above them, so nothing is lost that could be heard. */
function write(name, rate, chans, bits) {
  const n = chans[0].length, pcm = Buffer.alloc(n * chans.length * 2), full = 2 ** (bits - 1), step = 2 ** (16 - bits);
  for (let i = 0; i < n; i++) chans.forEach((x, c) => pcm.writeInt16LE(Math.max(-full, Math.min(full - 1, Math.round(x[i] * full))) * step, (i * chans.length + c) * 2));
  const raw = join(tmp, 'x.raw'), out = join(root, 'public/samples', name);
  writeFileSync(raw, pcm);
  mkdirSync(dirname(out), { recursive: true });
  execFileSync('flac', ['-s', '-f', '-8', '-e', '-p', '--no-padding', '--no-seektable', '--force-raw-format', '--endian=little', '--sign=signed', `--channels=${chans.length}`, '--bps=16', `--sample-rate=${rate}`, '-o', out, raw]);
  const bytes = readFileSync(out);
  files.push({ name, bytes: bytes.length, hash: createHash('sha256').update(bytes).digest('hex').slice(0, 32) });
}

// ---------- measuring ----------

const top = (x, a = 0, b = x.length) => { let p = 0; for (let i = a; i < Math.min(b, x.length); i++) p = Math.max(p, Math.abs(x[i])); return p; };
const power = (x, a, b) => { let s = 0; for (let i = a; i < b; i++) s += x[i] * x[i]; return s / (b - a); };
const dB = (x) => 20 * Math.log10(Math.max(1e-9, x));
/** The sound between two of its samples, with all of its highs: shakers have little else. */
function between(x, at) {
  let s = 0;
  for (let k = Math.ceil(at - 16); k <= at + 16; k++) { const d = at - k; s += (x[k] ?? 0) * (Math.abs(d) < 1e-9 ? 1 : (Math.sin(Math.PI * d) / (Math.PI * d)) * (0.5 + 0.5 * Math.cos((Math.PI * d) / 16))); }
  return s;
}
/** Loudest 0.2 s as tests/audio/measure.ts has it, for a mono sound that plays on both sides. Worked out at 48 kHz, where the filters are defined. */
function loudness(chans, rate) {
  const at48 = chans.map((x) => (rate === 48000 ? x : Float64Array.from({ length: Math.floor((x.length * 48000) / rate) }, (_, i) => between(x, (i * rate) / 48000))));
  const both = at48.length === 1 ? [at48[0], at48[0]] : at48, sum = new Float64Array(both[0].length);
  for (const x of both) {
    let a1 = 0, a2 = 0, b1 = 0, b2 = 0, c1 = 0, c2 = 0;
    for (let i = 0; i < x.length; i++) {
      const y = 1.53512485958697 * x[i] - 2.69169618940638 * a1 + 1.19839281085285 * a2 + 1.69065929318241 * b1 - 0.73248077421585 * b2, z = y - 2 * b1 + b2 + 1.99004745483398 * c1 - 0.99007225036621 * c2;
      a2 = a1; a1 = x[i]; b2 = b1; b1 = y; c2 = c1; c1 = z; sum[i] += z * z;
    }
  }
  let s = 0, best = 0;
  for (let i = 0; i < sum.length; i++) { s += sum[i]; if (i >= 9600) s -= sum[i - 9600]; best = Math.max(best, s / 9600); }
  return -0.691 + 10 * Math.log10(Math.max(1e-12, best));
}
/** Cents between the key and where the harmonics really are, as tests/audio/measure.ts measures it. */
function centsOff(x, rate, key, a, b) {
  const hz = 440 * 2 ** ((key - 69) / 12), i0 = Math.round(a * rate), n = Math.min(x.length, Math.round(b * rate)) - i0;
  const strength = (f) => { const w = (2 * Math.PI * f) / rate, k = 2 * Math.cos(w); let s1 = 0, s2 = 0; for (let i = 0; i < n; i++) { const s = x[i0 + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)) + k * s1 - s2; s2 = s1; s1 = s; } return Math.sqrt(Math.max(0, s1 * s1 + s2 * s2 - k * s1 * s2)); };
  const score = (c) => { let s = 0; for (let h = 1; h <= 8; h++) { const f = hz * h * 2 ** (c / 1200); if (f < rate * 0.45) s += strength(f); } return s; };
  let best = 0, at = 0;
  for (const [reach, step] of [[60, 4], [4, 1], [1, 0.25]]) { const mid = at; for (let c = mid - reach; c <= mid + reach; c += step) { const s = score(c); if (s > best) { best = s; at = c; } } }
  return at;
}
/** How fast a note dies between two places, in nepers a second. */
function dying(x, rate, a, b) {
  const step = Math.round(rate * 0.1), pts = [];
  for (let i = Math.round(a * rate); i + step <= Math.min(x.length, b * rate); i += step) pts.push([(i + step / 2) / rate, 0.5 * Math.log(Math.max(1e-12, power(x, i, i + step)))]);
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return -pts.reduce((s, [t, l]) => s + (t - mx) * (l - my), 0) / pts.reduce((s, [t]) => s + (t - mx) ** 2, 0);
}

// ---------- changing ----------

/** Cut off what comes before the sound: it begins 1 ms before it first gets to a twentieth of its peak, faded in over that. */
function trimFront(chans, rate) {
  const peak = Math.max(...chans.map((x) => top(x))), lead = Math.round(rate * 0.001);
  const on = Math.min(...chans.map((x) => x.findIndex((v) => Math.abs(v) >= peak * 0.05)).filter((i) => i >= 0)), cut = Math.max(0, on - lead);
  return { cut, chans: chans.map((x) => { const y = x.slice(cut); for (let i = 0; i < lead && cut; i++) y[i] *= i / lead; return y; }) };
}
/** End a sound where it has sunk `floor` dB below its peak, or at `most` seconds, with a fade that is a fifth of it. */
function trimEnd(chans, rate, floor, most) {
  const peak = Math.max(...chans.map((x) => top(x))), w = Math.round(rate * 0.02);
  let end = Math.min(chans[0].length, Math.round(most * rate));
  while (end > w && Math.max(...chans.map((x) => top(x, end - w, end))) < peak * 10 ** (floor / 20)) end -= w;
  const fade = Math.round(end * 0.2);
  return chans.map((x) => { const y = x.slice(0, end); for (let i = 0; i < fade; i++) y[end - fade + i] *= 0.5 + 0.5 * Math.cos((Math.PI * (i + 1)) / fade); return y; });
}
/**
 * The lowest notes of the piano, struck hard, sink by up to 23 cents while they die, with all their harmonics, and the
 * strings of the guitar by a few.
 * One `tune` cannot put that right, and a loop would hold the lowest of it. So where a note moves by more than
 * four cents it is read a little faster or slower along the way, which keeps it where it is on average.
 */
function steady(x, rate, root, name) {
  const half = 0.3, secs = x.length / rate, at = [];
  for (let t = 0.1 + half; t + half < secs; t += 0.25) at.push([t * rate, centsOff(x, rate, root, t - half, t + half)]);
  const cents = at.map((p) => p[1]), moved = Math.max(...cents) - Math.min(...cents);
  if (moved <= 4) return x;
  console.log(name, 'moved by', moved, 'cents, evened out');
  const mean = cents.reduce((a, b) => a + b, 0) / cents.length, y = [];
  const off = (p) => { const i = at.findIndex((q) => q[0] > p); if (i === 0) return cents[0]; if (i < 0) return cents.at(-1); const [a, b] = [at[i - 1], at[i]]; return a[1] + ((b[1] - a[1]) * (p - a[0])) / (b[0] - a[0]); };
  for (let p = 0, step = 1; p < x.length - 1; p += step) { if (y.length % 64 === 0) step = 2 ** ((mean - off(p)) / 1200); y.push(between(x, p)); }
  return Float64Array.from(y);
}
/** The envelope of the sampler can take three seconds to fall by a factor e, and no longer. */
const SLOWEST = 3 / 10;
/**
 * A note that goes on for as long as its key is held. The dying away is taken out of the recording up to
 * its loop and given back by the envelope of the sampler, so that it goes on evenly while the sound goes
 * round. `rate0` is how fast it dies, in nepers a second.
 */
function holdable(x, rate, loop, rate0) {
  const r = Math.max(SLOWEST, rate0), [a] = loop, y = x.slice();
  for (let i = 0; i < y.length; i++) y[i] *= Math.exp((Math.min(i, a) / rate) * r);
  return { y, decay: 3 / r };
}
/** Samples kept after a loop, the same as those after its start. Browsers convert the rate of a file, and at a bare end they would mix silence into the last ones. */
const RUN_ON = 64;
/**
 * A loop that ends at `end` seconds: it begins where the sound is most like what is before its end, blended over 50 ms.
 * The loops that come with the piano are not used. They are a few periods long, so they hold the note up to
 * 23 cents away from its key. These are as long as the recording allows. All their places are even, so
 * that they are whole samples at 48 kHz too.
 */
function findLoop(x, rate, end, r) {
  // A string can beat so that its end is like nothing before it. Then a slightly earlier end is better.
  const last = Math.min(end, x.length / rate);
  let best;
  for (let k = 0; k < 8 && (!k || (last > 2 && best.alike < 0.98)); k++) { const l = loopTo(x, rate, last - k * 0.08, r); if (!best || l.alike > best.alike) best = l; }
  return best;
}
function loopTo(x, rate, end, r) {
  const e = 2 * Math.floor((end * rate) / 2), w = Math.round(rate * 0.05), y = x.slice(0, e), span = Math.min(1.1, (0.6 * e) / rate), low = e - 2 * Math.round((span * rate) / 2);
  // Even within the loop, or every time round would be a step.
  const even = low - w;
  for (let i = even; i < e; i++) y[i] *= Math.exp(((i - even) / rate) * r);
  let best = -1, at = low;
  // 1 only for the same sound at the same level: two strings beat with each other.
  const like = (s, step) => { let ab = 0, aa = 0, bb = 0; for (let i = 0; i < w; i += step) { const p = y[s - w + i], q = y[e - w + i]; ab += p * q; aa += p * p; bb += q * q; } return (2 * ab) / (aa + bb); };
  for (let s = low; s < e - Math.round(rate * Math.min(0.25, span / 2)); s += 2) { const k = like(s, 3); if (k > best) { best = k; at = s; } }
  const alike = like(at, 1);
  for (let i = 0; i < w; i++) { const v = 1 - (i + 1) / w, u = 1 - v; y[e - w + i] = (y[e - w + i] * v + y[at - w + i] * u) / Math.sqrt(u * u + v * v + 2 * alike * u * v); }
  const on = new Float64Array(e + RUN_ON);
  on.set(y); on.set(y.subarray(at, at + RUN_ON), e);
  return { y: on, loop: [at, e], even, alike };
}

// ---------- the instruments ----------

const round = (x, d = 3) => Number(x.toFixed(d));
const note = (s) => { const [, l, sharp, o] = /^([A-G])([#s]?)(-?\d)$/i.exec(s); return 12 * (Number(o) + 1) + { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 }[l.toLowerCase()] + (sharp ? 1 : 0); };
/** Regions of an .sfz file, each with what its group says. */
function regions(file) {
  let group = {}, here = null;
  const out = [];
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => !l.trim().startsWith('//'))) {
    for (const [, head, k, v] of line.matchAll(/<(\w+)>|(\w+)=(.*?)(?=\s+\w+=|$)/g)) {
      if (head === 'group') here = group = {}; else if (head === 'region') out.push(here = { ...group }); else if (k && here) here[k] = v.trim();
    }
  }
  return out;
}
const key = (v) => (/^\d+$/.test(v) ? Number(v) : note(v));
/** What a note at 80% velocity is to measure, as all sounds of the app do, and how much the sampler turns such a note down. */
const TARGET = -23, AT_80 = dB(1 - 0.8 * (1 - 0.8 ** 1.5));

/** Level of every part. All loudnesses of one key get the same level, and the keyboard keeps half of how its author balanced it. */
function levels(parts) {
  const keys = [...new Set(parts.map((p) => p.root))], mean = (l) => l.reduce((a, b) => a + b, 0) / l.length;
  const own = new Map(keys.map((k) => [k, mean(parts.filter((p) => p.root === k).map((p) => p.loud))])), middle = own.get(keys.reduce((a, b) => (Math.abs(a - 60) <= Math.abs(b - 60) ? a : b)));
  for (const p of parts) p.gain = round(TARGET - AT_80 - p.loud + Math.max(-4, Math.min(4, (own.get(p.root) - middle) / 2)), 1);
}

function electricPiano() {
  const dir = join(from, 'rhodes'), rate = 32000, list = regions(join(dir, '_jRhodes-mono-looped.sfz')), made = new Map();
  const names = [...new Set(list.map((z) => z.sample))], rootOf = (f) => key(list.find((z) => z.sample === f).pitch_keycenter);
  const raw = new Map(names.map((f) => [f, steady(read(join(dir, f), rate)[0], rate, rootOf(f), f)]));
  for (const f of names) {
    const root = rootOf(f), longest = names.filter((g) => rootOf(g) === root).reduce((a, b) => (raw.get(a).length >= raw.get(b).length ? a : b));
    // The soft recordings are too short to tell how fast the note dies, so the longest of the same key says it for all.
    const long = raw.get(longest), secs = long.length / rate, r = dying(long, rate, Math.min(0.5, secs / 4), secs);
    const { chans: [x] } = trimFront([raw.get(f)], rate), own = authorsLoop(join(dir, f));
    let y, loop, decay;
    if (own || root < 72) { const l = findLoop(x, rate, own ? Infinity : 3.4, r); if (l.alike < 0.97) console.log(f, 'goes round only', round(l.alike, 3), 'alike'); loop = l.loop; ({ y, decay } = holdable(l.y, rate, [l.even, l.loop[1]], r)); }
    else [y] = trimEnd([x], rate, -60, 3);
    made.set(f, { root, x: y, loop, decay, loudAs: x });
  }
  return finish('epiano', rate, 14, made, list.map((z) => ({ file: z.sample, lo: key(z.lokey), hi: key(z.hikey), velLo: Number(z.lovel ?? 1), velHi: Number(z.hivel ?? 127) })));
}

function guitar() {
  const inner = readdirSync(join(from, 'guitar')).find((d) => d.startsWith('EGuitar') && !d.endsWith('.7z')), dir = join(from, 'guitar', inner), rate = 32000, made = new Map();
  const list = regions(join(dir, readdirSync(dir).find((f) => f.endsWith('.sfz'))));
  for (const z of list) {
    const root = key(z.pitch_keycenter), whole = read(join(dir, z.sample), rate)[0].slice(0, 5.5 * rate), { chans: [x] } = trimFront([root < 66 ? steady(whole, rate, root, z.sample) : whole], rate);
    // Low strings ring on, so they get a loop. High ones have died before one would be needed.
    if (root < 66) { const end = root < 50 ? 5 : 4.2, r = dying(x, rate, end - 1.5, end), l = findLoop(x, rate, end, r); console.log(z.sample, 'goes round', round(l.alike, 3), 'alike'); const h = holdable(l.y, rate, [l.even, l.loop[1]], r); made.set(z.sample, { root, x: h.y, loop: l.loop, decay: h.decay, loudAs: x }); }
    else { const [y] = trimEnd([x], rate, -60, 4); made.set(z.sample, { root, x: y, loudAs: y }); }
  }
  return finish('guitar-electric', rate, 14, made, list.map((z) => ({ file: z.sample, lo: key(z.lokey), hi: key(z.hikey) })));
}

/** Write the files of an instrument and its parts. The lowest and the highest part go on to the ends of the keyboard. */
function finish(folder, rate, bits, made, zones) {
  const named = new Map();
  let n = 0;
  for (const [f, m] of made) {
    const scale = Math.min(1, 0.97 / top(m.x)), x = m.x.map((v) => v * scale);
    m.loud = loudness([m.loudAs], rate) + dB(scale);
    m.tune = round(-centsOff(x, rate, m.root, 0.15, Math.min(1.4, x.length / rate)) / 100);
    m.name = `${folder}/${String(m.root).padStart(3, '0')}-${++n}.${EDITION}.flac`;
    write(m.name, rate, [x], bits);
    named.set(f, { ...m, seconds: x.length / rate, rate });
  }
  const parts = [...named.values()];
  levels(parts);
  const low = Math.min(...zones.map((z) => z.lo)), high = Math.max(...zones.map((z) => z.hi));
  return zones.map(({ file, lo, hi, velLo, velHi }) => {
    const m = named.get(file);
    return { file: m.name, root: m.root, lo: lo === low ? 0 : lo, hi: hi === high ? 127 : hi, ...(velLo === undefined ? {} : { velLo, velHi }), ...(m.tune ? { tune: m.tune } : {}), gain: m.gain, ...(m.loop ? { loop: m.loop.map((i) => round(i / m.rate / m.seconds, 7)), decay: round(m.decay) } : {}) };
  });
}

/** Recordings of one thing that is struck, softest first. They keep their levels against each other. The softer ones are raised a lot when they are played, so those keep all their bits. */
function hit(name, sources, { rate = 48000, channels = 2, floor = -55, most = 2.5, bits = sources.length > 1 ? 16 : 14 } = {}) {
  const takes = sources.map((s) => trimEnd(trimFront(read(s, rate, channels), rate).chans, rate, floor, most));
  const scale = Math.min(16, 0.97 / Math.max(...takes.flat().map((x) => top(x)))), louds = [];
  const list = takes.map((chans, i) => {
    const out = chans.map((x) => x.map((v) => v * scale)), file = `${name}${takes.length > 1 ? `-${i + 1}` : ''}.${EDITION}.flac`;
    write(file, rate, out, bits);
    louds.push(loudness(out, rate));
    return file;
  });
  return { files: list, louds: louds.map((l) => round(l, 1)) };
}

const d = (f) => join(from, 'drums', `mid_${f}.flac`), v = (f) => join(from, 'vcsl', `${f}.wav`);
const SHAKES = [['double-down', 'ShakerDouble_Down'], ['double-up', 'ShakerDouble_Up'], ['high-down', 'ShakerHighFaster_Down'], ['high-up', 'ShakerHighFaster_Up'], ['low-down', 'ShakerLowFaster_Down'], ['low-up', 'ShakerLowFaster_Up'], ['slap', 'Shaker_Slap']];
function hits() {
  const kit = 'drums-acoustic', hand = 'percussion';
  return {
    kick: hit(`${kit}/kick`, [1, 2, 3, 4].map((i) => d(`kick_snoff_vl${i}_rr1`)), { channels: 1, rate: 32000 }),
    snare: hit(`${kit}/snare`, [6, 20, 35].map((i) => d(`snare_center_vl${i}`)), { most: 1.5 }),
    'snare-rim': hit(`${kit}/snare-rim`, [d('snare_rimshot_vl6')], { most: 1.5 }),
    'cross-stick': hit(`${kit}/cross-stick`, [d('snare_crossstick_vl6')], { most: 1 }),
    'hat-closed': hit(`${kit}/hat-closed`, [1, 2, 3, 4].map((i) => d(`hh_closed_vl${i}_rr1`)), { most: 0.6 }),
    'hat-half': hit(`${kit}/hat-half`, [d('hh_half_vl4_rr1')], { most: 1.6 }),
    'hat-open': hit(`${kit}/hat-open`, [d('hh_open_vl2_rr2')], { most: 3.2 }),
    'hat-pedal': hit(`${kit}/hat-pedal`, [d('hh_pedal_vl2_rr1')], { most: 0.8 }),
    ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((i) => [`clap-${i}`, hit(`${hand}/clap-${i}`, [v(`Clap_rr${i}`)])])),
    ...Object.fromEntries(SHAKES.flatMap(([id, f]) => [1, 2].map((i) => [`shaker-${id}-${i}`, hit(`${hand}/shaker-${id}-${i}`, [v(`Mid_${f}_rr${i}`)], { rate: 44100 })]))),
  };
}

for (const d of ['epiano', 'guitar-electric', 'drums-acoustic', 'percussion']) rmSync(join(root, 'public/samples', d), { recursive: true, force: true });
const made = { piano: electricPiano(), guitar: guitar(), hits: hits() };
rmSync(tmp, { recursive: true });
const line = (o) => JSON.stringify(o).replace(/"([a-zA-Z]\w*)":/g, '$1: ').replace(/"/g, "'").replace(/,(?=\S)/g, ', ').replace(/^\{/, '{ ').replace(/\}$/, ' }');
writeFileSync(join(root, 'src/audio/instruments/recorded-files.ts'), `// Written by scripts/make-recorded.mjs, from what it made and measured. Do not edit by hand.
import type { SetZone } from './sets';

/** Every file, by its place in public/samples, with its size. */
export const RECORDED_FILES: Readonly<Record<string, number>> = {
${files.map((f) => `  '${f.name}': ${f.bytes},`).join('\n')}
};
export const PIANO_ZONES: readonly SetZone[] = [
${made.piano.map((z) => `  ${line(z)},`).join('\n')}
];
export const GUITAR_ZONES: readonly SetZone[] = [
${made.guitar.map((z) => `  ${line(z)},`).join('\n')}
];
/** Recordings of single hits, softest first, with the loudness each was measured at. */
export const HIT_FILES: Readonly<Record<string, { files: readonly string[]; louds: readonly number[] }>> = {
${Object.entries(made.hits).map(([k, h]) => `  '${k}': ${line(h)},`).join('\n')}
};
`);
// Only the tests read these, so they are kept out of what every visitor fetches.
writeFileSync(join(root, 'src/audio/instruments/recorded-hashes.json'), `${JSON.stringify(Object.fromEntries(files.map((f) => [f.name, f.hash])), null, 1)}\n`);
const size = (p) => files.filter((f) => f.name.startsWith(p)).reduce((s, f) => s + f.bytes, 0);
for (const p of ['epiano/', 'guitar-electric/', 'drums-acoustic/', 'percussion/', '']) console.log(p || 'all', files.filter((f) => f.name.startsWith(p)).length, 'files', (size(p) / 1e6).toFixed(2), 'MB');
