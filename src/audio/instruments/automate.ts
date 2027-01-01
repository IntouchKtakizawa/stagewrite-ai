// Which knobs of an instrument automation can move, and how. Some move notes that sound already: each channel
// has one signal for such a knob, and every voice leans on it. The others are read once, where a note begins.
// What can do neither is not offered: choices, limits of voices, and everything a sound is written out from.
import type { Patch, ZonesPatch } from '../../state/daw';
import type { ParamDef } from '../fx/types';
import { getPreset } from './presets';
import { SAMPLER_PARAMS } from './samplerParams';
import { synthParams } from './synth/params';
import { MODAL_IDS } from './synth/modal';
import { PLUCK_IDS } from './synth/pluck';
import { infoOf } from '../library/catalogue';
import { LIBRARY_PARAMS } from '../library/params';
import { RECORDED } from './recorded';
import { CENTRE_HZ } from './voice';

const ZONE_PARAMS = SAMPLER_PARAMS.filter((d) => ['Envelope', 'Filter', 'Output'].includes(d.group ?? '') || ['tune', 'glide', 'xfade'].includes(d.id));
/** The part that plays a key, or the nearest one. */
const partAt = (patch: ZonesPatch, key: number) => [...patch.zones].sort((a, b) => away(a, key) - away(b, key))[0];
const away = (z: ZonesPatch['zones'][number], key: number) => Math.max(0, z.low - key, key - z.high);

/** What each control of this patch may be, with the value it has when it was never touched as `def`. Empty for pads, which have controls of their own in the drum studio. */
export function paramsOf(patch: Patch): readonly ParamDef[] {
  switch (patch.type) {
    case 'synth': return synthParams(patch);
    case 'sampler': return SAMPLER_PARAMS;
    // Recordings die away by themselves, so there is no decay to set.
    case 'samples': if (infoOf(patch.set)) return LIBRARY_PARAMS; else { const own = RECORDED.find((r) => r.set.id === patch.set)?.set.params ?? {}; return SAMPLER_PARAMS.filter((d) => ['Envelope', 'Filter', 'Output'].includes(d.group ?? '') && d.id !== 'decay' && d.id !== 'sustain').map((d) => (own[d.id] === undefined ? d : { ...d, def: own[d.id] })); }
    // A part may have settings of its own. Until one is set for all of them, the control shows that of the middle key.
    case 'zones': { const own = partAt(patch, 60)?.params ?? {}; return ZONE_PARAMS.map((d) => (own[d.id] === undefined ? d : { ...d, def: own[d.id] })); }
    case 'pads': return [];
  }
}

/** How a value becomes the signal that voices lean on, and whether a straight line of the knob is a straight one of the signal. */
export interface Live { value(v: number): number; even: boolean }
const PLAIN: Live = { value: (v) => v, even: true };
/** Cutoffs are added up in cents, the way keys, envelopes and slow movements shift them. A knob that is drawn in octaves moves evenly in them. */
const CENTS: Live = { value: (hz) => 1200 * Math.log2(hz / CENTRE_HZ), even: true };
const LEVEL: Live = { value: (db) => 10 ** (db / 20), even: false };

/** The knob moves notes that sound, or null when it is read where a note begins. */
export function liveOf(patch: Patch, id: string): Live | null {
  if (patch.type === 'pads') return null;
  if (id === 'gain') return LEVEL;
  if (patch.type !== 'synth') return id === 'lowpass' || id === 'highpass' ? CENTS : null;
  const { engine } = getPreset(patch.preset);
  switch (id) {
    case 'cutoff': return CENTS;
    // Band-pass and notch take how narrow they are, the others decibels.
    case 'reso': return (patch.params.ftype ?? synthParams(patch).find((d) => d.id === 'ftype')!.def) > 2.5 ? { value: (q) => 0.6 * 10 ** (q / 20), even: false } : PLAIN;
    case 'fenv': case 'lfoPitch': case 'lfoFilter': case 'lfoAmp': return PLAIN;
    case 'mix': case 'sub': return engine === 'analog' ? { value: (v) => v / 100, even: true } : null;
    case 'noise': return engine === 'analog' ? { value: (v) => (v / 100) ** 1.5, even: false } : null;
    case 'bright': return engine === 'fm' ? { value: (v) => v / 100, even: true } : null;
    default: return null;
  }
}

const NEVER: ReadonlySet<string> = new Set(['voices', 'unison', 'root', 'loopStart', 'loopEnd', 'xfade']);
/** The knobs that a line can move. */
export function movable(patch: Patch | null | undefined): readonly ParamDef[] {
  if (!patch || patch.type === 'pads') return [];
  const engine = patch.type === 'synth' ? getPreset(patch.preset).engine : null, written: readonly string[] = engine === 'string' ? PLUCK_IDS : engine === 'modal' ? MODAL_IDS : [];
  // Where a loop may begin depends on the part that is played, and the loop is written out with its crossfade.
  const looped = patch.type === 'sampler' && (patch.params.loop ?? 0) >= 0.5;
  return paramsOf(patch).filter((d) => !d.options && !d.hidden && !NEVER.has(d.id) && !written.includes(d.id) && !(looped && (d.id === 'start' || d.id === 'end')));
}
