// The song as it is played. Worked out for the whole song at once from what is written, the style of each channel
// and the seed, so that it is the same wherever playback starts, in every round of a loop and in every export.
import { TempoMap } from '../../music/tempo';
import { newPerformance, OLD_SOUND, type PlayStyle } from '../../state/performance';
import type { Arrangement, RenderedNote } from '../arrange';
import { segmentAt } from '../arrange';
import { fillParams, type ParamDef } from '../fx/types';
import { bell, hash01 } from '../hash';
import { infoOf } from '../library/catalogue';
import type { Family } from '../library/types';
import type { InstrumentId } from '../presets';
import { BEHAVIOURS } from './behaviours';
import { SHARED_PARAMS } from './params';
import { SHARED_PRESETS, type StylePreset } from './presets';
import type { Part, PerformedNote } from './types';

export type { NotePlay, PerformedNote } from './types';

const PLAIN: PlayStyle = { params: { human: 0 } };
/** For songs without a performance that play an instrument of the library: as written, and only the choice of recordings is made. */
const AS_WRITTEN = { ...newPerformance(1), song: PLAIN };

const OF: Record<InstrumentId | 'drums', Family> = {
  piano: 'piano', epiano: 'keys', organ: 'organ', vibraphone: 'mallet', strings: 'strings', pad: 'electronic', lead: 'electronic', synthbass: 'electronic', bass: 'bass',
  'guitar-clean': 'guitar', 'guitar-nylon': 'guitar', 'guitar-jazz': 'guitar', 'guitar-overdrive': 'guitar', 'guitar-distortion': 'guitar', ukulele: 'ukulele', drums: 'drums',
};
/** How a channel is played. One with a sound of its own that is not recorded is a synthesiser, or a kit of pads. */
export function familyOf(arr: Pick<Arrangement, 'patches'>, channel: string, instrument: InstrumentId | 'drums'): Family {
  const patch = arr.patches?.[channel];
  if (!patch) return OF[instrument];
  if (patch.type === 'samples') return infoOf(patch.set)?.family ?? OF[instrument];
  return patch.type === 'pads' ? 'drums' : 'electronic';
}
/** Every parameter a family has: its own after the shared ones. */
export const paramsFor = (family: Family): readonly ParamDef[] => [...SHARED_PARAMS.filter((d) => !BEHAVIOURS[family].without?.includes(d.id)), ...BEHAVIOURS[family].params];
/** Styles to choose from, the ones of the family first. */
export const presetsFor = (family: Family): readonly StylePreset[] => [...BEHAVIOURS[family].presets, ...SHARED_PRESETS];
export const presetOf = (family: Family, id: string | undefined): StylePreset | undefined => (id ? presetsFor(family).find((x) => x.id === id) : undefined);
/** The settings a channel plays with: what it says itself, then its style, then what the song says. */
export function settingsFor(family: Family, song: PlayStyle, own: PlayStyle = {}): Record<string, number> {
  const defs = paramsFor(family);
  // The song may have a style that only some families know.
  return fillParams(defs, { ...presetOf(family, song.preset)?.params, ...song.params, ...presetOf(family, own.preset)?.params, ...own.params });
}

/** What the last arrangements made of each channel. An edit mostly changes one of them, and the others need not be played again. */
const kept = new Map<string, { about: string; info: unknown; raw: readonly RenderedNote[]; notes: readonly PerformedNote[] }>(), KEEP = 48;
const alike = (a: readonly RenderedNote[], b: readonly RenderedNote[]) => a.length === b.length && a.every((n, i) => {
  const m = b[i];
  return n === m || (n.tick === m.tick && n.pitch === m.pitch && n.dur === m.dur && n.vel === m.vel && n.held === m.held && n.drum === m.drum && n.delay === m.delay && n.tune === m.tune && n.pan === m.pan && n.instrument === m.instrument
    && (n.touch === m.touch || JSON.stringify(n.touch) === JSON.stringify(m.touch)));
});

const done = new WeakMap<Arrangement, Arrangement>(), finished = new WeakSet<Arrangement>();

