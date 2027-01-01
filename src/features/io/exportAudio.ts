// Audio exports as the dialog offers them: one mix, one file for each section, or one for each part of it.
import { layoutSong, type Arrangement } from '../../audio/arrange';
import type { FileOptions, Level } from '../../audio/encode';
import { isSmall, SOUND_FORMATS, type Kbps, type SoundType } from '../../audio/encode/formats';
import { process } from '../../audio/encode/run';
import type { Tags } from '../../audio/encode/tags';
import { gainToTarget } from '../../audio/fx/loudness';
import { buildMidi } from '../../audio/midi';
import { metresLabel } from '../../music/metre';
import { mixLevels } from '../../audio/mix';
import { renderPcm, tailOf, valid, type RenderOptions } from '../../audio/renderAudio';
import { busesThatReact, partMix, stemNames, stemsOf, type StemKind } from '../../audio/stems';
import { peakOf, wavBytes, type BitDepth } from '../../audio/wav';
import { tempoOf } from '../../music/tempo';
import { MODES, noteName, prefersFlats } from '../../music/theory';
import { sectionKey, type Project, type SongKey } from '../../state/schema';
import { ArchiveWriter, ARCHIVE_MAX, tooLargeMessage } from './archive';

export interface AudioSettings {
  rate: 44100 | 48000;
  bits: BitDepth;
  /** Ticks, or null for the whole song. */
  range: { start: number; end: number } | null;
  /** Keep the end until everything has rung out, or stop exactly on the bar line so that the file can be looped. */
  ring: boolean;
  /** WAV unless something else is asked for. */
  type?: SoundType;
  /** For the kinds that have rates to choose from. */
  kbps?: Kbps;
  artist?: string;
}
export interface Work { signal?: AbortSignal; onProgress?: (share: number) => void }

export const dB = (x: number) => 20 * Math.log10(x);
/** '3.2 dB' */
export const dbText = (x: number) => `${Math.abs(dB(x)).toFixed(1)} dB`;
/** Where the loudest sample ends up when a file is turned down to fit. */
export const FIT_PEAK = 10 ** (-0.1 / 20);

/** How loud a file is to be: as it was mixed, with its true peak at the ceiling, or this many LUFS. */
export type Aim = 'mix' | 'peak' | number;
/** Decibels of true peak that turning up never goes past. It leaves room for the small overshoots of AAC and MP3. */
export const CEILING = -1;
/** What to multiply a sound with, and how many LU it then still lacks because its peaks leave no room. */
export function gainFor(l: Pick<Level, 'integrated' | 'truePeak'>, aim: Aim): { gain: number; missing: number } {
  if (aim === 'mix' || !Number.isFinite(l.truePeak)) return { gain: 1, missing: 0 };
  const up = aim === 'peak' ? CEILING - l.truePeak : gainToTarget(l, aim, CEILING);
  return { gain: 10 ** (up / 20), missing: aim === 'peak' || !Number.isFinite(l.integrated) ? 0 : Math.max(0, aim - l.integrated - up) };
}

const optionsOf = (p: Project, s: AudioSettings, work: Work): RenderOptions => ({
  bpm: p.bpm, humanize: p.playback.humanize, mix: mixLevels(p), project: p, sampleRate: s.rate, bits: s.bits,
  range: s.range ?? undefined, tail: s.ring ? undefined : 0, signal: work.signal, onProgress: work.onProgress,
});

/** Seconds of the finished file: the music, and what rings after it. */
export function lengthOf(p: Project, arr: Pick<Arrangement, 'total'>, s: Pick<AudioSettings, 'range' | 'ring'>): { music: number; tail: number } {
  const tempo = tempoOf(p);
  return { music: s.range ? tempo.between(s.range.start, Math.min(arr.total, s.range.end)) : tempo.seconds(arr.total), tail: s.ring ? tailOf(p) : 0 };
}

/** Bytes a file takes. FLAC takes this at most and usually much less. */
export const soundBytes = (seconds: number, { type = 'wav', rate, bits, kbps = 192 }: Pick<AudioSettings, 'type' | 'rate' | 'bits' | 'kbps'>) =>
  (isSmall(type) ? seconds * kbps * 125 : wavBytes(seconds, rate, type === 'flac' && bits === 32 ? 24 : bits));
