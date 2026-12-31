import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { Wave } from '../../audio/clips/drawWave';
import { Waveform } from '../../components/Waveform';
import { IconZoomIn, IconZoomOut } from '../pianoroll/icons';

export interface View { from: number; to: number }
export interface Placing {
  /** Where a share of the sound is in the view, as a percentage of its width. */
  left: (share: number) => number;
  /** The share of the sound under a point on the screen. */
  shareAt: (clientX: number) => number;
  view: View;
}

interface Props {
  wave: Wave;
  label: string;
  over?: (view: View) => (ctx: CanvasRenderingContext2D, width: number, height: number, token: (name: string) => string) => void;
  onPress?: (share: number, e: PointerEvent) => void;
  onLift?: () => void;
  onDouble?: (share: number) => void;
  tools?: ReactNode;
  children: (p: Placing) => ReactNode;
}

const ALL: View = { from: 0, to: 1 };
const fit = (from: number, span: number): View => { const s = Math.min(1, span), f = Math.max(0, Math.min(1 - s, from)); return { from: f, to: f + s }; };

/** A waveform that can be zoomed and scrolled, with the whole sound in small below it. Handles go on top as children. */
export function WaveView({ wave, label, over, onPress, onLift, onDouble, tools, children }: Props) {
  const [view, setView] = useState(ALL);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const span = view.to - view.from, least = Math.min(1, 200 / Math.max(1, wave.samples));
  const zoom = useCallback((by: number, about?: number) => setView((v) => {
    const s = Math.max(least, Math.min(1, (v.to - v.from) * by)), at = about ?? (v.from + v.to) / 2;
    return fit(at - ((at - v.from) / (v.to - v.from)) * s, s);
  }), [least]);
  const shareAt = useCallback((x: number) => { const r = box!.getBoundingClientRect(); return Math.max(0, Math.min(1, view.from + ((x - r.left) / r.width) * (view.to - view.from))); }, [box, view]);

  // Pinching a trackpad arrives as a wheel with Control held. React's own wheel events cannot stop the page from zooming.
  useEffect(() => {
    const el = box;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      const width = el.clientWidth || 1;
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(Math.exp(Math.max(-60, Math.min(60, e.deltaY)) * 0.012), shareAt(e.clientX)); return; }
      const by = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
      if (!by || span >= 1) return;
      e.preventDefault();
      setView((v) => fit(v.from + (by / width) * (v.to - v.from), v.to - v.from));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [box, zoom, shareAt, span]);

  // Two fingers spread to zoom and move to scroll.
  const fingers = useRef(new Map<number, number>()), pinch = useRef<{ gap: number; view: View; at: number } | null>(null);
  const startPinch = () => { const [a, b] = [...fingers.current.values()]; pinch.current = { gap: Math.max(20, Math.abs(a - b)), view, at: shareAt((a + b) / 2) }; };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button || (e.target as Element).closest('[role="slider"], button')) return;
    if (e.pointerType === 'touch') { fingers.current.set(e.pointerId, e.clientX); if (fingers.current.size === 2) { onLift?.(); startPinch(); return; } }
    if (fingers.current.size < 2) onPress?.(shareAt(e.clientX), e);
  };
  const move = (e: PointerEvent) => {
    if (!fingers.current.has(e.pointerId)) return;
    fingers.current.set(e.pointerId, e.clientX);
    const p = pinch.current;
    if (!p || fingers.current.size !== 2) return;
    const [a, b] = [...fingers.current.values()], r = box!.getBoundingClientRect();
    const s = Math.max(least, Math.min(1, ((p.view.to - p.view.from) * p.gap) / Math.max(20, Math.abs(a - b))));
    setView(fit(p.at - (((a + b) / 2 - r.left) / r.width) * s, s));
  };
  const up = (e: PointerEvent) => { fingers.current.delete(e.pointerId); pinch.current = null; onLift?.(); };

  const paint = useCallback((ctx: CanvasRenderingContext2D, w: number, h: number, token: (n: string) => string) => over?.(view)(ctx, w, h, token), [over, view]);
  return (
    <div className="wv">
      <div className="wv-tools">
        {tools}
        <span className="wv-zoom" role="group" aria-label="Zoom">
          <button type="button" className="icon-btn" aria-label="Zoom out" title="Zoom out" disabled={span >= 1} onClick={() => zoom(2)}><IconZoomOut /></button>
          <button type="button" className="icon-btn" aria-label="Zoom in" title="Zoom in. Or hold Control and turn the wheel" disabled={span <= least * 1.01} onClick={() => zoom(0.5)}><IconZoomIn /></button>
          <button type="button" className="btn ghost" disabled={span >= 1} onClick={() => setView(ALL)}>All</button>
        </span>
      </div>
      <div ref={setBox} className="wv-box" role="group" aria-label={label} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onDoubleClick={(e) => { if (!(e.target as Element).closest('[role="slider"], button')) onDouble?.(shareAt(e.clientX)); }}>
        <Waveform wave={wave} from={view.from} to={view.to} colour="--wave" over={paint} />
        {children({ left: (s) => ((s - view.from) / span) * 100, shareAt, view })}
      </div>
      <Overview wave={wave} view={view} onView={(from) => setView((v) => fit(from, v.to - v.from))} />
    </div>
  );
}

