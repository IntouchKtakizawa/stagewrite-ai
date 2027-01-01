import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatParam, fromUnit, toUnit, type ParamDef } from '../../audio/fx/types';
import { nudge, parseValue, tidy } from './values';

const SWEEP = 135;
const point = (deg: number, r: number) => { const a = ((deg - 90) * Math.PI) / 180; return `${20 + r * Math.cos(a)} ${20 + r * Math.sin(a)}`; };
const arc = (from: number, to: number) => `M${point(from, 16)}A16 16 0 ${to - from > 180 ? 1 : 0} 1 ${point(to, 16)}`;

interface Props { def: ParamDef; value: number; /** Why it cannot be turned now. */ held?: string; /** Address for MIDI learn. */ learn?: string; onPreview: (v: number) => void; onCommit: (v: number, key?: string) => void; /** The hand is off it, whether it was moved or not. */ onLetGo?: () => void }

/** A control of an effect. Drag, arrow keys, double-click for the default, or click the number to type one. */
export function ParamKnob({ def: d, value, held, learn, onPreview, onCommit, onLetGo }: Props) {
  const drag = useRef<{ x: number; y: number; at: number; moved: number | null } | null>(null);
  const knob = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const [typing, setTyping] = useState(false);
  /** Closing the field takes the focus away from it, which must not count as a second answer. */
  const answered = useRef(false);
  const shown = draft ?? value;
  const open = () => { answered.current = false; setTyping(true); };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button || held) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, at: toUnit(d, value), moved: null };
  };
  const move = (e: PointerEvent) => {
    const g = drag.current;
    if (!g) return;
    const px = e.clientX - g.x + g.y - e.clientY;
    if (g.moved === null && Math.abs(px) < 3) return;
    g.moved = tidy(d, fromUnit(d, g.at + px / (e.shiftKey ? 900 : 180)));
    setDraft(g.moved); onPreview(g.moved);
  };
  const up = () => { const v = drag.current?.moved ?? null; drag.current = null; if (v !== null && v !== value) onCommit(v); setDraft(null); onLetGo?.(); };
  const cancel = () => { if (drag.current) { drag.current = null; onPreview(value); setDraft(null); onLetGo?.(); } };
  const key = (e: KeyboardEvent) => {
    if (held) return;
    if (e.key === 'Enter') { e.preventDefault(); open(); return; }
    const by = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    const v = by !== undefined ? nudge(d, value, by) : e.key === 'Home' ? d.min : e.key === 'End' ? d.max : null;
    if (v === null) return;
    e.preventDefault();
    if (v !== value) onCommit(v, `fx-${d.id}`);
  };
  const angle = (toUnit(d, shown) * 2 - 1) * SWEEP, zero = d.min < 0 && d.max > 0 ? (toUnit(d, 0) * 2 - 1) * SWEEP : -SWEEP;
  const text = formatParam(d, shown);
  const type = (raw: string) => { if (answered.current) return; answered.current = true; const v = parseValue(d, raw); setTyping(false); knob.current?.focus({ preventScroll: true }); if (v !== null && v !== value) onCommit(v); };
  return (
    <div className="param" data-learn={learn}>
      <span className="param-name" aria-hidden>{d.name}</span>
      <div ref={knob} className={`knob ${held ? 'held' : ''}`} role="slider" tabIndex={0} aria-label={d.name} aria-disabled={held ? true : undefined} aria-valuemin={d.min} aria-valuemax={d.max} aria-valuenow={Number(shown.toPrecision(6))} aria-valuetext={text} title={held ?? `${d.name}: ${text}. Double-click for ${formatParam(d, d.def)}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onDoubleClick={() => { if (!held && value !== d.def) onCommit(d.def); }} onKeyDown={key}>
        <svg viewBox="0 0 40 40" aria-hidden>
          <path className="rail" d={arc(-SWEEP, SWEEP)} />
          {Math.abs(angle - zero) > 1 && <path className="value" d={arc(Math.min(zero, angle), Math.max(zero, angle))} />}
          <path className="hand" d={`M${point(angle, 5)}L${point(angle, 12)}`} />
        </svg>
      </div>
      {typing
        ? <input className="param-type" aria-label={`${d.name}, type a value`} defaultValue={text} autoFocus onFocus={(e) => e.target.select()} onBlur={(e) => type(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') type(e.currentTarget.value); else if (e.key === 'Escape') type(''); }} />
        : <button type="button" className="param-value" disabled={!!held} aria-label={`${d.name}: ${text}. Type a value`} title={held ?? 'Click to type a value'} onClick={open}>{held ? 'Auto' : text}</button>}
    </div>
  );
}
