// What a sound file says about itself, in the form each kind of file has for it.

/** Empty fields are left out of the file. */
export interface Tags {
  title?: string;
  artist?: string;
  /** Beats per minute, for a file that has one tempo throughout. */
  bpm?: number;
  /** For programs that show a comment, such as the metre and the key. */
  comment?: string;
  /** Places with a name, in seconds from the start of the file. */
  places?: readonly { at: number; name: string }[];
}

const MADE_WITH = 'StageWrite Studio';
const utf8 = (s: string) => new TextEncoder().encode(s);
export const latin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

export function joined(parts: readonly (Uint8Array | readonly number[])[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
export const u32le = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
export const u32be = (n: number) => u32le(n).reverse();

/** Vorbis comments, which FLAC and Opus share. */
export function vorbisComments(t: Tags): Uint8Array<ArrayBuffer> {
  const lines = Object.entries({ TITLE: t.title, ARTIST: t.artist, BPM: t.bpm, COMMENT: t.comment }).filter(([, v]) => v).map(([k, v]) => utf8(`${k}=${v}`));
  const maker = utf8(MADE_WITH);
  return joined([u32le(maker.length), maker, u32le(lines.length), ...lines.flatMap((l) => [u32le(l.length), l])]);
}

/** One piece of a WAV file. Pieces begin at even places. */
const chunk = (id: string, data: Uint8Array) => joined([latin(id), u32le(data.length), data, data.length % 2 ? [0] : []]);
const text = (s: string) => joined([utf8(s), [0]]);

/** Title, artist and named places of a WAV file, to go after its sound. Empty when there is nothing to say. */
export function wavInfo(t: Tags | undefined, rate: number, frames: number): Uint8Array<ArrayBuffer> {
  if (!t) return new Uint8Array();
  const comment = [t.bpm ? `${t.bpm} BPM` : '', t.comment ?? ''].filter(Boolean).join(', ');
  const info = Object.entries({ INAM: t.title, IART: t.artist, ICMT: comment }).filter(([, v]) => v).map(([id, v]) => chunk(id, text(v!)));
  const out: Uint8Array[] = info.length ? [chunk('LIST', joined([latin('INFO'), ...info, chunk('ISFT', text(MADE_WITH))]))] : [];
  const places = (t.places ?? []).map((p) => ({ name: p.name, frame: Math.round(p.at * rate) })).filter((p) => p.frame >= 0 && p.frame < frames);
  if (places.length) {
    out.push(chunk('cue ', joined([u32le(places.length), ...places.map((p, i) => [...u32le(i + 1), ...u32le(p.frame), ...latin('data'), ...u32le(0), ...u32le(0), ...u32le(p.frame)])])));
    out.push(chunk('LIST', joined([latin('adtl'), ...places.map((p, i) => chunk('labl', joined([u32le(i + 1), text(p.name)])))])));
  }
  return joined(out);
}

const atom = (name: string, ...parts: (Uint8Array | readonly number[])[]) => { const data = joined(parts); return joined([u32be(data.length + 8), latin(name), data]); };
/** The `udta` part of an M4A file, as iTunes writes it. */
export function mp4Tags(t: Tags): Uint8Array<ArrayBuffer> {
  const item = (name: string, kind: number, data: Uint8Array | readonly number[]) => atom(name, atom('data', u32be(kind), u32be(0), data));
  const items = Object.entries({ '\u00a9nam': t.title, '\u00a9ART': t.artist, '\u00a9cmt': t.comment, '\u00a9too': MADE_WITH }).filter(([, v]) => v).map(([k, v]) => item(k, 1, utf8(v!)));
  if (t.bpm) items.push(item('tmpo', 21, [(Math.round(t.bpm) >> 8) & 255, Math.round(t.bpm) & 255]));
  return atom('udta', atom('meta', u32be(0), atom('hdlr', u32be(0), u32be(0), latin('mdirappl'), u32be(0), u32be(0), [0]), atom('ilst', ...items)));
}

/** ID3, version 2.3 because every player knows that one, to go before the sound of an MP3 file. */
export function id3Tags(t: Tags): Uint8Array<ArrayBuffer> {
  // Latin letters in one byte each, anything else as UTF-16: this version has no UTF-8. C1 controls are no letters.
  const wide = (s: string) => /[^\0-\x7f\xa0-\xff]/.test(s);
  const utf16 = (s: string) => joined([[0xff, 0xfe], Uint8Array.from({ length: s.length * 2 }, (_, i) => (s.charCodeAt(i >> 1) >> (i % 2 ? 8 : 0)) & 255)]);
  const frame = (id: string, ...parts: (Uint8Array | readonly number[])[]) => { const data = joined(parts); return joined([latin(id), u32be(data.length), [0, 0], data]); };
  const written = (s: string) => (wide(s) ? utf16(s) : latin(s));
  const frames = Object.entries({ TIT2: t.title, TPE1: t.artist, TBPM: t.bpm ? `${Math.round(t.bpm)}` : '', TSSE: MADE_WITH }).filter(([, v]) => v).map(([id, v]) => frame(id, [wide(v!) ? 1 : 0], written(v!)));
  // A comment has a language and a short name, which is empty here and ends in a zero of its own width.
  if (t.comment) { const w = wide(t.comment); frames.push(frame('COMM', [w ? 1 : 0], latin('eng'), w ? [0xff, 0xfe, 0, 0] : [0], written(t.comment))); }
  const size = frames.reduce((n, f) => n + f.length, 0);
  // Only this size is written in sevens of bits, so that no player takes it for sound.
  return joined([latin('ID3'), [3, 0, 0], [21, 14, 7, 0].map((k) => (size >> k) & 127), ...frames]);
}