export const extensionOf = (type: SoundType = 'wav') => SOUND_FORMATS[type].extension;

/** A sound that is ready to be written, as often as one likes. */
export interface Mix extends Level { pcm: Float32Array<ArrayBuffer>[] }
async function levelled(pcm: Float32Array<ArrayBuffer>[], rate: number, work: Work): Promise<Mix> {
  const { answer, channels } = await process<'level'>(pcm, { kind: 'level', rate }, { signal: work.signal });
  return { pcm: channels, ...valid(answer) };
}
/** The finished song, or with `only` what these channels are in it: through the same buses, sends and master. It is as long as the whole song either way. */
export const renderMix = async (p: Project, arr: Arrangement, s: AudioSettings, work: Work = {}, only?: ReadonlySet<string>): Promise<Mix> => levelled(await renderPcm(arr, { ...optionsOf(p, s, work), ...(only && partMix(p, only)) }), s.rate, work);

/** Too quiet to hear after a song: 66 dB under full scale. */
const SILENT = 0.0005;
/** The mix without the silence that is left when nothing rings out for long. The music itself, `seconds` of it, is never cut. */
export function withoutSilence(mix: Mix, rate: number, seconds: number): Mix {
  const length = mix.pcm[0]?.length ?? 0;
  let end = Math.min(length, Math.round(seconds * rate));
  for (const c of mix.pcm) end = Math.max(end, c.findLastIndex((x) => Math.abs(x) > SILENT) + 1);
  // A moment more, so that the end is never heard as a cut.
  end = Math.min(length, end + Math.round(rate / 20));
  return end < length ? { ...mix, pcm: mix.pcm.map((c) => c.slice(0, end)) } : mix;
}

const keyLabel = ({ tonic, mode }: SongKey) => `${noteName(tonic, prefersFlats(tonic, mode))} ${MODES[mode].label}`;

/** What a file says about itself. A tempo or key only when there is one for all of it, and sections only when there are several. */
export function tagsOf(p: Project, arr: Pick<Arrangement, 'segments' | 'metres' | 'total'>, s: Pick<AudioSettings, 'range' | 'artist'>, title = p.name): Tags {
  const { start, end } = s.range ?? { start: 0, end: arr.total }, tempo = tempoOf(p);
  const steps = tempo.steps.filter((x) => x.tick > start && x.tick < end), bpm = Math.round(tempo.bpmAt(start) * 100) / 100;
  const places = sectionsOf(p, arr).filter((x) => x.start >= start && x.start < end).map((x) => ({ at: tempo.between(start, x.start), name: x.name }));
  const metre = metresLabel(arr.metres.filter((m, i) => m.tick < end && (arr.metres[i + 1]?.tick ?? Infinity) > start));
  const keys = new Set(arr.segments.filter((g) => g.start < end && g.start + g.length > start).map((g) => keyLabel(sectionKey(p, p.sections[g.sectionIndex]))));
  return {
    title: title.trim() || undefined, artist: s.artist?.trim() || undefined, bpm: steps.length ? undefined : bpm, places: places.length > 1 ? places : undefined,
    comment: keys.size === 1 ? `${metre}, ${[...keys][0]}` : metre,
  };
}

const fileOptions = (s: AudioSettings, tags: Tags, gain = 1): FileOptions => ({ type: s.type ?? 'wav', rate: s.rate, bits: s.bits, kbps: s.kbps ?? 192, gain, tags });

/** The mix as a file. The worker borrows the sound meanwhile, and does not give it back when it is cancelled: `pcm` is empty then. */
export async function mixFile(mix: Mix, s: AudioSettings, gain = 1, work: Work = {}, tags: Tags = {}): Promise<Blob> {
  const { answer, channels } = await process<'file'>(mix.pcm, { kind: 'file', file: fileOptions(s, tags, gain) }, work);
  mix.pcm = channels;
  return answer;
}

/** The most sound that is played back to itself to look for overloads, in bytes. It is about nine minutes, and has to fit in memory beside the mix. */
const LOOK_BACK = 200_000_000;
/**
 * How far over full scale an MP3 goes once it is played, where 1 is not at all. MP3 puts a wave together again
 * from parts, so its peaks can end up higher than those of the mix. Null for other formats, and when that could not be found out.
 */
