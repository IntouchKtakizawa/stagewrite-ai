// MIDI learn: knobs and faders of a keyboard that move controls of the mixer and of effects. Which one moves what
// is kept in this browser and not in the song, because it belongs to the keyboard on the desk.
import { useSyncExternalStore } from 'react';
import { effectOf } from '../../audio/fx/registry';
import { fromUnit } from '../../audio/fx/types';
import { channelName, setChannelPan, setInsertMix, setInsertOn, setInsertParams, setSend, stripOf, targetExists, targetValue } from '../../state/mixer';
import { movable } from '../../audio/instruments';
import { BLEND, SWITCH } from '../../state/daw';
import { updateTrack, type Project, type ProjectApi } from '../../state/project';
import { withParam } from '../instruments/params';
import { isOn, setFader, setMany } from '../../state/stacks';
import { CONTROL } from '../../state/schema';
import { heightOf, targetsOf, valueAt } from '../arrange/automation';
import { lineNow, moveControl } from '../mixer/useAutomation';
import { tidy } from '../mixer/values';
import { interceptMidi } from '../pianoroll/midi';

/** A control that can be moved, by the names that automation uses. */
export interface Address { channel: string; target: string }
export interface Link extends Address { input: string; midi: number; controller: number }

const KEY = 'sw5:learn', LIMIT = 500;
const isLink = (x: unknown): x is Link => { const l = x as Link | null; return !!l && typeof l === 'object' && [l.channel, l.target, l.input].every((s) => typeof s === 'string') && [l.midi, l.controller].every((n) => Number.isInteger(n) && n >= 0 && n < 128); };
export function readLinks(raw: string | null): Link[] {
  try { const x: unknown = JSON.parse(raw ?? '[]'); return Array.isArray(x) ? x.filter(isLink).slice(-LIMIT) : []; } catch { return []; }
}
const load = () => { try { return readLinks(localStorage.getItem(KEY)); } catch { return []; } };

interface LearnState { on: boolean; chosen: Address | null; links: readonly Link[] }
let state: LearnState = { on: false, chosen: null, links: load() };
const listeners = new Set<() => void>();
const set = (s: Partial<LearnState>) => {
  state = { ...state, ...s };
  if (s.links) try { localStorage.setItem(KEY, JSON.stringify(s.links)); } catch { /* it works until the page closes */ }
  listeners.forEach((l) => l());
};
export const useLearn = (): LearnState => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state);
export const setLearning = (on: boolean) => set({ on, chosen: null });
export const choose = (chosen: Address) => set({ chosen });

const same = (a: Address, b: Address) => a.channel === b.channel && a.target === b.target;
export const linkOf = (links: readonly Link[], a: Address) => links.find((l) => same(l, a));
export const forgetLink = (a: Address) => set({ links: state.links.filter((l) => !same(l, a)) });
/** One knob moves one control of a song, and a control has one knob. What the knob moves in other songs stays. */
export const withLink = (links: readonly Link[], l: Link, exists: (a: Address) => boolean): Link[] =>
  [...links.filter((x) => !same(x, l) && !(x.input === l.input && x.midi === l.midi && x.controller === l.controller && exists(x))), l].slice(-LIMIT);

export function addressName(p: Project, a: Address): string {
  const t = targetsOf(p, a.channel).find((x) => x.id === a.target);
  return `${channelName(p, a.channel)}: ${t ? (/^(fx|inst):/.test(a.target) ? `${t.group}, ${t.name}` : t.name) : a.target.split(':').at(-1)}`;
}

