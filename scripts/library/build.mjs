#!/usr/bin/env node
// Builds an instrument of the library from the recordings of its makers.
//
//   node scripts/library/build.mjs <id> [--cache <folder>] [--dry]
//
// A recipe (recipes/<id>.mjs) says which files to take, what each is, and who made them. Sources are kept in the
// cache, which is not part of the repository, and their SHA-256 is written to sources/<id>.json on the first
// build and checked on every later one. Out come public/samples/lib/<id>@<rev>/ and src/audio/library/sets/<id>.json.
// Published files never change: give the recipe a new `rev` when the recordings do.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { calm, decode, encodeFlac, ending, fadeEnd, fadeStart, gain, highpass, loudness, loopOf, makeLoop, mono, onset, peak, pitchOf, RATE, ringOn, slice, splitRun, splitStruck, strokesOf } from './audio.mjs';
import { combOf, holdLoop, speaks, strikes, tuneOf } from './loops.mjs';

const here = dirname(fileURLToPath(import.meta.url)), root = resolve(here, '../..');
const args = process.argv.slice(2), id = args[0], opt = (n) => { const i = args.indexOf(n); return i < 0 ? undefined : args[i + 1]; };
if (!id) { console.error('Give the id of a recipe.'); process.exit(1); }
const cache = resolve(opt('--cache') ?? join(root, '../stagewrite-library-cache')), dry = args.includes('--dry');
const { default: recipe } = await import(`./recipes/${id}.mjs`);
const sha = (b) => createHash('sha256').update(b).digest('hex');

// ---------- sources ----------
const listPath = join(here, 'sources', `${id}.json`), known = existsSync(listPath) ? JSON.parse(readFileSync(listPath, 'utf8')).files : {}, used = {};
async function source(url) {
  const at = join(cache, sha(url).slice(0, 24) + (url.match(/\.\w{2,4}$/)?.[0] ?? ''));
  if (!existsSync(at)) {
    mkdirSync(cache, { recursive: true });
    for (let go = 1; ; go++) try {
      const r = await fetch(url, { signal: AbortSignal.timeout(120_000), headers: { 'User-Agent': 'sample-library-builder' } });
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      writeFileSync(at, Buffer.from(await r.arrayBuffer()));
      break;
    } catch (e) { if (go === 4) throw e; await new Promise((f) => setTimeout(f, 1500 * go)); }
  }
  const b = readFileSync(at), hash = sha(b);
  if (known[url] && known[url].sha256 !== hash) throw new Error(`${url} is not the file it was.`);
  used[url] = { sha256: hash, bytes: b.length };
  return at;
}
/**
 * A file inside an archive, for makers who offer nothing else: `https://.../name.tar.xz#folder/file.wav`. The
 * recipe names the archive in `archives` with its SHA-256. Its list is checked first, and only the files that are
 * asked for are read out of it, each into a name of ours, so nothing in it decides where anything is written.
 */
const opened = new Map();
async function member(url) {
  const cut = url.indexOf('#'), pack = url.slice(0, cut), name = url.slice(cut + 1);
  if (!opened.has(pack)) opened.set(pack, (async () => {
    const at = await source(pack);
    if (used[pack].sha256 !== recipe.archives?.[pack]) throw new Error(`${pack} is not the archive the recipe names.`);
    const list = execFileSync('tar', ['-tvf', at], { encoding: 'utf8' }).trim().split('\n'), names = execFileSync('tar', ['-tf', at], { encoding: 'utf8' }).trim().split('\n');
    if (list.some((l) => !/^[-d]/.test(l)) || names.some((n) => n.startsWith('/') || n.split('/').includes('..'))) throw new Error(`${pack} holds links or paths that lead out of it.`);
    return { at, names: new Set(names) };
  })());
  const { at, names } = await opened.get(pack);
  if (!names.has(name)) throw new Error(`${name} is not in ${pack}`);
  const dir = `${at}.files`, out = join(dir, sha(name).slice(0, 24) + (name.match(/\.\w{2,4}$/)?.[0] ?? ''));
  if (!existsSync(out)) { mkdirSync(dir, { recursive: true }); writeFileSync(out, execFileSync('tar', ['-xOf', at, name], { maxBuffer: 2 ** 28 })); }
  return out;
}
const urls = [...new Set(recipe.files.map((f) => f.url))], paths = new Map();
await Promise.all(Array.from({ length: 6 }, async () => { for (let u = urls.shift(); u; u = urls.shift()) paths.set(u, await (u.includes('#') ? member(u) : source(u))); }));

