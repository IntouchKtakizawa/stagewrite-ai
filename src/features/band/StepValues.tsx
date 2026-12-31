// One value of every step of the chosen pad, as bars to draw across: loudness, chance, rolls, timing, pitch or pan.
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { stepTicks } from '../../audio/patterns';
import { ticksToSeconds } from '../../music/timing';
import type { Pad, Pattern, Step } from '../../state/daw';
import { laneOf, setStepChance, setStepExtras, setStepVelocity } from '../../state/patterns';

export const ROLLS = [1, 2, 3, 4, 6, 8];
/** Semitones that the lane reaches up and down. */
const REACH = 12;
export type StepValue = 'vel' | 'prob' | 'roll' | 'shift' | 'pitch' | 'pan';

interface Kind {
  name: string;
  /** The value of a step, and what it may be. */
  get: (s: Step) => number; min: (half: number) => number; max: (half: number) => number;
  set: (p: Pattern, note: number, at: number, v: number) => Pattern;
  /** How far an arrow key goes. */
  by: number;
  /** Values of a drag stop here, so that it is easy to hit a round one. */
  round: number;
  text: (v: number, bpm: number) => string;
}
const signed = (v: number, up: string, down: string, none: string, f: (v: number) => string) => (v ? `${f(Math.abs(v))} ${v > 0 ? up : down}` : none);
const KINDS: Record<StepValue, Kind> = {
  vel: { name: 'Velocity', get: (s) => s.vel, min: () => 1, max: () => 127, set: setStepVelocity, by: 4, round: 1, text: String },
  prob: { name: 'Chance', get: (s) => Math.round(s.prob * 100), min: () => 5, max: () => 100, set: (p, n, at, v) => setStepChance(p, n, at, v / 100), by: 5, round: 5, text: (v) => `${v}%` },
  roll: { name: 'Roll', get: (s) => ROLLS.findLastIndex((r) => r <= (s.roll ?? 1)), min: () => 0, max: () => ROLLS.length - 1, set: (p, n, at, v) => setStepExtras(p, n, at, { roll: ROLLS[v] }), by: 1, round: 1, text: (v) => (v ? `${ROLLS[v]} strikes` : 'One strike') },
  shift: { name: 'Timing', get: (s) => s.shift ?? 0, min: (h) => -h, max: (h) => h, set: (p, n, at, shift) => setStepExtras(p, n, at, { shift }), by: 1, round: 2, text: (v, bpm) => signed(v, 'ms late', 'ms early', 'On the step', (x) => String(Math.round(ticksToSeconds(x, bpm) * 1000))) },
  pitch: { name: 'Pitch', get: (s) => s.pitch ?? 0, min: () => -REACH, max: () => REACH, set: (p, n, at, pitch) => setStepExtras(p, n, at, { pitch }), by: 1, round: 1, text: (v) => signed(v, 'st up', 'st down', 'As the pad', String) },
  pan: { name: 'Pan', get: (s) => Math.round((s.pan ?? 0) * 100), min: () => -100, max: () => 100, set: (p, n, at, v) => setStepExtras(p, n, at, { pan: v / 100 }), by: 5, round: 5, text: (v) => signed(v, 'right', 'left', 'As the pad', (x) => `${x}%`) },
};
/** What is said of a step beside its loudness and chance. Empty when it is like the pad. */
export function stepWords(s: Step, bpm: number): string {
  const out: string[] = [];
  if (s.roll) out.push(`roll of ${s.roll}${s.ramp ? `, getting ${s.ramp > 0 ? 'louder' : 'softer'}` : ''}`);
  for (const k of ['shift', 'pitch', 'pan'] as const) if (s[k]) out.push(KINDS[k].text(KINDS[k].get(s), bpm));
  return out.join(', ');
}

