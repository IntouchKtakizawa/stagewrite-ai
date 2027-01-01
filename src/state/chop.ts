// Cutting a recording on the timeline into pads: the pattern of the cuts takes the place of the recording.
import { patternTicks } from '../audio/patterns';
import { uid } from '../music/theory';
import { STEP_TICKS } from '../music/timing';
import { DAW_LIMITS, type AudioClip, type Pattern, type PatternBlock } from './daw';
import { addPattern, freeName } from './patterns';
import type { Project } from './schema';

/**
 * Put the patterns of a cut sound where a recording of it is, as much of them as the recording plays, and
 * mute the recording so that it is not heard twice. `seconds` is how long the whole sound is in that recording,
 * and `ticks` how long it is in the patterns. Null when there is no room, or nothing would play.
 */
export function chopOver(p: Project, trackId: string, list: readonly Pattern[], clip: Pick<AudioClip, 'id' | 'start' | 'offset' | 'length' | 'loopLength'>, seconds: number, ticks: number): Project | null {
  const all = list.reduce((n, x) => n + patternTicks(x), 0);
  if (!all || !(seconds > 0) || p.patterns.length + list.length > DAW_LIMITS.patterns) return null;
  const part = (s: number) => Math.round(Math.min(1, s / seconds) * ticks), near = 0.02 * seconds;
  const piece = Math.min(clip.loopLength || clip.length, seconds - clip.offset), whole = clip.offset < near && piece > seconds - near;
  const from = whole ? 0 : Math.min(all - 1, part(clip.offset)), long = whole ? all : Math.min(all - from, Math.max(STEP_TICKS, part(piece)));
  const blocks: PatternBlock[] = [], last = clip.start + Math.max(1, Math.round((clip.length / piece) * long));
  for (let at = clip.start; at < last && blocks.length <= DAW_LIMITS.blocks; at += long) {
    let begin = 0;
    for (const x of list) {
      const own = patternTicks(x), a = Math.max(from, begin), z = Math.min(from + long, begin + own), start = at + a - from, length = Math.min(z - a, last - start);
      if (z > a && length > 0) blocks.push({ id: uid() + uid(), trackId, patternId: x.id, start, length, ...(a > begin ? { lead: a - begin } : {}) });
      begin += own;
    }
  }
  if (p.blocks.length + blocks.length > DAW_LIMITS.blocks) return null;
  const next = list.filter((x) => blocks.some((b) => b.patternId === x.id)).reduce((q, x) => addPattern(q, { ...x, name: freeName(q, x.name) }), p);
  return { ...next, blocks: [...next.blocks, ...blocks], clips: next.clips.map((c) => (c.id === clip.id ? { ...c, mute: true } : c)) };
}