// ---------- notes ----------
const NOISES = new Set(['release', 'pedal-down', 'pedal-up', 'fret', 'slide']);
const items = [], problems = [];
/** What is decoded once and cut many times. */
let last = { url: '', x: null };
const sound = (f) => { if (last.url !== `${f.url}|${f.channels ?? recipe.channels}`) last = { url: `${f.url}|${f.channels ?? recipe.channels}`, x: decode(paths.get(f.url), f.channels ?? recipe.channels) }; return last.x; };
for (const f of recipe.files) {
  let x;
  try { x = sound(f); } catch (e) { problems.push(String(e.message).slice(0, 200)); continue; }
  if (f.run) {
    const [lo, hi] = f.run, every = f.every ?? 1;
    if (f.strokes) {
      const at = strokesOf(x, lo, hi);
      for (const midi of f.only) if (at.has(midi)) items.push({ ...f, midi, x: slice(x, ...at.get(midi)) }); else problems.push(`${f.url.split('/').pop()}: no stroke found for key ${midi}`);
    } else try { (f.struck ? splitStruck(x, lo, hi - lo + 1) : splitRun(x, hi - lo + 1, f.split)).forEach(([a, b], i) => { if (f.only ? f.only.includes(lo + i) : (i + (f.phase ?? 0)) % every === 0 || (f.ends && (i === 0 || i === hi - lo))) items.push({ ...f, ...(f.tunes ? { tune: f.tunes[lo + i] } : {}), midi: lo + i, x: slice(x, a, b) }); }); } catch (e) { problems.push(`${f.url.split('/').pop()}: ${e.message}`); }
  } else items.push({ ...f, x: f.from !== undefined || f.to !== undefined ? slice(x, (f.from ?? 0) * RATE, (f.to ?? 1e6) * RATE) : x });
}