interface Props { pattern: Pattern; pad: Pad; beats: readonly number[]; bpm: number; edit: (fn: (x: Pattern) => Pattern, key?: string) => void }
export function StepValues({ pattern, pad, beats, bpm, edit }: Props) {
  const [mode, setMode] = useState<StepValue>('vel'), kind = KINDS[mode];
  const [draft, setDraft] = useState<Pattern | null>(null);
  const going = useRef<{ at: number; pattern: Pattern } | null>(null), [over, setOver] = useState(-1);
  const steps = laneOf(draft ?? pattern, pad.note), n = pattern.steps, bars = useRef<HTMLDivElement>(null);
  const half = Math.floor(stepTicks(pattern) / 2), min = kind.min(half), max = kind.max(half), middle = min < 0;
  const put = (x: Pattern, at: number, v: number) => kind.set(x, pad.note, at, Math.min(max, Math.max(min, v)));
  const draw = (e: PointerEvent) => {
    const g = going.current;
    if (!g) return;
    const r = bars.current!.getBoundingClientRect(), at = Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n))), share = Math.min(1, Math.max(0, 1 - (e.clientY - r.top - 2) / (r.height - 4)));
    // Near the middle it is the middle, which is hard to hit otherwise.
    const v = middle && Math.abs(share - 0.5) < 0.04 ? 0 : Math.round((min + share * (max - min)) / kind.round) * kind.round;
    // A quick stroke skips columns: fill those in between as well.
    for (let i = Math.min(at, g.at); i <= Math.max(at, g.at); i++) g.pattern = put(g.pattern, i, v);
    g.at = at;
    setDraft(g.pattern); setOver(at);
  };
  const down = (e: PointerEvent) => {
    if (e.button || !steps.length) return;
    const r = bars.current!.getBoundingClientRect();
    e.currentTarget.setPointerCapture(e.pointerId);
    going.current = { at: Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n))), pattern };
    draw(e);
  };
  const done = (keep: boolean) => { const g = going.current; going.current = null; setDraft(null); if (keep && g && g.pattern !== pattern) edit(() => g.pattern); };
  const [stop, setStop] = useState(-1);
  const first = steps.some((s) => s.at === stop) ? stop : steps[0]?.at;
  const key = (e: KeyboardEvent, s: Step) => {
    const by = { ArrowUp: 1, ArrowDown: -1, PageUp: 4, PageDown: -4 }[e.key];
    if (by) { e.preventDefault(); setOver(s.at); edit((x) => put(x, s.at, kind.get(s) + by * kind.by), mode); return; }
    const to = e.key === 'ArrowRight' ? steps.find((x) => x.at > s.at) : e.key === 'ArrowLeft' ? steps.findLast((x) => x.at < s.at) : undefined;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') e.preventDefault();
    if (to) { setStop(to.at); bars.current!.querySelector<HTMLElement>(`[data-value="${to.at}"]`)?.focus(); }
  };
  const shown = steps.find((s) => s.at === over);
  return (
    <div className="ds-values" style={{ '--n': n } as CSSProperties} role="group" aria-label={`${kind.name} of ${pad.name}`}>
      <div className="ds-lane-head ds-values-head">
        <select className="select" aria-label="Values shown" value={mode} onChange={(e) => { setMode(e.target.value as StepValue); setOver(-1); }}>{Object.entries(KINDS).map(([id, k]) => <option key={id} value={id}>{k.name}</option>)}</select>
        <span className="mono" aria-hidden>{shown ? `${shown.at + 1}: ${kind.text(kind.get(shown), bpm)}` : ''}</span>
      </div>
      <div ref={bars} className={`ds-bars ${middle ? 'middle' : ''}`} onPointerDown={down} onPointerMove={draw} onPointerUp={() => done(true)} onPointerCancel={() => done(false)}>
        {steps.length ? steps.map((s) => {
          const v = Math.min(max, Math.max(min, kind.get(s))), share = (v - min) / (max - min);
          return (
            <div key={s.at} role="slider" tabIndex={s.at === first ? 0 : -1} data-value={s.at} aria-label={`${kind.name} of ${pad.name}, step ${s.at + 1}`} aria-orientation="vertical" aria-valuemin={min} aria-valuemax={max} aria-valuenow={v} aria-valuetext={kind.text(kind.get(s), bpm)}
              className={`ds-value ${beats[s.at] % 2 ? 'alt' : ''}`} style={{ '--at': s.at, '--v': middle ? Math.abs(share - 0.5) : share, '--from': middle ? Math.min(share, 0.5) : 0 } as CSSProperties} title={kind.text(kind.get(s), bpm)} onFocus={() => setStop(s.at)} onKeyDown={(e) => key(e, s)} />
          );
        }) : <p>{pad.name} has no steps in this pattern.</p>}
      </div>
    </div>
  );
}
