// What a WAV file says about the sound in it: the key it was played on and its loop (`smpl`), marked places (`cue `), and
// its tempo (`acid`, or the comment that StageWrite writes). Programs that make samples leave these behind.

export interface WavInfo {
  /** MIDI note that plays the sound as it is, with cents as a fraction. */
  root?: number;
  /** Shares of the sound, 0..1, the end not included. */
  loop?: { start: number; end: number };
  /** Marked places as shares of the sound, in order. */
  cues?: number[];
  /** Beats a minute. */
  bpm?: number;
}

const OWN_TEMPO = /^(\d{2,3}(?:\.\d+)?) BPM\b/;

/** Null when the file is not a WAV or says nothing. Values that cannot be right are left out. */
export function readWavInfo(file: ArrayBuffer): WavInfo | null {
  const v = new DataView(file), size = v.byteLength;
  const tag = (at: number) => (at + 4 <= size ? String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3)) : '');
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
  const chunks = new Map<string, { at: number; length: number }>();
  let comment = '';
  for (let at = 12; at + 8 <= size;) {
    // A recorder that was cut off leaves a length that is longer than the file.
    const id = tag(at), said = v.getUint32(at + 4, true), length = Math.min(said, size - at - 8);
    if (id === 'LIST' && tag(at + 8) === 'INFO') for (let k = at + 12; k + 8 <= at + 8 + length;) {
      const n = v.getUint32(k + 4, true);
      if (tag(k) === 'ICMT') comment = new TextDecoder().decode(new Uint8Array(file, k + 8, Math.max(0, Math.min(n, size - k - 8)))).replace(/\0.*$/s, '');
      k += 8 + n + (n & 1);
    } else if (!chunks.has(id)) chunks.set(id, { at: at + 8, length });
    at += 8 + said + (said & 1);
  }
  const fmt = chunks.get('fmt '), data = chunks.get('data'), block = fmt && fmt.length >= 14 ? v.getUint16(fmt.at + 12, true) : 0;
  if (!data || !block) return null;
  const frames = Math.floor(data.length / block), out: WavInfo = {};
  if (!frames) return null;

  const smpl = chunks.get('smpl');
  if (smpl && smpl.length >= 36) {
    const note = v.getUint32(smpl.at + 12, true), cents = v.getUint32(smpl.at + 16, true) / 2 ** 32, loops = v.getUint32(smpl.at + 28, true);
    // Many programs write the chunk for the loop alone and leave the note at nought.
    if (note > 0 && note < 128) out.root = note + (cents >= 0.005 && note < 127 ? Math.round(cents * 100) / 100 : 0);
    if (loops && smpl.length >= 60) {
      // The sample at the end is played too.
      const start = v.getUint32(smpl.at + 44, true), end = v.getUint32(smpl.at + 48, true) + 1;
      if (start < end && end <= frames && end - start > 1) out.loop = { start: start / frames, end: end / frames };
    }
  }
  const cue = chunks.get('cue ');
  if (cue && cue.length >= 4) {
    const count = Math.min(v.getUint32(cue.at, true), Math.floor((cue.length - 4) / 24)), places = new Set<number>();
    for (let i = 0; i < count; i++) { const frame = v.getUint32(cue.at + 4 + i * 24 + 20, true); if (frame < frames) places.add(frame); }
    if (places.size) out.cues = [...places].sort((a, b) => a - b).map((f) => f / frames);
  }
  const acid = chunks.get('acid'), rate = v.getUint32(fmt!.at + 4, true), seconds = frames / (rate || 44100);
  if (acid && acid.length >= 24) {
    const flags = v.getUint32(acid.at, true), beats = v.getUint32(acid.at + 12, true), tempo = v.getFloat32(acid.at + 20, true);
    if (flags & 2 && out.root === undefined) { const note = v.getUint16(acid.at + 4, true); if (note > 0 && note < 128) out.root = note; }
    // One-shots have a tempo in the chunk that means nothing. The number of beats is exact, the tempo beside it often rounded.
    if (!(flags & 1)) {
      const counted = beats ? (beats * 60) / seconds : 0, bpm = counted && Math.abs(counted - tempo) < 1 ? counted : tempo;
      if (bpm >= 20 && bpm <= 400) out.bpm = Math.round(bpm * 100) / 100;
    }
  }
  const own = OWN_TEMPO.exec(comment);
  if (out.bpm === undefined && own && Number(own[1]) >= 20 && Number(own[1]) <= 400) out.bpm = Number(own[1]);
  return Object.keys(out).length ? out : null;
}
