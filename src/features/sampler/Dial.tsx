import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatParam, fromUnit, toUnit, type ParamDef } from '../../audio/fx/types';

const SWEEP = 135;
const point = (deg: number, r: number) => { const a = ((deg - 90) * Math.PI) / 180; return `${20 + r * Math.cos(a)} ${20 + r * Math.sin(a)}`; };
const arc = (from: number, to: number) => `M${point(from, 16)}A16 16 0 ${to - from > 180 ? 1 : 0} 1 ${point(to, 16)}`;

interface Props { def: ParamDef; value: number; onChange: (v: number, key?: string) => void; format?: (v: number) => string }

/** One setting as a knob with its name and value. Drag up or right, use the arrow keys, or double-click for the usual value. Written on release. */
export function Dial({ def, value, onChange, format = (v) => formatParam(def, v) }: Props) {
  const drag = useRef<{ x: number; y: number; unit: number } | null>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value, round = (v: number) => (def.step ? Number((Math.round(v / def.step) * def.step).toFixed(6)) : v);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, unit: toUnit(def, value) };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const px = e.clientX - d.x + d.y - e.clientY;
    if (draft === null && Math.abs(px) < 3) return;
    setDraft(round(fromUnit(def, d.unit + px / (e.shiftKey ? 900 : 180))));
  };
  const up = () => { drag.current = null; if (draft !== null && draft !== value) onChange(draft); setDraft(null); };
  const key = (e: KeyboardEvent) => {
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (by === undefined && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    let next = by === undefined ? (e.key === 'Home' ? def.min : def.max) : round(fromUnit(def, toUnit(def, value) + by * 0.01));
    // A whole step at least, where a hundredth of the range is less than that.
    if (by !== undefined && next === value) next = Math.min(def.max, Math.max(def.min, value + Math.sign(by) * (def.step ?? 0.01)));
    if (next !== value) onChange(next, `dial-${def.id}`);
  };
  const angle = (toUnit(def, shown) * 2 - 1) * SWEEP, zero = def.min < 0 && def.max > 0 ? (toUnit(def, 0) * 2 - 1) * SWEEP : def.id === 'lowpass' ? SWEEP : -SWEEP;
  return (
    <div className="sm-dial">
      <span className="sm-dial-name" aria-hidden>{def.name}</span>
      <div className="sm-knob" role="slider" tabIndex={0} aria-label={def.name} aria-valuemin={def.min} aria-valuemax={def.max} aria-valuenow={Math.round(shown * 1000) / 1000} aria-valuetext={format(shown)} title={`${def.name}: ${format(shown)}. Double-click for ${format(def.def)}`} data-owns-arrows
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; setDraft(null); }} onDoubleClick={() => { if (value !== def.def) onChange(def.def); }} onKeyDown={key}>
        <svg viewBox="0 0 40 40" aria-hidden>
          <path className="rail" d={arc(-SWEEP, SWEEP)} />
          {Math.abs(angle - zero) > 1 && <path className="value" d={arc(Math.min(zero, angle), Math.max(zero, angle))} />}
          <path className="hand" d={`M${point(angle, 5)}L${point(angle, 12)}`} />
        </svg>
      </div>
      <span className="sm-dial-value mono" aria-hidden>{format(shown)}</span>
    </div>
  );
}

export function Toggle({ on, label, title, onChange }: { on: boolean; label: string; title?: string; onChange: (on: boolean) => void }) {
  return <button type="button" className={`sm-toggle ${on ? 'on' : ''}`} aria-pressed={on} title={title} onClick={() => onChange(!on)}>{label}</button>;
}
