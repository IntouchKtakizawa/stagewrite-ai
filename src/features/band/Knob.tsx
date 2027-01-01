import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatParam, fromUnit, toUnit, type ParamDef } from '../../audio/fx/types';
import { detent, panText } from './taper';

const SWEEP = 135;
const point = (deg: number, r: number) => { const a = ((deg - 90) * Math.PI) / 180; return `${20 + r * Math.cos(a)} ${20 + r * Math.sin(a)}`; };
const arc = (from: number, to: number) => `M${point(from, 16)}A16 16 0 ${to - from > 180 ? 1 : 0} 1 ${point(to, 16)}`;

/** Pan. Drag up or right for right; double-click for the centre. Written to the song on release. */
export function PanKnob({ value, label, onPreview, onCommit, onShow, onLetGo, held }: { held?: string; /** The hand is off it, whether it was moved or not. */ onLetGo?: () => void; value: number; label: string; onPreview: (v: number) => void; onCommit: (v: number, key?: string) => void; onShow: (v: number | null) => void }) {
  const drag = useRef<{ x: number; y: number; from: number } | null>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  const show = (v: number | null) => { setDraft(v); onShow(v); };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button || held) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, from: value };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const px = e.clientX - d.x + d.y - e.clientY;
    if (draft === null && Math.abs(px) < 3) return;
    const v = detent(d.from + px / (e.shiftKey ? 400 : 100));
    show(v); onPreview(v);
  };
  const up = () => { drag.current = null; if (draft !== null && draft !== value) onCommit(draft); show(null); onLetGo?.(); };
  const key = (e: KeyboardEvent) => {
    if (held) return;
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    const v = by !== undefined ? (Math.round(value * 50) + by) / 50 : e.key === 'Home' ? -1 : e.key === 'End' ? 1 : null;
    if (v === null) return;
    e.preventDefault();
    const next = Math.min(1, Math.max(-1, v));
    if (next !== value) onCommit(next, `pan-${label}`);
  };
  const angle = shown * SWEEP;
  return (
    <div className={`knob ${held ? 'held' : ''}`} aria-disabled={held ? true : undefined} role="slider" tabIndex={0} aria-label={label} aria-valuemin={-50} aria-valuemax={50} aria-valuenow={Math.round(shown * 50)} aria-valuetext={panText(shown)} title={held ?? `${label}: ${panText(shown)}. Double-click for the centre`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; onPreview(value); show(null); onLetGo?.(); }} onDoubleClick={() => { if (value && !held) onCommit(0); }} onKeyDown={key}>
      <svg viewBox="0 0 40 40" aria-hidden>
        <path className="rail" d={arc(-SWEEP, SWEEP)} />
        {Math.abs(angle) > 1 && <path className="value" d={arc(Math.min(0, angle), Math.max(0, angle))} />}
        <path className="hand" d={`M${point(angle, 5)}L${point(angle, 12)}`} />
      </svg>
    </div>
  );
}

const tidy = (d: ParamDef, v: number) => { const x = d.step ? Math.round(v / d.step) * d.step : v; return Math.min(d.max, Math.max(d.min, Number(x.toPrecision(d.step ? 9 : 4)))); };

/**
 * Any control with a definition. Drag up or right for more, with Shift for fine steps; double-click for
 * the value it starts with. It changes while it is dragged, so it can be heard; `gesture` stays the same
 * for one drag, which makes it one undo step.
 */
export function ParamKnob({ def: d, value, reset = d.def, label = d.name, held, learn, onChange, onLetGo }: { def: ParamDef; value: number; reset?: number; /** Why it cannot be turned now. */ held?: string; /** Address for MIDI learn. */ learn?: string; /** The hand is off it after a drag. */ onLetGo?: () => void; /** Full name for screen readers, when the shown one needs the heading above it. */ label?: string; onChange: (v: number, gesture: string, /** From a key or a click, which nobody lets go of. */ tap: boolean) => void }) {
  const drag = useRef<{ x: number; y: number; from: number; moved: boolean; id: string } | null>(null);
  const text = formatParam(d, value);
  const at = (u: number) => tidy(d, fromUnit(d, u));
  const set = (v: number, id: string, tap = true) => { if (v !== value && !held) onChange(v, id, tap); };
  const up = () => { if (drag.current) { drag.current = null; onLetGo?.(); } };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, from: toUnit(d, value), moved: false, id: `${d.id}-${Date.now()}` };
  };
  const move = (e: PointerEvent) => {
    const g = drag.current;
    if (!g) return;
    const px = e.clientX - g.x + g.y - e.clientY;
    if (!g.moved && Math.abs(px) < 3) return;
    g.moved = true;
    set(at(g.from + px / (e.shiftKey ? 800 : 160)), g.id, false);
  };
  const key = (e: KeyboardEvent) => {
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (by === undefined && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    if (by === undefined) { set(e.key === 'Home' ? d.min : d.max, `${d.id}-key`); return; }
    const next = at(toUnit(d, value) + by / (e.shiftKey ? 500 : 100));
    // A coarse control, such as a number of voices, goes on by one step at least.
    set(next === value && d.step ? tidy(d, value + Math.sign(by) * d.step) : next, `${d.id}-key`);
  };
  const angle = (toUnit(d, value) * 2 - 1) * SWEEP, zero = d.min < 0 && d.max > 0 && d.scale !== 'log' ? (toUnit(d, 0) * 2 - 1) * SWEEP : -SWEEP;
  return (
    <div className="param" data-learn={learn}>
      <div className={`knob ${held ? 'held' : ''}`} aria-disabled={held ? true : undefined} role="slider" tabIndex={0} aria-label={label} aria-valuemin={d.min} aria-valuemax={d.max} aria-valuenow={Number(value.toFixed(3))} aria-valuetext={text} title={held ?? `${label}: ${text}. Double-click for ${formatParam(d, reset)}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={() => set(reset, `${d.id}-reset`)} onKeyDown={key}>
        <svg viewBox="0 0 40 40" aria-hidden>
          <path className="rail" d={arc(-SWEEP, SWEEP)} />
          {Math.abs(angle - zero) > 1 && <path className="value" d={arc(Math.min(zero, angle), Math.max(zero, angle))} />}
          <path className="hand" d={`M${point(angle, 5)}L${point(angle, 12)}`} />
        </svg>
      </div>
      <span className="param-name" aria-hidden>{d.name}</span>
      <span className="param-value" aria-hidden>{text}</span>
    </div>
  );
}