export async function playedPeak(file: Blob, { type, rate, kbps = 192 }: AudioSettings): Promise<number | null> {
  if (type !== 'mp3' || ((file.size * 8) / (kbps * 1000)) * rate * 8 > LOOK_BACK) return null;
  try {
    const b = await new OfflineAudioContext(1, 1, rate).decodeAudioData(await file.arrayBuffer());
    return peakOf(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i))).peak;
  } catch { return null; }
}
/** What to say about it. Less than half a decibel over is not heard. */
export const overloadNote = (peak: number | null, type: SoundType): string => (peak !== null && dB(peak) > 0.5 ? `. As ${SOUND_FORMATS[type].label} its peaks reach ${dbText(peak)} over full scale, which some players distort. Turn the song down by that much, or use WAV or FLAC` : '');

/** One section with all its repeats. */
export interface Stretch { id: string; name: string; start: number; end: number }
/** The song cut at its sections, without gaps. What comes before the first belongs to it, and what comes after the last to that one. */
export function sectionsOf(p: Pick<Project, 'sections'>, arr: Pick<Arrangement, 'segments' | 'total'>): Stretch[] {
  const out: (Stretch & { index: number })[] = [];
  for (const g of arr.segments) if (out.at(-1)?.index !== g.sectionIndex) out.push({ id: `${g.sectionIndex}`, index: g.sectionIndex, name: p.sections[g.sectionIndex].name, start: out.length ? g.start : 0, end: arr.total });
  return out.map(({ id, name, start }, i) => ({ id, name, start, end: out[i + 1]?.start ?? arr.total }));
}

/**
 * One file for each of these sections, cut from the whole mix, so that put one after another they are the mix
 * again. A single one comes as it is, several in an archive.
 */
export async function sectionFiles(mix: Mix, p: Project, arr: Arrangement, s: AudioSettings, only: ReadonlySet<string>, gain = 1, work: Work = {}): Promise<{ blob: Blob; count: number; peak: number | null }> {
  let peak: number | null = null;
  const all = sectionsOf(p, arr), names = stemNames(all, p.name, extensionOf(s.type)), tempo = tempoOf(p), frame = (tick: number) => Math.round(tempo.seconds(tick) * s.rate);
  const chosen = all.map((x, i) => ({ ...x, i })).filter((x) => only.has(x.id)), zip = new ArchiveWriter();
  for (const [n, x] of chosen.entries()) {
    const to = x.i === all.length - 1 ? mix.pcm[0].length : frame(x.end), pcm = mix.pcm.map((c) => c.slice(frame(x.start), to));
    const tags = tagsOf(p, arr, { ...s, range: { start: x.start, end: x.end } }, `${p.name} - ${x.name}`);
    const { answer } = await process<'file'>(pcm, { kind: 'file', file: fileOptions(s, tags, gain) }, { signal: work.signal, onProgress: (d) => work.onProgress?.((n + d) / chosen.length) });
    const played = await playedPeak(answer, s);
    if (played !== null) peak = Math.max(peak ?? 0, played);
    if (chosen.length === 1) return { blob: answer, count: 1, peak };
    await zip.add(names[x.i], answer, work.signal);
  }
  return { blob: zip.finish(), count: chosen.length, peak };
}

export interface StemSettings extends AudioSettings {
  kind: StemKind;
  effects: boolean;
  /** Applied to all of them alike, so the balance stays. */
  gain?: number;
  /** Channels to leave out of the archive. */
  without?: ReadonlySet<string>;
  /** Put the finished mix and a MIDI file beside them. */
  extras?: boolean;
}
export interface StemsResult { blob: Blob; count: number; /** Highest sample of the loudest file as it was written. */ peak: number; /** Files that went above full scale. */ loud: string[] }

export const stemBytes = (count: number, seconds: number, s: Pick<AudioSettings, 'type' | 'rate' | 'bits'>) => count * soundBytes(seconds, s);