for (const it of items) {
  const o = { ...recipe.defaults, ...recipe.arts?.[it.art ?? 'sustain'], ...it }, noise = NOISES.has(it.art), name = `${it.url.split('/').pop()}${it.run ? ` ${it.midi}` : ''}`;
  it.name = name; it.o = o;
  const own = Array.isArray(o.ownLoop) ? o.ownLoop : o.ring || o.ownLoop ? loopOf(paths.get(it.url)) : null;
  if ((o.ring || o.ownLoop) && !own) { problems.push(`${name}: its maker set no loop`); it.drop = true; continue; }
  let x = highpass(o.ring ? ringOn(it.x, own, o.ring) : it.x, o.highpass ?? (noise || o.unpitched ? 30 : Math.max(20, 440 * 2 ** ((it.midi - 69) / 12) * 0.5)));
  const begin = o.keepStart ? 0 : onset(x, { slow: o.slow, hold: o.lowStart ? (1.5 * RATE) / (440 * 2 ** ((it.midi - 69) / 12)) : 0 });
  x = slice(x, begin, o.ownLoop ? own[1] + 64 : Math.min(ending(slice(x, begin, Infinity), o.floor) + begin, begin + (o.seconds ?? 8) * RATE));
  if (o.strike) { const late = strikes(x, o.strike); if (late) { x = slice(x, late, Infinity); fadeStart(x, 0.004); } }
  if (o.speak) { x = slice(x, speaks(x, o.speak), Infinity); fadeStart(x, o.speak * 0.6); }
  if (peak(x) < 1e-4 || x[0].length < RATE * 0.02) { problems.push(`${name}: silent`); it.drop = true; continue; }
  // How far out of tune it is, measured where it has settled. Trusted only when it is clear.
  if (!noise && !o.unpitched && o.tuneOver) {
    const m = mono(x), turns = o.loop ? tuneOf(m, ...o.tuneOver, it.midi) : undefined, comb = (turns?.sure ?? 0) > 0.6 ? undefined : combOf(m, ...o.tuneOver, it.midi);
    const t = comb ? { cents: comb.cents, sure: Math.min(1, comb.sure / 4) } : turns;
    it.cents = Math.round(t.cents); it.sure = t.sure;
    if (t.sure > 0.5 && Math.abs(t.cents) < 90) it.tune = +(-t.cents / 100).toFixed(3); else { it.tune = 0; problems.push(`${name}: pitch unclear (${t.sure.toFixed(2)}, ${it.cents} cents)`); }
    if (Math.abs(it.cents) > 40 && t.sure > 0.5) problems.push(`${name}: ${it.cents} cents away from key ${it.midi}`);
  } else if (!noise && !o.unpitched && o.tune === undefined) {
    const m = mono(x), at = Math.round((o.tuneAt ?? 0.15) * RATE), len = Math.min(0.5, (x[0].length / RATE - (o.tuneAt ?? 0.15)) * 0.5), p = len > 0.05 ? pitchOf(m, at, len, it.midi) : { sure: 0 };
    it.cents = Math.round((p.midi - it.midi) * 100); it.sure = p.sure;
    if (p.sure > 0.8 && Math.abs(p.midi - it.midi) < 0.9) it.tune = +(it.midi - p.midi).toFixed(3);
    else { it.tune = 0; problems.push(`${name}: pitch unclear (${p.sure.toFixed(2)})`); }
    if (Math.abs(it.cents) > 40 && p.sure > 0.8) problems.push(`${name}: ${it.cents} cents away from key ${it.midi}`);
  } else if (o.tune && o.tune !== 'sustain') it.tune = o.tune;
  // A loop its maker set goes round as it is. The onset was cut off before it.
  if (o.ownLoop) { it.loop = own.map((t) => +((t - begin) / RATE).toFixed(6)); x = x.map((c) => { const c2 = c.slice(0, own[1] - begin + 64); for (let i = 0; i < 64; i++) c2[own[1] - begin + i] = c[own[0] - begin + i]; return c2; }); }
  if (o.loop?.hold && !noise) {
    const l = holdLoop(x, { ...o.loop, from: o.loop.from ?? 0.8, midi: it.midi });
    if (l?.x) { x = l.x; it.loop = l.loop.map((t) => +t.toFixed(6)); } else problems.push(`${name}: no loop (${l ? JSON.stringify(l.said) : 'too short'})`);
  } else if (o.loop && !noise) {
    const secs = x[0].length / RATE, l = makeLoop(x, { from: o.loop.from ?? 0.8, to: Math.min(secs - 0.05, o.loop.to ?? secs * 0.85), least: o.loop.least, fade: o.loop.fade, period: RATE / (440 * 2 ** ((it.midi - 69) / 12)) });
    if (l && l.score > (o.loop.score ?? 0.55)) { x = l.x; it.loop = l.loop.map((t) => +t.toFixed(6)); } else problems.push(`${name}: no loop (${l ? l.score.toFixed(2) : 'too short'})`);
  }
  if (o.calm && !noise) x = calm(x, Math.max(2500, 440 * 2 ** ((it.midi - 69) / 12) * o.calm));
  if (!it.loop) fadeEnd(x, Math.min(o.fadeOut ?? 0.4, x[0].length / RATE / 3));
  fadeStart(x, o.slow ? 0.004 : 0.0008);
  it.loud = loudness(x, ...(o.judge ?? o.heard ?? [o.slow ? 0.25 : 0.01, noise || o.unpitched ? 0.15 : 0.5]));
  const p = peak(x), up = 0.985 / p;
  for (const c of x) for (let i = 0; i < c.length; i++) c[i] *= up;
  it.undo = -20 * Math.log10(up); it.done = x; it.x = null;
}
const good = items.filter((i) => !i.drop);
if (!good.length) { console.error(problems.join('\n')); process.exit(1); }

// A note too short to be measured is as far out as the long one that was fretted in the same place.
for (const i of good) if (i.o.tune === 'sustain') {
  const long = good.filter((j) => (j.art ?? 'sustain') === 'sustain' && j.cents !== undefined && (i.string === undefined || j.string === i.string)), near = Math.min(...long.map((j) => Math.abs(j.midi - i.midi))), all = long.filter((j) => Math.abs(j.midi - i.midi) === near).map((j) => j.tune).sort((a, b) => a - b);
  i.tune = near <= 2 ? all[all.length >> 1] : 0;
}

