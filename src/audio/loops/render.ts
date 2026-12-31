// A loop or single sound as audio: to be listened to, and for pads, samplers and audio tracks.
import { barTicks, COMMON_TIME, PPQ, type TimeSignature } from '../../music/timing';
import { makeNote } from '../../music/notes';
import { newPattern, placeAll } from '../../state/patterns';
import { emptyProject, emptySection, type Project } from '../../state/project';
import { renderArrangement } from '../arrange';
import { mixLevels } from '../mix';
import { renderPcm } from '../renderAudio';
import type { Key } from './fit';
import { isDrumLoop, isShot, type OneShot, type StarterSound } from './starter';
import { notesOf, patternOf, trackOf } from './write';

const RATE = 48000;
/** Highest peak that leaves room for the filters of a converter. */
const CEILING = 0.89;

const play = (p: Project, tail: number, end?: number) => renderPcm(renderArrangement(p), { bpm: p.bpm, humanize: false, mix: mixLevels(p), project: p, sampleRate: RATE, bits: 24, tail, ...(end ? { range: { start: 0, end } } : {}) });
function buffer(channels: Float32Array[], from: number, length: number): AudioBuffer {
  let peak = 0;
  for (const x of channels) for (let i = from; i < from + length; i++) peak = Math.max(peak, Math.abs(x[i] ?? 0));
  const gain = peak > CEILING ? CEILING / peak : 1, out = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: RATE });
  channels.forEach((x, c) => { const to = out.getChannelData(c); for (let i = 0; i < length; i++) to[i] = (x[from + i] ?? 0) * gain; });
  return out;
}

const songOf = (l: StarterSound, bpm: number, key: Key, timeSig: TimeSignature, bars: number): { project: Project; id: string } => {
  const track = { ...trackOf(l), volume: 1 }, empty = emptyProject();
  return { id: track.id, project: { ...empty, bpm, tonic: key.tonic, mode: key.mode, timeSig, tracks: [track], sections: [emptySection('Loop', bars)] } };
};

async function renderShot(l: OneShot, bpm: number): Promise<AudioBuffer> {
  const { project: p, id } = songOf(l, bpm, { tonic: 0, mode: 'major' }, COMMON_TIME, 2), { sound } = l, patch = p.tracks[0].patch;
  const note = 'preset' in sound ? { pitch: sound.note, dur: Math.round(sound.beats * PPQ) } : { pitch: patch?.type === 'pads' ? patch.pads[0].note : 36, dur: PPQ };
  const pcm = 'preset' in sound
    ? await play({ ...p, sections: [{ ...p.sections[0], notes: { [id]: [makeNote({ ...note, start: 0, vel: 110 })] } }] }, 2)
    : await play(placeAll(p, id, [newPattern(l.name, 16, [{ note: note.pitch, steps: [{ at: 0, vel: 122, prob: 1 }] }])], 0)!, 2);
  // Up to where it can no longer be heard, faded out over the last moment.
  let end = 0;
  for (const x of pcm) for (let i = x.length - 1; i > end; i--) if (Math.abs(x[i]) > 0.0005) { end = i; break; }
  const length = Math.min(pcm[0].length, end + 1), fade = Math.min(length, Math.round(0.01 * RATE));
  for (const x of pcm) for (let i = 0; i < fade; i++) x[length - 1 - i] *= i / fade;
  return buffer(pcm, 0, length);
}

/**
 * A loop is rendered for a little more than two rounds and the second is kept: what rings past its end is then heard at its
 * beginning. The first moment of the third is blended into it, because a wave that rings on is not at the same place each time.
 * Exactly as long as its bars.
 */
export async function renderStarter(l: StarterSound, bpm: number, key: Key, ts: TimeSignature): Promise<AudioBuffer> {
  if (isShot(l)) return renderShot(l, bpm);
  const { project: p, id } = songOf(l, bpm, key, ts, l.bars * 3), round = l.bars * barTicks(ts), frames = Math.round(((round / PPQ) * 60 / bpm) * RATE);
  let song: Project;
  if (isDrumLoop(l)) { const x = patternOf(l, ts); song = placeAll(p, id, [x, { ...x, id: `${x.id}2` }, { ...x, id: `${x.id}3` }], 0)!; }
  else { const once = notesOf(l, key, ts); song = { ...p, sections: [{ ...p.sections[0], notes: { [id]: [0, 1, 2].flatMap((k) => once.map((n) => ({ ...n, id: `${n.id}${k}`, start: n.start + k * round }))) } }] }; }
  const pcm = await play(song, 0.05, round * 2 + PPQ / 4), blend = Math.round(0.006 * RATE);
  for (const x of pcm) for (let i = 0; i < blend; i++) { const w = i / blend; x[frames + i] = x[frames * 2 + i] * (1 - w) + x[frames + i] * w; }
  return buffer(pcm, frames, frames);
}
