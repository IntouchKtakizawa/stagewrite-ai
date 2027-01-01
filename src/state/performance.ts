// How a song is played, kept apart from what is written in it. The notes of a song never change because of
// anything here: it is read when the song is turned into sound. A song without it is played as StageWrite
// played songs before version 6, with the same sounds, so nothing that was made earlier changes by itself.
import { isObj, num, str, within } from './parse';

/**
 * How one channel, or the whole song, is played. `preset` is a style from `audio/performance/presets.ts`.
 * `params` holds only what differs from it, by the ids of `audio/performance/params.ts`.
 */
export interface PlayStyle {
  preset?: string;
  params?: Record<string, number>;
  /** Recordings a channel plays in place of those that belong to its instrument, by the id of the set. `old` is the sound from before version 6. */
  set?: string;
}
export interface Performance {
  /** Changes how everything falls. The same number always gives the same performance. */
  seed: number;
  /** For every channel that says nothing else. */
  song: PlayStyle;
  /** By channel: one of the band, or a track. */
  channels: Record<string, PlayStyle>;
  /** By section: how much of the human touch it gets, as a share of what the channel says. 1 when missing. */
  sections: Record<string, number>;
}
/** In place of the id of a set: the sound from before version 6. */
export const OLD_SOUND = 'old';

/** Ways to play a note. A set that lacks one plays the nearest it has. */
export const ARTICULATIONS = ['sustain', 'legato', 'staccato', 'spiccato', 'pizzicato', 'tremolo', 'marcato', 'mute', 'dead', 'slap', 'harmonic', 'ghost', 'rim', 'brush', 'soft'] as const;
export type Articulation = (typeof ARTICULATIONS)[number];
/** What a written note says about its own playing. Each part is missing when the performance decides. */
export interface NoteTouch {
  art?: Articulation;
  /** String it is played on, 0 for the lowest sounding. */
  string?: number;
  stroke?: 'down' | 'up';
  /** How much of the human touch it gets, 0..2. */
  human?: number;
}

export const freshSeed = () => 1 + Math.floor(Math.random() * 999_999);
export const newPerformance = (seed = freshSeed()): Performance => ({ seed, song: {}, channels: {}, sections: {} });

const KEY = /^[\w.-]{1,80}$/;
const named = (x: unknown) => (typeof x === 'string' && KEY.test(x) && !(x in Object.prototype) ? x : undefined);
function parseStyle(x: unknown): PlayStyle {
  if (!isObj(x)) return {};
  const params: Record<string, number> = {}, preset = named(x.preset), set = named(x.set);
  if (isObj(x.params)) for (const [k, v] of Object.entries(x.params).slice(0, 64)) { const n = num(v); if (n !== undefined && named(k)) params[k] = n; }
  return { ...(preset ? { preset } : {}), ...(Object.keys(params).length ? { params } : {}), ...(set ? { set } : {}) };
}
/** Undefined when the song is from before version 6. Channels and sections that are gone are left out. */
export function parsePerformance(x: unknown, channels: ReadonlySet<string>, sections: ReadonlySet<string>): Performance | undefined {
  if (!isObj(x)) return undefined;
  const out = newPerformance(Math.round(within(x.seed, 1, 999_999, 1)));
  out.song = parseStyle(x.song);
  if (isObj(x.channels)) for (const [id, s] of Object.entries(x.channels)) { const style = parseStyle(s); if (channels.has(id) && Object.keys(style).length) out.channels[id] = style; }
  if (isObj(x.sections)) for (const [id, v] of Object.entries(x.sections)) if (sections.has(id) && num(v) !== undefined) out.sections[id] = within(v, 0, 2, 1);
  return out;
}
export function parseTouch(x: Record<string, unknown>): NoteTouch {
  const art = str(x.art, 20, ''), string = num(x.string), human = num(x.human);
  return {
    ...((ARTICULATIONS as readonly string[]).includes(art) ? { art: art as Articulation } : {}), ...(string !== undefined && string >= 0 && string < 12 ? { string: Math.round(string) } : {}),
    ...(x.stroke === 'down' || x.stroke === 'up' ? { stroke: x.stroke } : {}), ...(human !== undefined ? { human: within(human, 0, 2, 1) } : {}),
  };
}
export const hasTouch = (n: NoteTouch) => n.art !== undefined || n.string !== undefined || n.stroke !== undefined || n.human !== undefined;

/** Change the style of a channel, or of the song with `null`. What is undefined in `change` is taken out. */
export function withStyle(p: Performance, channel: string | null, change: Partial<PlayStyle>): Performance {
  const { [channel ?? '']: was = {}, ...rest } = p.channels, next = Object.fromEntries(Object.entries({ ...(channel === null ? p.song : was), ...change }).filter(([, v]) => v !== undefined)) as PlayStyle;
  return channel === null ? { ...p, song: next } : { ...p, channels: Object.keys(next).length ? { ...rest, [channel]: next } : rest };
}
