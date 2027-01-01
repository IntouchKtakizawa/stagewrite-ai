// Reads SoundFont 2 files. A file may be larger than memory and may be damaged or made to do harm, so only
// its tables are read at first, every number in them is checked before it is used, and the work is counted.
// Nothing is decoded here: a preset comes out as parts of the keyboard and the pieces of sound they play.

/** Something is wrong with the file, said for the user. */
export class FontError extends Error {}
const damaged = () => new FontError('This SoundFont is damaged or incomplete, so it cannot be read.');

export interface FontPreset { index: number; name: string; bank: number; program: number }
/** A piece of the file's sound, in samples from the start of all of it. Equal loop points mean that it does not go round. */
export interface Cut { sample: number; name: string; rate: number; start: number; end: number; loopStart: number; loopEnd: number }
export interface FontZone {
  low: number; high: number; soft: number; loud: number;
  root: number; /** Semitones, with fractions. */ tune: number;
  gain: number; pan: number;
  cut: Cut;
  /** The other side, when two recordings belong together. `cut` is then the left one. */
  right?: Cut;
  /** Seconds and hertz for the sampler, where they differ from its own. */
  params: Record<string, number>;
}
export interface FontVoice {
  zones: FontZone[];
  /** What this preset asks for that is left out, in plain words. */
  ignored: string[];
  /** Parts that could not be used, because their sound is missing or damaged. */
  broken: number;
  /** True when it has more parts than an instrument here can hold. */
  tooMany: boolean;
}

interface Piece { at: number; size: number }
interface Head { name: string; start: number; end: number; loopStart: number; loopEnd: number; rate: number; pitch: number; correction: number; link: number; type: number }
type Gens = Map<number, number>;
interface Bag { gens: Gens; target: number }
interface Bags { shared: Gens; list: Bag[] }
export interface SoundFont {
  file: Blob;
  name: string;
  /** What the maker says about rights and use. Empty when nothing is said. */
  rights: string;
  presets: FontPreset[];
  tables: Record<Table, DataView>;
  sound: Piece;
}

const SIZES = { phdr: 38, pbag: 4, pmod: 10, pgen: 4, inst: 22, ibag: 4, imod: 10, igen: 4, shdr: 46 } as const;
type Table = keyof typeof SIZES;
/** Tables count their records in 16 bits, and end with one that only marks the end. */
const MOST_RECORDS = 65_537;
const MOST_CHUNKS = 200;
/** Steps one preset may take. Real ones take a few thousand. */
const MOST_STEPS = 200_000;
export const MOST_ZONES = 1024;

const tag = (v: DataView, at: number) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
function text(v: DataView, at: number, length: number): string {
  let s = '';
  for (let i = at; i < Math.min(v.byteLength, at + length); i++) { const c = v.getUint8(i); if (!c) break; s += c < 32 || (c > 126 && c < 160) ? ' ' : String.fromCharCode(c); }
  return s.replace(/\s+/g, ' ').trim();
}
const read = async (file: Blob, at: number, size: number) => new DataView(await file.slice(at, at + size).arrayBuffer());

/** Pieces between two places in the file, by name. */
async function pieces(file: Blob, from: number, to: number, count: { n: number }): Promise<{ id: string; kind: string; at: number; size: number }[]> {
  const out = [];
  for (let at = from; at + 8 <= to;) {
    if (++count.n > MOST_CHUNKS) throw damaged();
    const v = await read(file, at, 12), id = tag(v, 0), size = v.getUint32(4, true);
    if (at + 8 + size > to) throw damaged();
    out.push({ id, kind: id === 'LIST' && size >= 4 ? tag(v, 8) : '', at: at + 8, size });
    at += 8 + size + (size & 1);
  }
  return out;
}