function Overview({ wave, view, onView }: { wave: Wave; view: View; onView: (from: number) => void }) {
  const span = view.to - view.from, all = span >= 1, grab = useRef<number | null>(null);
  const at = (e: PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); return (e.clientX - r.left) / r.width; };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button || all) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const x = at(e);
    // Beside the window the window comes to the pointer; inside it, it is taken along.
    grab.current = x >= view.from && x <= view.to ? x - view.from : span / 2;
    onView(x - grab.current);
  };
  const key = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -0.1, ArrowRight: 0.1, PageUp: -1, PageDown: 1 }[e.key];
    if (by === undefined && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    onView(by === undefined ? (e.key === 'Home' ? 0 : 1) : view.from + by * span);
  };
  return (
    <div className={`wv-over ${all ? 'all' : ''}`} role="slider" aria-label="Part of the sound in view" aria-disabled={all} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(view.from * 100)}
      aria-valuetext={all ? 'All of it' : `${Math.round(view.from * 100)} to ${Math.round(view.to * 100)} percent`} tabIndex={all ? -1 : 0} data-owns-arrows
      onPointerDown={down} onPointerMove={(e) => { if (grab.current !== null) onView(at(e) - grab.current); }} onPointerUp={() => { grab.current = null; }} onPointerCancel={() => { grab.current = null; }} onKeyDown={key}>
      <Waveform wave={wave} colour="--faint" />
      <i style={{ left: `${view.from * 100}%`, width: `${span * 100}%` }} />
    </div>
  );
}

interface HandleProps {
  at: number;
  label: string;
  /** Length of the sound, for the time that is read out. */
  seconds: number;
  place: Placing;
  kind?: 'cut' | 'start' | 'end' | 'loop' | 'fade' | 'hit';
  selected?: boolean;
  /** Reached with the Tab key. */
  tab?: boolean;
  text?: string;
  onFocus?: () => void;
  /** While dragging, and null when it was given up. */
  onDraft: (to: number | null) => void;
  /** `fine` is true for the arrow keys, which go exactly where they say. */
  onMove: (to: number, fine: boolean) => void;
  onRemove?: () => void;
}

/** A line across the waveform that can be dragged or moved with the arrow keys. */
export function WaveHandle({ at, label, seconds, place, kind = 'cut', selected, tab = true, text, onFocus, onDraft, onMove, onRemove }: HandleProps) {
  const drag = useRef<{ x: number; off: number; to: number | null } | null>(null);
  const [dragging, setDragging] = useState(false);
  const left = place.left(at);
  if ((left < -0.5 || left > 100.5) && !dragging) return null;
  const end = (keep: boolean) => { const d = drag.current; drag.current = null; setDragging(false); onDraft(null); if (keep && d && d.to !== null) onMove(d.to, false); };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && drag.current) { e.preventDefault(); e.stopPropagation(); end(false); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && onRemove) { e.preventDefault(); onRemove(); return; }
    const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    onMove(Math.max(0, Math.min(1, at + (by * (e.shiftKey ? 0.01 : 0.001)) / Math.max(0.001, seconds))), true);
  };
  return (
    <div className={`wv-handle ${kind} ${selected ? 'selected' : ''} ${left > 80 ? 'flip' : ''}`} style={{ left: `${left}%` }} role="slider" tabIndex={tab ? 0 : -1} aria-label={label} aria-valuemin={0} aria-valuemax={Math.round(seconds * 1000)} aria-valuenow={Math.round(at * seconds * 1000)}
      aria-valuetext={`${(at * seconds).toFixed(3)} seconds`} title={`${label}: ${(at * seconds).toFixed(3)} s. Drag, or use the arrow keys${onRemove ? '. Delete takes it away' : ''}`} data-owns-arrows onFocus={onFocus} onKeyDown={key}
      onPointerDown={(e) => { if (e.button) return; e.preventDefault(); e.stopPropagation(); e.currentTarget.focus({ preventScroll: true }); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, off: at - place.shareAt(e.clientX), to: null }; setDragging(true); }}
      onPointerMove={(e) => { const d = drag.current; if (!d || (d.to === null && Math.abs(e.clientX - d.x) < 3)) return; d.to = Math.max(0, Math.min(1, place.shareAt(e.clientX) + d.off)); onDraft(d.to); }}
      onPointerUp={() => end(true)} onPointerCancel={() => end(false)}>
      <span aria-hidden>{text}</span>
    </div>
  );
}