// ---------- loudness ----------
// Each layer is brought to one loudness, because the engine makes soft notes soft. Keys and takes keep most of
// the differences they were recorded with, without the strays of a long session. `against` is for short and damped notes of the same session: the hardest of
// them stays as far below that layer of the long ones as it was recorded, or a dead note would be as loud as a ringing one.
const REF = -20, layerOf = (i) => `${i.art ?? 'sustain'}|${i.vel?.join('-') ?? 'all'}|${recipe.keepLevels ? i.midi : ''}|${i.part ?? ''}`, median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const groups = Map.groupBy(good, layerOf), shift = new Map();
for (const [k, l] of groups) shift.set(k, REF - median(l.map((i) => i.loud)));
const below = new Map();
for (const [art, l] of Map.groupBy(good.filter((i) => i.o.against), (i) => i.art)) {
  const loud = (m) => median(m.map((i) => i.loud)), top = Math.max(...l.map((i) => i.vel?.[1] ?? 127));
  below.set(art, loud(good.filter((i) => (i.art ?? 'sustain') === 'sustain' && i.vel?.join() === l[0].o.against.join())) - loud(l.filter((i) => (i.vel?.[1] ?? 127) === top)));
}
const hardest = Math.min(...[...groups].filter(([k]) => k.startsWith('sustain')).map(([k]) => shift.get(k)));
const layersOf = (art) => [...groups.keys()].filter((k) => k.startsWith(`${art ?? 'sustain'}|`)), trends = new Map();
/** Loudness around a key in these layers, near ones counting most. */
function trend(layers, midi) {
  const key = `${layers.join()}@${midi}`;
  if (!trends.has(key)) { let sum = 0, all = 0; for (const k of layers) for (const j of groups.get(k)) { const w = Math.exp(-(((j.midi - midi) / 7) ** 2) / 2); sum += w * (j.loud + shift.get(k)); all += w; } trends.set(key, sum / all); }
  return trends.get(key);
}
// Evening out would hide two layers that were taken for each other.
for (const [k, l] of Map.groupBy(good.filter((i) => i.vel && !NOISES.has(i.art)), (i) => `${i.art ?? 'sustain'} ${recipe.keepLevels ? i.midi : ''}`)) {
  const by = [...Map.groupBy(l, (i) => i.vel[0])].sort((a, b) => a[0] - b[0]).map(([, t]) => Math.round(median(t.map((i) => i.loud))));
  if (by.some((v, i) => i && v < by[i - 1])) problems.push(`${k}: a harder layer was recorded softer (${by.join(', ')} dB)`);
}
// The pads of a kit keep a share of the differences between them that one microphone heard, by their hardest strokes.
// The rest is evened out, or a snare would drown a ride played in the same room.
const hard = recipe.balance && new Map([...Map.groupBy(good, (i) => i.midi)].map(([k, l]) => [k, Math.max(...[...Map.groupBy(l, layerOf).values()].map((t) => median(t.map((i) => i.loud))))]));
const pads = hard && ((k) => (hard.get(k) - hard.get(recipe.balance.key)) * recipe.balance.share);
for (const i of good) {
  const noise = NOISES.has(i.art), s = pads ? shift.get(layerOf(i)) + pads(i.midi) : noise && Number.isFinite(hardest) && !i.o.evenNoise ? hardest : shift.get(layerOf(i)) - (below.get(i.art) ?? 0);
  // Against its neighbours on the keyboard in the same layer.
  const near = groups.get(layerOf(i)).filter((j) => Math.abs(j.midi - i.midi) <= 7).map((j) => j.loud), odd = i.loud - median(near), even = typeof recipe.even === 'number' ? recipe.even : 0, keep = Math.max(-2, Math.min(2, odd * (recipe.keepOdd ?? 0.7))) * (1 - even / 2);
  // `even: true` in a recipe: one line of loudness across the keyboard for all layers of a way of playing, so that neither
  // a key nor a harder touch jumps. Of what sets a recording apart from its own layer, a little is kept.
  const line = recipe.even === true && !noise, apart = line ? i.loud + s - trend([layerOf(i)], i.midi) : 0;
  // As a number it is the share of the slower differences that is taken out as well: of a player who stood nearer to the
  // microphone for some keys, or of the several instruments (`part`) that one keyboard is put together from.
  const slow = (shift.get(layerOf(i)) + median(near) - REF) * even;
  i.gain = +(i.undo + (line ? trend(layersOf(i.art), i.midi) + Math.max(-0.8, Math.min(0.8, apart * 0.6)) - i.loud : s - (noise ? 0 : odd - keep + slow)) + (i.o.gain ?? 0)).toFixed(2);
}