export async function openFont(file: Blob, fileName = 'SoundFont'): Promise<SoundFont> {
  if (file.size < 12) throw new FontError('This is not a SoundFont.');
  const top = await read(file, 0, 12);
  if (tag(top, 0) !== 'RIFF' || tag(top, 8) !== 'sfbk') throw new FontError('This is not a SoundFont. StageWrite reads files that end in .sf2.');
  const count = { n: 0 }, end = Math.min(file.size, 8 + top.getUint32(4, true));
  const lists = new Map<string, Map<string, Piece>>();
  for (const l of await pieces(file, 12, end, count)) if (l.kind && !lists.has(l.kind)) lists.set(l.kind, new Map((await pieces(file, l.at + 4, l.at + l.size, count)).map((p) => [p.id, p])));
  const info = lists.get('INFO'), data = lists.get('sdta'), pdta = lists.get('pdta');
  if (!pdta || !data) throw damaged();
  const version = info?.get('ifil');
  if (version && version.size >= 2 && (await read(file, version.at, 2)).getUint16(0, true) === 3) throw new FontError('This SoundFont is compressed (SF3). StageWrite reads SF2 files only. A SoundFont editor can save it as SF2.');
  const sound = data.get('smpl');
  if (!sound) throw new FontError('This SoundFont holds no sound of its own. It needs the sounds of a sound card.');
  const tables = {} as Record<Table, DataView>;
  for (const id of Object.keys(SIZES) as Table[]) {
    const p = pdta.get(id), size = SIZES[id];
    // Which modulators there are is only told to the user, so a file without a usable list of them still plays.
    const sure = id !== 'pmod' && id !== 'imod', whole = !!p && !(p.size % size) && p.size / size <= MOST_RECORDS;
    if (!whole && !sure) { tables[id] = new DataView(new ArrayBuffer(0)); continue; }
    if (!whole || (sure && p.size < size * 2)) throw damaged();
    tables[id] = await read(file, p.at, p.size);
    if (tables[id].byteLength !== p.size) throw damaged();
  }
  const say = async (id: string) => { const p = info?.get(id); return p ? text(await read(file, p.at, Math.min(p.size, 4000)), 0, 4000) : ''; };
  const presets: FontPreset[] = [];
  for (let i = 0; i < tables.phdr.byteLength / 38 - 1; i++) presets.push({ index: i, name: text(tables.phdr, i * 38, 20) || `Preset ${i + 1}`, program: tables.phdr.getUint16(i * 38 + 20, true), bank: tables.phdr.getUint16(i * 38 + 22, true) });
  presets.sort((a, b) => a.bank - b.bank || a.program - b.program);
  return { file, name: await say('INAM') || fileName.replace(/\.[^.]*$/, ''), rights: [await say('ICOP'), await say('ICMT')].filter(Boolean).join(' '), presets, tables, sound };
}

// ---------- generators ----------

const G = {
  startFine: 0, endFine: 1, loopStartFine: 2, loopEndFine: 3, startCoarse: 4, lfoPitch: 5, vibPitch: 6, envPitch: 7, cutoff: 8, reso: 9, lfoCutoff: 10, envCutoff: 11, endCoarse: 12, lfoLevel: 13, chorus: 15, reverb: 16, pan: 17,
  delay: 33, attack: 34, hold: 35, decay: 36, sustain: 37, release: 38, keyHold: 39, keyDecay: 40, instrument: 41, keys: 43, vels: 44, loopStartCoarse: 45, key: 46, level: 48, loopEndCoarse: 50,
  coarse: 51, fine: 52, sample: 53, modes: 54, scale: 56, choke: 57, root: 58,
} as const;
/** Values where a preset and its instrument say nothing. Whatever is not here is 0. */
const DEFAULT: Readonly<Record<number, number>> = { [G.cutoff]: 13500, [G.delay]: -12000, [G.attack]: -12000, [G.hold]: -12000, [G.decay]: -12000, [G.release]: -12000, [G.scale]: 100, [G.key]: -1, [G.root]: -1 };
/** Only an instrument may set these. */
const OWN: ReadonlySet<number> = new Set([G.startFine, G.endFine, G.loopStartFine, G.loopEndFine, G.startCoarse, G.endCoarse, G.loopStartCoarse, G.loopEndCoarse, G.key, G.modes, G.choke, G.root]);
const LEFT_OUT: [string, readonly number[]][] = [['vibrato and tremolo', [G.lfoPitch, G.vibPitch, G.lfoLevel, G.lfoCutoff]], ['filter and pitch envelopes', [G.envPitch, G.envCutoff]], ['filter resonance', [G.reso]], ['its own chorus and reverb', [G.chorus, G.reverb]]];

