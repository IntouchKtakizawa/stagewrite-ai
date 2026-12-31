// Writes small SoundFont files for tests, from the description of the format.

/** Generators by number. A pair is a range. */
export type Gen = [id: number, value: number | [number, number]];
export interface FontPart { gens?: Gen[]; /** Which instrument or sample. Left out for the part that all others share. */ use?: number }
export interface FontSample { name: string; rate: number; data: ArrayLike<number>; loop?: [number, number]; pitch?: number; correction?: number; link?: number; type?: number }
export interface FontSpec {
  name?: string; rights?: string; version?: number;
  samples: FontSample[];
  instruments: FontPart[][];
  presets: { name: string; bank?: number; program?: number; parts: FontPart[] }[];
}

class Bytes {
  list: number[] = [];
  u8(...v: number[]) { for (const x of v) this.list.push(x & 255); return this; }
  u16(v: number) { return this.u8(v, v >> 8); }
  u32(v: number) { return this.u8(v, v >> 8, v >> 16, v >> 24); }
  text(s: string, size = s.length) { for (let i = 0; i < size; i++) this.u8(i < s.length ? s.charCodeAt(i) : 0); return this; }
  add(b: Bytes) { for (const x of b.list) this.list.push(x); return this; }
}
const chunk = (id: string, body: Bytes) => { const b = new Bytes().text(id).u32(body.list.length).add(body); return body.list.length & 1 ? b.u8(0) : b; };
const list = (id: string, ...parts: Bytes[]) => chunk('LIST', parts.reduce((b, p) => b.add(p), new Bytes().text(id)));

/** Samples are -1..1. Changing `spec` makes damaged files too. */
export function makeSf2(spec: FontSpec): Uint8Array<ArrayBuffer> {
  const smpl = new Bytes(), shdr = new Bytes();
  let at = 0;
  for (const s of spec.samples) {
    const [l0, l1] = s.loop ?? [0, 0], n = s.data.length;
    for (let i = 0; i < n; i++) smpl.u16(Math.round(Math.max(-1, Math.min(1, s.data[i])) * 32767));
    for (let i = 0; i < 46; i++) smpl.u16(0);
    shdr.text(s.name, 20).u32(at).u32(at + n).u32(at + l0).u32(at + l1).u32(s.rate).u8(s.pitch ?? 60, s.correction ?? 0).u16(s.link ?? 0).u16(s.type ?? 1);
    at += n + 46;
  }
  shdr.text('EOS', 20).add(new Bytes().text('', 26));
  const side = (parts: FontPart[][], target: number) => {
    const bag = new Bytes(), gen = new Bytes(), starts: number[] = [];
    let bags = 0, gens = 0;
    for (const p of parts) {
      starts.push(bags);
      for (const { gens: g = [], use } of p) {
        bag.u16(gens).u16(0); bags++;
        const all: Gen[] = use === undefined ? g : [...g, [target, use]];
        for (const [id, v] of all) { gen.u16(id); if (Array.isArray(v)) gen.u8(v[0], v[1]); else gen.u16(v); gens++; }
      }
    }
    starts.push(bags); bag.u16(gens).u16(0); gen.u32(0);
    return { bag, gen, starts };
  };
  const p = side(spec.presets.map((x) => x.parts), 41), i = side(spec.instruments, 53), phdr = new Bytes(), inst = new Bytes();
  [...spec.presets, { name: 'EOP', bank: 0, program: 0 }].forEach((x, n) => phdr.text(x.name, 20).u16(x.program ?? 0).u16(x.bank ?? 0).u16(p.starts[n]).u32(0).u32(0).u32(0));
  [...spec.instruments.map((_, n) => `Instrument ${n}`), 'EOI'].forEach((name, n) => inst.text(name, 20).u16(i.starts[n]));
  const mod = () => new Bytes().text('', 10);
  const body = new Bytes().text('sfbk')
    .add(list('INFO', chunk('ifil', new Bytes().u16(spec.version ?? 2).u16(1)), chunk('INAM', new Bytes().text(`${spec.name ?? 'Test font'}\0`)), ...(spec.rights ? [chunk('ICOP', new Bytes().text(`${spec.rights}\0`))] : [])))
    .add(list('sdta', chunk('smpl', smpl)))
    .add(list('pdta', chunk('phdr', phdr), chunk('pbag', p.bag), chunk('pmod', mod()), chunk('pgen', p.gen), chunk('inst', inst), chunk('ibag', i.bag), chunk('imod', mod()), chunk('igen', i.gen), chunk('shdr', shdr)));
  return Uint8Array.from(chunk('RIFF', body).list);
}
/** One cycle, or many, of a sine. */
export const sine = (hz: number, rate: number, samples: number, amp = 0.5) => Float32Array.from({ length: samples }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));
