// Beats for metres other than 4/4, laid out from the groups of the metre, so that 2 + 2 + 3 and 3 + 2 + 2 differ.
import { DRUM_PRESETS, DRUM_VOICES, fitDrums, type DrumPattern } from '../../audio/presets';
import { groupStarts, STEP_TICKS, stepsPerBar, tsLabel, type TimeSignature } from '../../music/timing';

export interface Beat { id: string; label: string; pattern: DrumPattern; /** Made for this metre. */ own: boolean }

export function metreBeats(ts: TimeSignature): Beat[] {
  const steps = stepsPerBar(ts), starts = groupStarts(ts).map((t) => t / STEP_TICKS);
  if ((ts.num === 4 && ts.den === 4) || !Number.isInteger(steps) || starts.length < 2) return [];
  const make = (hits: Partial<DrumPattern> | Record<string, number[]>) => Object.fromEntries(DRUM_VOICES.map((v) => { const at = (hits as Record<string, number[]>)[v] ?? []; return [v, Array.from({ length: steps }, (_, i) => at.includes(i))]; })) as DrumPattern;
  const eighths = Array.from({ length: Math.ceil(steps / 2) }, (_, i) => i * 2);
  // In three, the snare answers twice, as in a waltz. Otherwise kick and snare take turns.
  const kick = starts.length === 3 ? [0] : starts.filter((_, i) => i % 2 === 0), snare = starts.filter((s) => !kick.includes(s)), last = steps - 2;
  return [
    { id: 'metre-plain', label: `Plain ${tsLabel(ts)}`, own: true, pattern: make({ kick, snare, hat: eighths }) },
    { id: 'metre-busy', label: `Busy ${tsLabel(ts)}`, own: true, pattern: make({ kick: [...kick, starts.at(-1)! - 2, last], snare, hat: eighths.filter((x) => x !== last), open: [last] }) },
  ];
}

/** All beats, as long as a bar of this metre. */
export const beatsFor = (ts: TimeSignature): Beat[] => [...metreBeats(ts), ...Object.entries(DRUM_PRESETS).map(([id, d]) => ({ id, label: d.label, own: false, pattern: fitDrums(d.pattern, stepsPerBar(ts)) }))];
export const sameBeat = (a: DrumPattern, b: DrumPattern) => DRUM_VOICES.every((v) => a[v].length === b[v].length && a[v].every((x, i) => x === b[v][i]));