function bagsOf(f: SoundFont, heads: 'phdr' | 'inst', index: number, spend: (n?: number) => void): Bags {
  const [bag, gen, at, target] = heads === 'phdr' ? [f.tables.pbag, f.tables.pgen, 24, G.instrument] as const : [f.tables.ibag, f.tables.igen, 20, G.sample] as const;
  const head = f.tables[heads], size = SIZES[heads], from = head.getUint16(index * size + at, true), to = head.getUint16((index + 1) * size + at, true);
  if (from > to || to >= bag.byteLength / 4) throw damaged();
  const out: Bags = { shared: new Map(), list: [] };
  for (let b = from; b < to; b++) {
    const g0 = bag.getUint16(b * 4, true), g1 = bag.getUint16(b * 4 + 4, true), gens: Gens = new Map();
    if (g0 > g1 || g1 >= gen.byteLength / 4) throw damaged();
    spend(1 + g1 - g0);
    let hit = -1;
    // What follows the instrument or the sample of a part does not count.
    for (let g = g0; g < g1 && hit < 0; g++) { const id = gen.getUint16(g * 4, true); if (id === target) hit = gen.getUint16(g * 4 + 2, true); else gens.set(id, id === G.keys || id === G.vels ? gen.getUint16(g * 4 + 2, true) : gen.getInt16(g * 4 + 2, true)); }
    if (hit >= 0) out.list.push({ gens, target: hit });
    // The first part may hold what all the others share. Any other part without a sound means nothing.
    else if (b === from) out.shared = gens;
  }
  return out;
}