/** Where the kicks fall, which a bass plays with. */
export function kicksOf(arr: Arrangement): ReadonlySet<number> {
  const kicks = new Set(arr.played?.kicks), drums = new Map<string, boolean>();
  for (const n of arr.notes) {
    let is = drums.get(n.channel);
    if (is === undefined) drums.set(n.channel, is = familyOf(arr, n.channel, n.instrument) === 'drums');
    if (is && (n.drum === 'kick' || (!n.drum && (n.pitch === 36 || n.pitch === 35)))) kicks.add(Math.round(n.tick));
  }
  return kicks;
}

/** The arrangement with its notes as they are played. The same one when nothing in it is performed, and always the same one for the same song. */
export function performed(arr: Arrangement): Arrangement {
  const { played } = arr;
  if (!played || finished.has(arr)) return arr;
  let out = done.get(arr);
  if (out) return out;
  const perf = played.performance ?? AS_WRITTEN, tempo = played.tempo ?? new TempoMap(120), lists = new Map<string, RenderedNote[]>();
  for (const n of arr.notes) { const l = lists.get(n.channel); if (l) l.push(n); else lists.set(n.channel, [n]); }
  const notes: PerformedNote[] = [], kicks = kicksOf(arr);
  const plain = (!played.performance || perf.song.set === OLD_SOUND) && perf.song.preset === PLAIN.preset && JSON.stringify(perf.song.params ?? {}) === JSON.stringify(PLAIN.params ?? {});
  const around = JSON.stringify([perf.seed, perf.sections, arr.chords, arr.segments, arr.metres, tempo, played.swing, played.human]), feet = [...kicks].sort((a, b) => a - b).join();
  for (const [channel, list] of lists) {
    const patch = arr.patches?.[channel], info = patch?.type === 'samples' ? infoOf(patch.set) : undefined;
    // Only recorded instruments need their notes prepared when nothing says how a channel is played. In an older song
    // in which one instrument was changed, the others keep sounding exactly as they did.
    const own = perf.channels[channel];
    if (!info && plain && !own?.preset && !(own?.params && Object.keys(own.params).length) && !list.some((n) => n.touch)) { for (const n of list) notes.push(n); continue; }
    const family = familyOf(arr, channel, list[0].instrument), params = settingsFor(family, perf.song, own);
    const about = JSON.stringify([around, family, patch?.type === 'samples' ? patch.set : '', params, played.pedals[channel], family === 'bass' ? feet : '']), before = kept.get(channel);
    if (before && before.about === about && before.info === info && alike(before.raw, list)) { for (const n of before.notes) notes.push(n); continue; }
    const human = played.human ? params.human / 100 : 0;
    const place = (n: RenderedNote): [string, number, number] => { const s = segmentAt(arr, n.tick); return s && n.tick < s.start + s.length ? [s.sectionId, s.pass, n.tick - s.start] : ['', 0, n.tick]; };
    const part: Part = {
      channel, family, info, params: { ...params, human: human * 100 }, band: channel === 'chords' || channel === 'bass' || channel === 'drums',
      notes: list.map((n) => ({ ...n })), chords: arr.chords, segments: arr.segments, metres: arr.metres, tempo, swing: played.swing, pedalled: new Set(played.pedals[channel]), kicks,
      chance: (n, what) => hash01(perf.seed, channel, ...place(n), n.drum ?? n.pitch, what),
      lean: (n, what) => bell(perf.seed, channel, ...place(n), n.drum ?? n.pitch, what),
      touch: (n) => human * (n.touch?.human ?? 1) * (perf.sections[place(n)[0]] ?? 1),
    };
    const result = BEHAVIOURS[family].perform(part).filter((n) => n.vel > 0);
    for (const n of result) notes.push(n);
    kept.delete(channel); kept.set(channel, { about, info, raw: list, notes: result });
    if (kept.size > KEEP) kept.delete(kept.keys().next().value!);
  }
  notes.sort((a, b) => a.tick - b.tick);
  out = { ...arr, notes };
  done.set(arr, out); finished.add(out);
  return out;
}
/** Notes of one hand-played key, which no song decides: the recordings take turns by themselves. */
const turns = new Map<string, number>();
export function byHand(channel: string, pitch: number): { shift: number; rr: number } { const key = `${channel}|${pitch}`, rr = (turns.get(key) ?? -1) + 1; turns.set(key, rr % 4096); return { shift: 0, rr }; }
