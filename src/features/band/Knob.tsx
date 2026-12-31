import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { detent, panText } from './taper';

const SWEEP = 135;
const point = (deg: number, r: number) => { const a = ((deg - 90) * Math.PI) / 180; return `${20 + r * Math.cos(a)} ${20 + r * Math.sin(a)}`; };
const arc = (from: number, to: number) => `M${point(from, 16)}A16 16 0 ${to - from > 180 ? 1 : 0} 1 ${point(to, 16)}`;

/** Pan. Drag up or right for right; double-click for the centre. Written to the song on release. */
export function PanKnob({ value, label, onPreview, onCommit, onShow, held }: { held?: string; value: number; label: string; onPreview: (v: number) => void; onCommit: (v: number, key?: string) => void; onShow: (v: number | null) => void }) {
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  const show = (v: number | null) => { setDraft(v); onShow(v); };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button || held) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const px = e.clientX - d.x + d.y - e.clientY;
    if (draft === null && Math.abs(px) < 3) return;
    const v = detent(value + px / (e.shiftKey ? 400 : 100));
    show(v); onPreview(v);
  };
  const up = () => { drag.current = null; if (draft !== null && draft !== value) onCommit(draft); show(null); };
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
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; onPreview(value); show(null); }} onDoubleClick={() => { if (value && !held) onCommit(0); }} onKeyDown={key}>
      <svg viewBox="0 0 40 40" aria-hidden>
        <path className="rail" d={arc(-SWEEP, SWEEP)} />
        {Math.abs(angle) > 1 && <path className="value" d={arc(Math.min(0, angle), Math.max(0, angle))} />}
        <path className="hand" d={`M${point(angle, 5)}L${point(angle, 12)}`} />
      </svg>
    </div>
  );
}
