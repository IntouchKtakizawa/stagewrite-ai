import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { flushSync } from 'react-dom';

interface Props {
  value: number;
  min: number;
  max: number;
  step?: number;
  label: string;
  /** Called with a key that stays the same for one drag, so a drag is one undo step. */
  onChange: (v: number, gesture: string) => void;
  format?: (v: number) => string;
  /** Read typed text that is not a plain number, such as a note name. Null leaves the value alone. */
  parse?: (text: string) => number | null;
  /** How far one step of a drag or an arrow key goes, when typing may be finer. */
  coarse?: number;
  className?: string;
}

/** A number as in a studio app: drag up or down, use the arrow keys, or click and type. */
export function NumberField({ value, min, max, step = 1, label, onChange, format = String, parse, coarse = step, className = '' }: Props) {
  const [text, setText] = useState<string | null>(null);
  const drag = useRef<{ y: number; from: number; moved: boolean; id: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);
  /** What the field showed when typing began. The text is rounded, so leaving it alone must not write it back. */
  const shown = useRef('');
  /** Just reached. The text it shows then is another one, so it is selected once that is there: typing replaces it. */
  const reached = useRef(false);
  useLayoutEffect(() => { if (reached.current && text !== null) { reached.current = false; input.current?.select(); } }, [text]);
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));

  const down = (e: PointerEvent<HTMLInputElement>) => {
    if (document.activeElement === e.currentTarget) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, from: value, moved: false, id: `${label}-${Date.now()}` };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dy = d.y - e.clientY;
    if (Math.abs(dy) > 3) d.moved = true;
    if (d.moved) { const v = clamp(d.from + Math.round(dy / 3) * coarse * (e.shiftKey ? 5 : 1)); if (v !== value) onChange(v, d.id); }
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    // What it shows changes with the focus, which would undo the selection if that came later.
    if (d && !d.moved) { flushSync(() => input.current?.focus()); input.current?.select(); }
  };
  const key = (e: KeyboardEvent<HTMLInputElement>) => {
    const dir = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    if (dir) { e.preventDefault(); setText(null); const v = clamp(value + dir * coarse * (e.shiftKey ? 10 : 1)); if (v !== value) onChange(v, label); }
    else if (e.key === 'Enter') e.currentTarget.blur();
    else if (e.key === 'Escape') { setText(null); requestAnimationFrame(() => input.current?.blur()); }
  };
  const commit = () => {
    if (text !== null && text !== shown.current) { const n = parse ? parse(text) : parseFloat(text.replace(',', '.')); if (n !== null && Number.isFinite(n) && clamp(n) !== value) onChange(clamp(n), `${label}-${Date.now()}`); }
    setText(null);
  };

  return (
    <input ref={input} className={`num ${className}`} role="spinbutton" inputMode="decimal" aria-label={label} title={`${label}: drag, use arrow keys, or click to type`}
      aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} aria-valuetext={format(value)} value={text ?? format(value)} autoComplete="off"
      onMouseDown={(e) => { if (document.activeElement !== e.currentTarget) e.preventDefault(); }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; }}
      onFocus={() => { reached.current = true; shown.current = parse ? format(value) : String(value); setText(shown.current); }} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={key} />
  );
}