function headOf(f: SoundFont, i: number): Head | null {
  const v = f.tables.shdr, at = i * 46;
  if (at + 46 > v.byteLength - 46) return null;
  return { name: text(v, at, 20), start: v.getUint32(at + 20, true), end: v.getUint32(at + 24, true), loopStart: v.getUint32(at + 28, true), loopEnd: v.getUint32(at + 32, true), rate: v.getUint32(at + 36, true), pitch: v.getUint8(at + 40), correction: v.getInt8(at + 41), link: v.getUint16(at + 42, true), type: v.getUint16(at + 44, true) };
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const seconds = (cents: number) => 2 ** (clamp(cents, -16000, 8000) / 1200);
const range = (g: number | undefined): [number, number] => (g === undefined ? [0, 127] : [g & 127, (g >> 8) & 127]);

/** One preset, with its parts worked out as the format says: what an instrument sets is a value, and what a preset sets is added to it. */
export function readPreset(f: SoundFont, index: number): FontVoice {
  let steps = 0;
  const spend = (n = 1) => { steps += n; if (steps > MOST_STEPS) throw new FontError('This sound of the SoundFont is too complicated to be a real one, so it was not read.'); };
  const preset = bagsOf(f, 'phdr', index, spend), instruments = new Map<number, Bags>(), heads = new Map<number, Head | null>();
  const total = Math.floor(f.sound.size / 2), out: FontVoice = { zones: [], ignored: [], broken: 0, tooMany: false }, left = new Set<string>(), linked = new Map<FontZone, number>();
  for (const pz of preset.list) {
    if (pz.target >= f.tables.inst.byteLength / 22 - 1) { out.broken++; continue; }
    let inst = instruments.get(pz.target);
    if (!inst) instruments.set(pz.target, inst = bagsOf(f, 'inst', pz.target, spend));
    for (const iz of inst.list) {
      spend();
      const given = (id: number) => iz.gens.get(id) ?? inst.shared.get(id), added = (id: number) => pz.gens.get(id) ?? preset.shared.get(id);
      const get = (id: number) => (given(id) ?? DEFAULT[id] ?? 0) + (OWN.has(id) ? 0 : added(id) ?? 0);
      const [k0, k1] = range(given(G.keys)), [p0, p1] = range(added(G.keys)), [v0, v1] = range(given(G.vels)), [w0, w1] = range(added(G.vels));
      const low = Math.max(k0, p0), high = Math.min(k1, p1), soft = Math.max(v0, w0), loud = Math.min(v1, w1);
      if (low > high || soft > loud) continue;
      if (!heads.has(iz.target)) heads.set(iz.target, headOf(f, iz.target));
      const s = heads.get(iz.target);
      if (s && s.type & 0x10) throw new FontError('The sounds in this SoundFont are compressed (SF3). StageWrite reads SF2 files only.');
      const start = s ? s.start + get(G.startFine) + 32768 * get(G.startCoarse) : 0, end = s ? s.end + get(G.endFine) + 32768 * get(G.endCoarse) : 0;
      // The other checks keep a wrong length from asking for more than the file holds.
      if (!s || s.type & 0x8000 || start < 0 || end > total || end - start < 8 || s.rate < 400 || s.rate > 192_000) { out.broken++; continue; }
      let loopStart = s.loopStart + get(G.loopStartFine) + 32768 * get(G.loopStartCoarse), loopEnd = s.loopEnd + get(G.loopEndFine) + 32768 * get(G.loopEndCoarse);
      if (!(get(G.modes) & 1) || loopStart < start || loopEnd > end || loopEnd - loopStart < 8) loopStart = loopEnd = start;
      const cut: Cut = { sample: iz.target, name: s.name || `Sound ${iz.target + 1}`, rate: s.rate, start, end, loopStart, loopEnd };

      for (const [what, ids] of LEFT_OUT) if (ids.some((id) => get(id))) left.add(what);
      if (seconds(get(G.delay)) > 0.01) left.add('delayed starts');
      const middle = clamp(60, low, high), byKey = (id: number) => 2 ** (((60 - middle) * get(id)) / 1200);
      const sustain = 10 ** (-clamp(get(G.sustain), 0, 1440) / 200), hold = seconds(get(G.hold)) * byKey(G.keyHold), decay = seconds(get(G.decay)) * byKey(G.keyDecay);
      const params: Record<string, number> = { xfade: 0 };
      if (get(G.attack) > -9000) params.attack = clamp(seconds(get(G.attack)), 0, 10);
      if (sustain < 0.999) {
        params.sustain = sustain < 0.001 ? 0 : sustain;
        // Times are for a fall of 100 dB. The sampler falls by 26 dB in its decay, and by 69 dB in its release.
        params.decay = clamp(0.26 * (1 - sustain) * decay + (hold > 0.01 ? hold : 0), 0.005, 10);
      }
      params.release = clamp(0.69 * seconds(get(G.release)), 0.005, 10);
      if (get(G.cutoff) < 13400) params.lowpass = clamp(8.176 * 2 ** (get(G.cutoff) / 1200), 20, 20000);
      if (get(G.choke) > 0) params.choke = clamp(get(G.choke), 1, 127);

      const root = get(G.root) >= 0 && get(G.root) <= 127 ? get(G.root) : s.pitch <= 127 ? s.pitch : 60, tune = get(G.coarse) + (get(G.fine) + s.correction) / 100, scale = get(G.scale), key = get(G.key);
      // The level is taken at four tenths, as the sound cards this format comes from did and players still do.
      const shared = { soft, loud, gain: clamp(10 ** ((-0.4 * get(G.level)) / 200), 0, 8), pan: clamp(get(G.pan) / 500, -1, 1), cut, params };
      const part = (from: number, to: number, r: number, t: number) => {
        // Whole semitones go to the root note, because the sampler tunes by two octaves at most.
        const whole = clamp(r - Math.round(t), 0, 127), z: FontZone = { ...shared, low: from, high: to, root: whole, tune: clamp(t - (r - whole), -48, 48) };
        if (out.zones.length >= MOST_ZONES) { out.tooMany = true; return; }
        out.zones.push(z); linked.set(z, s.link);
      };
      if (scale === 100 && key < 0) part(low, high, root, tune);
      // Keys that do not go up in semitones get a part each.
      else for (let k = low; k <= high; k++) { spend(); part(k, k, k, (((key >= 0 && key <= 127 ? key : k) - root) * scale) / 100 + tune); }
    }
  }
  if (f.tables.pmod.byteLength > 10 || f.tables.imod.byteLength > 10) left.add('changes to how velocity and controllers act');
  out.zones = pairUp(out.zones, linked);
  out.ignored = [...left];
  return out;
}

/** Left and right that only differ in their recording become one part with a stereo sound. */
function pairUp(zones: FontZone[], linked: ReadonlyMap<FontZone, number>): FontZone[] {
  const same = (z: FontZone) => { const { cut: c, pan: _pan, right: _right, ...rest } = z; return JSON.stringify([rest, c.rate, c.end - c.start, c.loopStart - c.start, c.loopEnd - c.start]); };
  const rights = new Map<string, FontZone[]>(), used = new Set<FontZone>();
  for (const z of zones) if (z.pan >= 0.9) { const k = `${z.cut.sample}|${same(z)}`, l = rights.get(k); if (l) l.push(z); else rights.set(k, [z]); }
  const merged = zones.map((z) => {
    if (z.pan > -0.9) return z;
    const r = rights.get(`${linked.get(z)}|${same(z)}`)?.pop();
    if (!r) return z;
    used.add(r);
    return { ...z, pan: 0, right: r.cut };
  });
  return merged.filter((z) => !used.has(z));
}

// ---------- the sound itself ----------

/** A loop shorter than this is written out several times. Its ends fall between samples once it is played at another rate, which would put a short one out of tune. */
const SHORTEST_LOOP = 0.25;
/** Samples after the end of a loop, for reading between samples there. */
const AFTER = 64;

/** One name for each different piece, so that parts can share it. */
export const cutKey = (z: Pick<FontZone, 'cut' | 'right'>) => [z.cut, z.right].map((c) => (c ? `${c.sample}.${c.start}.${c.end}.${c.loopStart}.${c.loopEnd}` : '')).join('|');
const plan = (c: Cut) => {
  const loop = c.loopEnd - c.loopStart;
  if (!loop) return { head: c.end - c.start, loop: 0, times: 0, frames: c.end - c.start };
  const head = c.loopStart - c.start, times = Math.max(1, Math.ceil((SHORTEST_LOOP * c.rate) / loop));
  return { head, loop, times, frames: head + loop * times + AFTER };
};

/** Bytes that are kept on the device, and bytes of memory while a song with it is open and plays at `rate`. */
export function sizeOf(zones: readonly FontZone[], rate = 48000): { stored: number; memory: number } {
  const all = new Map(zones.map((z) => [cutKey(z), z]));
  let stored = 0, memory = 0;
  for (const z of all.values()) { const sides = z.right ? 2 : 1, { frames } = plan(z.cut); stored += 44 + frames * 2 * sides; memory += (frames * rate * 4 * sides) / z.cut.rate; }
  return { stored, memory };
}

export interface Piece16 { channels: Int16Array<ArrayBuffer>[]; rate: number; /** Seconds. */ loopStart: number; loopEnd: number }
export async function readCut(f: SoundFont, z: Pick<FontZone, 'cut' | 'right'>): Promise<Piece16> {
  const side = async (c: Cut) => {
    const v = await read(f.file, f.sound.at + c.start * 2, (c.end - c.start) * 2), n = v.byteLength >> 1, p = plan(c), out = new Int16Array(p.frames);
    if (n < c.end - c.start) throw damaged();
    for (let i = 0; i < p.frames; i++) out[i] = v.getInt16(2 * (i < p.head || !p.loop ? i : p.head + ((i - p.head) % p.loop)), true);
    return out;
  };
  const p = plan(z.cut), channels = [await side(z.cut)];
  if (z.right) channels.push(await side(z.right));
  return { channels, rate: z.cut.rate, loopStart: p.loop ? p.head / z.cut.rate : 0, loopEnd: p.loop ? (p.head + p.loop * p.times) / z.cut.rate : 0 };
}

/** A WAV file with exactly these samples. */
export function wav16({ channels, rate }: Pick<Piece16, 'channels' | 'rate'>): ArrayBuffer {
  const n = channels[0].length, sides = channels.length, bytes = n * sides * 2, v = new DataView(new ArrayBuffer(44 + bytes));
  const put = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  put(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); put(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, sides, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * sides * 2, true); v.setUint16(32, sides * 2, true); v.setUint16(34, 16, true); put(36, 'data'); v.setUint32(40, bytes, true);
  for (let c = 0; c < sides; c++) for (let i = 0; i < n; i++) v.setInt16(44 + (i * sides + c) * 2, channels[c][i], true);
  return v.buffer;
}