function readMe(p: Project, s: StemSettings, stems: ReturnType<typeof stemsOf>, files: string[], left: number): string {
  const reacting = s.kind === 'tracks' && s.effects ? busesThatReact(p) : [];
  return [
    `${p.name}: ${s.kind === 'tracks' ? 'one file per track' : 'one file per bus'}, ${s.type === 'flac' ? 'FLAC' : 'WAV'}, ${s.rate} Hz, ${s.bits === 32 ? '32-bit float' : `${s.bits}-bit`}, stereo`,
    `Tempo ${p.bpm} BPM${p.tempo.length ? ', with tempo changes' : ''}, ${metresLabel(layoutSong(p).metres)}, ${keyLabel(p)}`, '',
    'Every file starts at the same moment and is equally long. Put them all at the beginning of a project and they line up.',
    s.effects ? 'Effects, sends, levels and pan are in the files.' : 'Levels and pan are in the files. Effects and sends are not.',
    'The effects on the master, and the glue and limiter of the classic master, are left out: they answer to the whole mix.',
    ...(left ? ['Some parts were left out, so the files are not the whole song.'] : s.effects ? [reacting.length ? `Together the files come close to the mix, but not exactly: ${reacting.join(', ')} ${reacting.length === 1 ? 'has' : 'have'} effects that react to everything going through them at once.` : 'Together the files make up the mix as it is before the master effects.'] : []),
    ...(s.gain && s.gain !== 1 ? [`All files were turned down by ${dbText(s.gain)}, alike.`] : []),
    ...(s.extras ? ['The file called Mix is the finished song with the effects on the master. The MIDI file holds the notes of the whole song.'] : []),
    ...(stems.some((x) => x.inside) ? ['', 'Files in "Inside other buses" are already part of the bus they go into. Do not add both.'] : []),
    '', ...files,
  ].join('\r\n');
}

/** Render every stem, one after another, into one archive. */
export async function renderStems(p: Project, arr: Arrangement, s: StemSettings, work: Work = {}): Promise<StemsResult> {
  const all = stemsOf(p, arr, s.kind, s.effects), stems = all.filter((x) => !s.without?.has(x.id));
  if (!stems.length) throw new Error('There is nothing to export yet.');
  const files = stems.length + (s.extras ? 1 : 0), { music, tail } = lengthOf(p, arr, s), size = stemBytes(files, music + tail, s);
  // How large FLAC files get is only known once they are made.
  if (s.type !== 'flac' && size > ARCHIVE_MAX) throw new Error(`${tooLargeMessage(size)} Export a shorter range, or fewer bits.`);
  const extension = extensionOf(s.type), zip = new ArchiveWriter(), names = stemNames(stems, p.name, extension).map((n, i) => (stems[i].inside ? `Inside other buses/${n}` : n));
  const options = optionsOf(p, s, work), out: StemsResult = { blob: new Blob(), count: stems.length, peak: 0, loud: [] };
  const add = async (i: number, name: string, title: string, o: Partial<RenderOptions>) => {
    const step = (x: number) => work.onProgress?.((i + x) / files);
    // The same end for all of them, whatever effects each one has.
    const pcm = await renderPcm(arr, { ...options, tail, ...o, onProgress: (x) => step(x * 0.9) }), sound = await levelled(pcm, s.rate, work), peak = sound.peak * (s.gain ?? 1);
    if (peak > 1) out.loud.push(title);
    out.peak = Math.max(out.peak, peak);
    await zip.add(name, await mixFile(sound, s, s.gain, { signal: work.signal, onProgress: (d) => step(0.9 + d * 0.08) }, tagsOf(p, arr, s, `${p.name} - ${title}`)), work.signal);
    step(1);
  };
  for (const [i, stem] of stems.entries()) await add(i, names[i], stem.name, { project: stem.project, mix: stem.mix, whole: options.mix });
  if (s.extras) {
    const beside = (what: string, end: string) => stemNames([{ name: what }], p.name.slice(0, 60), end)[0].replace(/^\d+ /, ''), mix = beside('Mix', extension);
    await add(stems.length, mix, 'Mix', {});
    names.push(mix);
    if (arr.notes.length) { const midi = beside('Notes', '.mid'); await zip.add(midi, buildMidi(arr, p), work.signal); names.push(midi); }
  }
  await zip.add('Read me.txt', readMe(p, s, stems, names, all.length - stems.length), work.signal);
  out.blob = zip.finish();
  return out;
}
