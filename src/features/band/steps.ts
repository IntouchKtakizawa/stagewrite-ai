// Step grid maths for any metre. A step is always a sixteenth note.
import { cloneDrums, type DrumPattern, type DrumVoice } from '../../audio/presets';
import { barTicks, beatTicks, pulseTicks, STEP_TICKS, stepsPerBar, type TimeSignature } from '../../music/timing';

export const stepsPerPulse = (ts: TimeSignature) => Math.max(1, pulseTicks(ts) / STEP_TICKS);

export interface StepInfo { step: number; beat: number; first: boolean }
/** Which beat each step belongs to, and whether it starts one. */
export const stepInfo = (ts: TimeSignature): StepInfo[] => Array.from({ length: stepsPerBar(ts) }, (_, step) => {
  const per = stepsPerPulse(ts);
  return { step, beat: Math.floor(step / per) + 1, first: step % per === 0 };
});

/** Pages for small screens: whole beats, at most eight steps. */
export function stepPages(ts: TimeSignature, max = 8): { from: number; to: number; label: string }[] {
  const steps = stepsPerBar(ts), per = stepsPerPulse(ts);
  const beats = Math.max(1, Math.floor(max / per));
  const size = beats * per;
  return Array.from({ length: Math.ceil(steps / size) }, (_, i) => {
    const from = i * size, to = Math.min(steps, from + size);
    const a = Math.floor(from / per) + 1, b = Math.ceil(to / per);
    return { from, to, label: a === b ? `Beat ${a}` : `Beats ${a}–${b}` };
  });
}

/** Turn a run of steps on or off. The steps between two pointer positions are included, so a fast drag leaves no gaps. */
export function paint(p: DrumPattern, voice: DrumVoice, from: number, to: number, on: boolean): DrumPattern {
  const lo = Math.min(from, to), hi = Math.max(from, to);
  if (!p[voice].some((v, i) => i >= lo && i <= hi && v !== on)) return p;
  return { ...cloneDrums(p), [voice]: p[voice].map((v, i) => (i >= lo && i <= hi ? on : v)) };
}

export const fillVoice = (p: DrumPattern, voice: DrumVoice, every: number, offset = 0): DrumPattern => ({ ...cloneDrums(p), [voice]: p[voice].map((_, i) => i % every === offset) });
export const clearVoice = (p: DrumPattern, voice: DrumVoice): DrumPattern => ({ ...cloneDrums(p), [voice]: p[voice].map(() => false) });
export const shiftVoice = (p: DrumPattern, voice: DrumVoice, by: number): DrumPattern => {
  const n = p[voice].length;
  return { ...cloneDrums(p), [voice]: p[voice].map((_, i) => p[voice][(((i - by) % n) + n) % n]) };
};

/** Useful fills for the metre: every step, every beat unit and every beat, without repeating one. */
export function fillChoices(ts: TimeSignature): { every: number; offset: number; label: string }[] {
  const beat = beatTicks(ts) / STEP_TICKS, pulse = stepsPerPulse(ts), steps = barTicks(ts) / STEP_TICKS;
  const out = [{ every: 1, offset: 0, label: 'Fill every step' }];
  const add = (every: number, offset: number, label: string) => { if (every > 1 && every <= steps && !out.some((x) => x.every === every && x.offset === offset)) out.push({ every, offset, label }); };
  add(2, 0, 'Fill every eighth note');
  add(pulse, 0, 'Fill every beat');
  add(beat, 0, 'Fill every beat unit');
  if (pulse >= 4) add(pulse, pulse / 2 === 3 ? 4 : pulse / 2, 'Fill the off-beats');
  return out;
}