// ---------- which keys each answers to ----------
const [low, high] = recipe.info.range, stretch = recipe.stretch ?? 5;
for (const l of Map.groupBy(good, (i) => `${i.art ?? 'sustain'}|${i.vel?.join('-') ?? ''}|${i.string ?? ''}|${i.stroke ?? ''}`).values()) {
  const roots = [...new Set(l.map((i) => i.midi))].sort((a, b) => a - b);
  // Where the other loudnesses were recorded further out, a layer leaves those keys to them: `reach` is how far it goes.
  const all = good.filter((i) => (i.art ?? '') === (l[0].art ?? '')).map((i) => i.midi), outer = recipe.reach === undefined ? null : [Math.min(...all), Math.max(...all)];
  for (const i of l) {
    if (i.keys) { [i.lo, i.hi] = i.keys; continue; }
    if (i.o.unpitched && !NOISES.has(i.art)) { i.lo = i.hi = i.midi; continue; }
    const k = roots.indexOf(i.midi);
    i.lo = k ? Math.floor((roots[k - 1] + i.midi) / 2) + 1 : Math.max(0, Math.min(low, i.midi), i.midi - stretch);
    i.hi = k + 1 < roots.length ? Math.floor((i.midi + roots[k + 1]) / 2) : Math.min(127, Math.max(high, i.midi), i.midi + stretch);
    if (outer && !k && i.midi > outer[0]) i.lo = Math.max(i.lo, i.midi - recipe.reach);
    if (outer && k === roots.length - 1 && i.midi < outer[1]) i.hi = Math.min(i.hi, i.midi + recipe.reach);
  }
}
// Both must change over at the same key, and the loudness that is left alone there answers to every harder stroke.
if (recipe.reach !== undefined) for (const l of Map.groupBy(good.filter((i) => i.vel && !NOISES.has(i.art)), (i) => i.art ?? 'sustain').values()) {
  const layers = [...Map.groupBy(l, (i) => i.vel[0])].sort((a, b) => a[0] - b[0]).map(([, t]) => t), span = (t) => Math.max(...t.map((i) => i.hi)) - Math.min(...t.map((i) => i.lo));
  const base = layers.reduce((a, t) => (span(t) > span(a) ? t : a)), home = (key) => base.find((i) => key >= i.lo && key <= i.hi);
  for (const t of layers) if (span(t) < span(base)) {
    const lo = Math.min(...t.map((i) => i.lo)), hi = Math.max(...t.map((i) => i.hi));
    for (const i of t) { if (i.lo === lo) i.lo = home(i.midi).lo; if (i.hi === hi) i.hi = home(i.midi).hi; }
  }
  layers.forEach((t, n) => { for (const i of t) { const next = layers.slice(n + 1).find((u) => u.some((j) => j.lo <= i.hi && j.hi >= i.lo)); i.vel = [i.vel[0], next ? next[0].vel[0] - 1 : 127]; } });
}

