// Starting points for the master channel, as data. A step lists what can do the job, best first, and the
// first effect that this version has is used; a step that nothing can do is left out.
import { effectOf } from '../../audio/fx/registry';
import type { Recipe } from './inserts';

interface Step { /** What the step is for, in the words of the view. */ why: string; any: Recipe[] }
export interface MasterPreset { id: string; name: string; about: string; /** Loudness to aim at, in LUFS. */ target: number; steps: Step[] }

const tone = (why: string, low: number, mid: number, high: number, hz: { low?: number; mid?: number; high?: number } = {}): Step => ({
  why, any: [
    { type: 'eq8', params: { on1: 1, f1: 28, g2: low, f2: hz.low ?? 110, g4: mid, f4: hz.mid ?? 1000, q4: 0.8, g7: high, f7: hz.high ?? 8000 } },
    { type: 'eq3', params: { low, mid, high, lowHz: hz.low ?? 110, midHz: hz.mid ?? 1000, highHz: hz.high ?? 8000 } },
  ],
});
const glue = (threshold: number, ratio: number, attack: number, release: number, makeup: number, bands?: Record<string, number>): Step => ({
  why: 'Holds the mix together',
  any: [...(bands ? [{ type: 'multiband', params: bands }] : []), { type: 'compressor', params: { threshold, ratio, attack, release, makeup, knee: 12 } }],
});
const warmth = (drive: number): Step => ({ why: 'Rounds the peaks', any: [{ type: 'tape', params: { drive, speed: 2, bump: 1 } }] });
const width = (all: number, highs: number): Step => ({ why: 'Opens the sides and keeps the bass in the middle', any: [{ type: 'imager', params: { width: all, highWidth: highs } }, { type: 'gain', params: { width: all } }] });
const room = (mix: number, decay: number): Step => ({ why: 'Puts everything in one room', any: [{ type: 'reverb', params: { mix, decay, lowcut: 250 } }] });
const limit = (gain: number, ceiling = -1): Step => ({ why: 'Brings the level up and stops the peaks', any: [{ type: 'limiter', params: { gain, ceiling, release: 120 } }] });

export const MASTER_PRESETS: readonly MasterPreset[] = [
  { id: 'balanced', name: 'Balanced Master', about: 'A light touch for most songs.', target: -14, steps: [tone('Small corrections of tone', 0.8, -0.8, 1.2), glue(-20, 1.8, 30, 180, 1, { lowThreshold: -22, lowRatio: 1.8, midThreshold: -22, midRatio: 1.6, highThreshold: -26, highRatio: 1.6 }), limit(3)] },
  { id: 'acoustic', name: 'Acoustic Master', about: 'Keeps the loud and quiet of played instruments, with a little air.', target: -16, steps: [tone('Clears the low mids and adds air', 0, -1.2, 1.8, { mid: 320, high: 10000 }), glue(-18, 1.5, 40, 250, 0.5), room(5, 1.2), limit(1.5)] },
  { id: 'indie', name: 'Indie Rock Master', about: 'Dense and warm, with the guitars forward.', target: -12, steps: [tone('Weight below, bite above', 1.5, 1, 1, { low: 90, mid: 1800, high: 7000 }), warmth(6), glue(-22, 2.5, 20, 120, 2), limit(4.5)] },
  { id: 'pop', name: 'Pop Master', about: 'Bright, wide and even.', target: -11, steps: [tone('Firm lows and a bright top', 1.5, -1, 2.5, { low: 80, mid: 400, high: 9000 }), glue(-22, 2.2, 15, 120, 2, { lowThreshold: -24, lowRatio: 2.4, lowGain: 1, midThreshold: -23, midRatio: 1.9, midGain: 0.5, highThreshold: -27, highRatio: 1.9, highGain: 1 }), width(108, 120), limit(5)] },
  { id: 'electronic', name: 'Electronic Master', about: 'Loud, with solid bass in the middle.', target: -9, steps: [tone('Deep lows and a clean middle', 2, -1.5, 1.5, { low: 60, mid: 350, high: 10000 }), glue(-24, 3, 8, 90, 3, { lowThreshold: -26, lowRatio: 3, lowGain: 2, midThreshold: -25, midRatio: 2.2, midGain: 1, highThreshold: -28, highRatio: 2.2, highGain: 1.5 }), width(112, 130), limit(7)] },
  { id: 'voice', name: 'Podcast/Voice Master', about: 'Speech that stays clear and steady at one level.', target: -16, steps: [tone('Less rumble, more presence', -6, 2, 1, { low: 100, mid: 3200, high: 9000 }), glue(-26, 3.5, 6, 140, 4), limit(5, -1.5)] },
];

/** The effects a preset puts on the master in this version, in order, with what each is for. */
export const masterChain = (preset: MasterPreset): (Recipe & { why: string })[] => preset.steps.flatMap((s) => { const found = s.any.find((r) => effectOf(r.type)); return found ? [{ ...found, why: s.why }] : []; });