/** Put a control where a knob stands, 0..1 of its way. */
export function moveTo(p: Project, { channel, target }: Address, height: number): Project {
  const value = valueAt(target, height), [kind, id, param] = target.split(':');
  if (target === 'volume') return setFader(p, [channel], channel, value);
  if (target === 'pan') return setChannelPan(p, channel, Math.abs(value - 0.5) < 0.006 ? 0 : value * 2 - 1);
  if (kind === 'send') return setSend(p, channel, id, { level: value });
  if (target === 'mute') return isOn(p, channel, 'mute') === value >= 0.5 ? p : setMany(p, [channel], 'mute', value >= 0.5);
  if (kind === 'inst') {
    const t = p.tracks.find((x) => x.id === channel), d = movable(t?.patch).find((x) => x.id === id);
    return t?.patch && d ? updateTrack(p, channel, { patch: withParam(t.patch, d, tidy(d, fromUnit(d, value))) }) : p;
  }
  if (param === BLEND) return setInsertMix(p, id, value);
  if (param === SWITCH) return setInsertOn(p, id, value >= 0.5);
  const d = effectOf(stripOf(p, channel).inserts.find((i) => i.id === id)?.type ?? '')?.params.find((x) => x.id === param);
  return d ? setInsertParams(p, id, { [param]: tidy(d, fromUnit(d, value)) }) : p;
}

/** Where a knob was last seen, and where it left its control. */
export interface Grip { at: number; left: number | null }
/**
 * A knob takes hold of its control only when it reaches or passes the place where the control stands, so nothing
 * jumps. It lets go when the control was moved by something else.
 */
export function grips(was: Grip | undefined, at: number, stands: number): boolean {
  if (was && was.left !== null && Math.abs(was.left - stands) < 0.012) return true;
  return Math.abs(at - stands) < 0.02 || (!!was && (was.at - stands) * (at - stands) <= 0);
}

/** Bank, data entry and channel mode messages are not knobs, and the sustain pedal has its own work. */
const NOT_KNOBS: readonly number[] = [0, 6, 32, 38, CONTROL.sustain, 98, 99, 100, 101];

export function startLearn(song: () => Pick<ProjectApi, 'current' | 'update'>): () => void {
  // By knob, and not by control: a control that is given to another knob is not in its hand yet.
  const hands = new Map<string, Grip & { a: Address }>(), waiting = new Map<string, { a: Address; at: number }>();
  let frame = 0;
  const flush = () => {
    frame = 0;
    // Knobs send more often than there are pictures. The last place counts.
    for (const [key, { a, at }] of waiting) {
      const p = song().current();
      if (!targetExists(p, a.channel, a.target)) { hands.delete(key); continue; }
      const stands = heightOf(a.target, lineNow(p, a.channel, a.target) ?? targetValue(p, a.channel, a.target)), held = hands.get(key), was = held && same(held.a, a) ? held : undefined;
      if (!grips(was, at, stands)) { hands.set(key, { a, at, left: null }); continue; }
      // A line that moves the control, or keeps what is done to it, takes the turn of the knob as that of a hand.
      if (moveControl(song(), a.channel, a.target, valueAt(a.target, at), true)) { hands.set(key, { a, at, left: at }); continue; }
      const next = song().update((q) => moveTo(q, a, at), { key: `knob-${key}` });
      hands.set(key, { a, at, left: heightOf(a.target, targetValue(next, a.channel, a.target)) });
    }
    waiting.clear();
  };
  const off = interceptMidi((e, input) => {
    const d = e.data!, controller = d[1];
    if ((d[0] & 0xf0) !== 0xb0 || controller >= 120 || NOT_KNOBS.includes(controller)) return false;
    const midi = d[0] & 15, p = song().current(), exists = (a: Address) => targetExists(p, a.channel, a.target);
    if (state.on && state.chosen) {
      const now = linkOf(state.links, state.chosen);
      if (!now || now.input !== input || now.midi !== midi || now.controller !== controller) set({ links: withLink(state.links, { ...state.chosen, input, midi, controller }, exists) });
    }
    const link = state.links.find((l) => l.input === input && l.midi === midi && l.controller === controller && exists(l));
    const knob = `${input}|${midi}|${controller}`;
    // A turn that moved nothing here still turned the knob.
    if (!link) { hands.delete(knob); return state.on; }
    waiting.set(knob, { a: { channel: link.channel, target: link.target }, at: d[2] / 127 });
    // A page in the background draws no pictures.
    if (document.hidden) flush(); else frame ||= requestAnimationFrame(flush);
    return true;
  });
  return () => { off(); cancelAnimationFrame(frame); };
}