// ---------- files ----------
const rev = recipe.rev ?? 1, out = join(root, 'public/samples/lib', `${id}@${rev}`), bytes = {}, zones = [];
if (!dry) { rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true }); }
const names = new Set(), NOTE = ['c', 'cs', 'd', 'ds', 'e', 'f', 'fs', 'g', 'gs', 'a', 'as', 'b'];
good.sort((a, b) => (a.art ?? '').localeCompare(b.art ?? '') || a.midi - b.midi || (a.vel?.[0] ?? 0) - (b.vel?.[0] ?? 0) || (a.rr ?? 0) - (b.rr ?? 0));
const count = new Map();
for (const i of good) {
  // Takes are numbered from 0 without gaps, whatever the source called them.
  const same = `${i.art}|${i.midi}|${i.vel}|${i.string}|${i.stroke}`, rr = count.get(same) ?? 0;
  count.set(same, rr + 1);
  let name = [i.art ?? 'n', i.o.unpitched ? i.midi : `${NOTE[i.midi % 12]}${Math.floor(i.midi / 12) - 1}`, i.string !== undefined ? `s${i.string}` : '', i.stroke ?? '', i.vel ? `v${i.vel[1]}` : '', `r${rr}`].filter((x) => x !== '').join('-');
  while (names.has(name)) name += 'x';
  names.add(name);
  const file = `${name}.flac`, path = join(out, file);
  if (!dry) { encodeFlac(i.done, path, i.o.bits); bytes[file] = statSync(path).size; }
  i.done = null;
  // In a kit the same recording can stand in for other keys: `also` says for each how many semitones it is moved.
  for (const [k, moved] of [[null], ...Object.entries(i.also ?? {}).map(([k, m]) => [Number(k), m])]) zones.push({
    file, root: k === null ? i.midi : k - moved, ...(k === null && i.tune ? { tune: i.tune } : {}), lo: k ?? i.lo, hi: k ?? i.hi, ...(i.vel ? { vlo: i.vel[0], vhi: i.vel[1] } : {}), ...(rr || count.get(same) > 1 || i.rr ? { rr } : {}), ...(i.art ? { art: i.art } : {}),
    ...(i.string !== undefined ? { string: i.string } : {}), ...(i.stroke ? { stroke: i.stroke } : {}), gain: i.gain, ...(i.loop ? { loop: i.loop } : {}), ...(i.tier && i.tier > 1 ? { tier: i.tier } : {}), ...(i.choke ? { choke: i.choke } : {}), ...(i.pan ? { pan: i.pan } : {}),
  });
  // What has no pitch is the same recording at other keys too, so that it is hardly moved from how it was played.
  for (const [root, lo, hi] of i.spots ?? []) zones.push({ ...zones.at(-1), root, lo, hi });
}

// ---------- what it is, counted ----------
const notes = zones.filter((z) => !NOISES.has(z.art)), main = notes.filter((z) => (z.art ?? 'sustain') === (notes.some((n) => !n.art) ? 'sustain' : notes[0].art)), rootsOf = [...new Set(main.map((z) => z.root))].sort((a, b) => a - b);
const upTo = (t) => [...new Set(zones.filter((z) => (z.tier ?? 1) <= t).map((z) => z.file))].reduce((n, f) => n + (bytes[f] ?? 0), 0);
const most = (f) => Math.max(...[...Map.groupBy(main, f).values()].map((l) => l.length));
const info = {
  id, rev, ...recipe.info, articulations: [...new Set(notes.map((z) => z.art ?? 'sustain'))],
  layers: Math.max(...[...Map.groupBy(main, (z) => z.root).values()].map((l) => new Set(l.map((z) => z.vlo ?? 1)).size)), robins: most((z) => `${z.root}|${z.lo}|${z.vlo}|${z.string}|${z.stroke}`), recordings: new Set(zones.map((z) => z.file)).size,
  spacing: main.some((z) => z.lo !== z.hi) || rootsOf.length < 2 ? Math.max(1, ...rootsOf.slice(1).map((r, k) => r - rootsOf[k])) : 1,
  bytes: [upTo(1), upTo(2), upTo(3)], source: recipe.source, sound: recipe.sound,
};
if (!dry) {
  writeFileSync(join(out, 'zones.json'), JSON.stringify({ version: 1, zones, bytes }));
  mkdirSync(join(root, 'src/audio/library/sets'), { recursive: true });
  writeFileSync(join(root, 'src/audio/library/sets', `${id}.json`), `${JSON.stringify(info, null, 1)}\n`);
  mkdirSync(join(here, 'sources'), { recursive: true });
  writeFileSync(listPath, `${JSON.stringify({ id, source: recipe.source, files: used }, null, 1)}\n`);
}
const off = good.filter((i) => i.cents !== undefined).map((i) => i.cents);
console.log(JSON.stringify({ id, recordings: info.recordings, layers: info.layers, robins: info.robins, spacing: info.spacing, roots: `${rootsOf[0]}-${rootsOf.at(-1)}`, MB: info.bytes.map((b) => +(b / 1e6).toFixed(1)), loops: zones.filter((z) => z.loop).length, cents: off.length ? [Math.min(...off), Math.max(...off)] : null, gains: [Math.min(...zones.map((z) => z.gain)), Math.max(...zones.map((z) => z.gain))], problems: problems.length }));
for (const p of problems.slice(0, 25)) console.log(`  ${p}`);
