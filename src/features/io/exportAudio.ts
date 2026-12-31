// Audio exports as the dialog offers them: one mix, or one file for each part of it.
import { layoutSong, type Arrangement } from '../../audio/arrange';
import { metresLabel } from '../../music/metre';
import { mixLevels } from '../../audio/mix';
import { measure, renderPcm, tailOf, type RenderOptions } from '../../audio/renderAudio';
import { busesThatReact, stemNames, stemsOf, type StemKind } from '../../audio/stems';
import { encodeWav, wavBytes, type BitDepth } from '../../audio/wav';
import { tempoOf } from '../../music/tempo';
import type { Project } from '../../state/schema';
import { ArchiveWriter, ARCHIVE_MAX, tooLargeMessage } from './archive';

export interface AudioSettings {
  rate: 44100 | 48000;
  bits: BitDepth;
  /** Ticks, or null for the whole song. */
  range: { start: number; end: number } | null;
  /** Keep the end until everything has rung out, or stop exactly on the bar line so that the file can be looped. */
  ring: boolean;
}
export interface Work { signal?: AbortSignal; onProgress?: (share: number) => void }

export const dB = (x: number) => 20 * Math.log10(x);
/** '3.2 dB' */
export const dbText = (x: number) => `${Math.abs(dB(x)).toFixed(1)} dB`;
/** Where the loudest sample ends up when a file is normalised, or turned down to fit. */
export const NORMAL_PEAK = 10 ** (-1 / 20), FIT_PEAK = 10 ** (-0.1 / 20);

const optionsOf = (p: Project, s: AudioSettings, work: Work): RenderOptions => ({
  bpm: p.bpm, humanize: p.playback.humanize, mix: mixLevels(p), project: p, sampleRate: s.rate, bits: s.bits,
  range: s.range ?? undefined, tail: s.ring ? undefined : 0, signal: work.signal, onProgress: work.onProgress,
});

/** Seconds of the finished file: the music, and what rings after it. */
export function lengthOf(p: Project, arr: Pick<Arrangement, 'total'>, s: Pick<AudioSettings, 'range' | 'ring'>): { music: number; tail: number } {
  const tempo = tempoOf(p);
  return { music: s.range ? tempo.between(s.range.start, Math.min(arr.total, s.range.end)) : tempo.seconds(arr.total), tail: s.ring ? tailOf(p) : 0 };
}

export interface Mix { pcm: Float32Array<ArrayBuffer>[]; peak: number; over: number }
export async function renderMix(p: Project, arr: Arrangement, s: AudioSettings, work: Work = {}): Promise<Mix> {
  const pcm = await renderPcm(arr, optionsOf(p, s, work));
  return { pcm, ...measure(pcm) };
}
export const mixFile = (mix: Mix, s: Pick<AudioSettings, 'rate' | 'bits'>, gain = 1, work: Work = {}) =>
  encodeWav(mix.pcm, s.rate, s.bits, (d) => { if (work.signal?.aborted) throw new DOMException('Cancelled', 'AbortError'); work.onProgress?.(0.9 + d * 0.1); }, gain);

export interface StemSettings extends AudioSettings { kind: StemKind; effects: boolean; /** Applied to all of them alike, so the balance stays. */ gain?: number }
export interface StemsResult { blob: Blob; count: number; /** Highest sample of the loudest file as it was written. */ peak: number; /** Files that went above full scale. */ loud: string[] }

export const stemBytes = (count: number, seconds: number, s: Pick<AudioSettings, 'rate' | 'bits'>) => count * wavBytes(seconds, s.rate, s.bits);

function readMe(p: Project, s: StemSettings, stems: ReturnType<typeof stemsOf>, files: string[]): string {
  const reacting = s.kind === 'tracks' && s.effects ? busesThatReact(p) : [];
  return [
    `${p.name}: ${s.kind === 'tracks' ? 'one file per track' : 'one file per bus'}, ${s.rate} Hz, ${s.bits === 32 ? '32-bit float' : `${s.bits}-bit`}, stereo`,
    `Tempo ${p.bpm} BPM${p.tempo.length ? ', with tempo changes' : ''}, ${metresLabel(layoutSong(p).metres)}`, '',
    'Every file starts at the same moment and is equally long. Put them all at the beginning of a project and they line up.',
    s.effects ? 'Effects, sends, levels and pan are in the files.' : 'Levels and pan are in the files. Effects and sends are not.',
    'The effects on the master, and the glue and limiter of the classic master, are left out: they answer to the whole mix.',
    ...(s.effects ? [reacting.length ? `Together the files come close to the mix, but not exactly: ${reacting.join(', ')} ${reacting.length === 1 ? 'has' : 'have'} effects that react to everything going through them at once.` : 'Together the files make up the mix as it is before the master effects.'] : []),
    ...(s.gain && s.gain !== 1 ? [`All files were turned down by ${dbText(s.gain)}, alike.`] : []),
    ...(stems.some((x) => x.inside) ? ['', 'Files in "Inside other buses" are already part of the bus they go into. Do not add both.'] : []),
    '', ...files,
  ].join('\r\n');
}

/** Render every stem, one after another, into one archive. */
export async function renderStems(p: Project, arr: Arrangement, s: StemSettings, work: Work = {}): Promise<StemsResult> {
  const stems = stemsOf(p, arr, s.kind, s.effects);
  if (!stems.length) throw new Error('There is nothing to export yet.');
  const { music, tail } = lengthOf(p, arr, s), size = stemBytes(stems.length, music + tail, s);
  if (size > ARCHIVE_MAX) throw new Error(`${tooLargeMessage(size)} Export a shorter range, or fewer bits.`);
  const zip = new ArchiveWriter(), names = stemNames(stems, p.name).map((n, i) => (stems[i].inside ? `Inside other buses/${n}` : n));
  const options = optionsOf(p, s, work), out: StemsResult = { blob: new Blob(), count: stems.length, peak: 0, loud: [] };
  for (const [i, stem] of stems.entries()) {
    const step = (x: number) => work.onProgress?.((i + x) / stems.length);
    // The same end for all of them, whatever effects each one has.
    const pcm = await renderPcm(arr, { ...options, project: stem.project, mix: stem.mix, whole: options.mix, tail, onProgress: (x) => step(x * 0.9) });
    const peak = measure(pcm).peak * (s.gain ?? 1);
    if (peak > 1) out.loud.push(stem.name);
    out.peak = Math.max(out.peak, peak);
    await zip.add(names[i], await encodeWav(pcm, s.rate, s.bits, (d) => { if (work.signal?.aborted) throw new DOMException('Cancelled', 'AbortError'); step(0.9 + d * 0.08); }, s.gain), work.signal);
    step(1);
  }
  await zip.add('Read me.txt', readMe(p, s, stems, names), work.signal);
  out.blob = zip.finish();
  return out;
}
