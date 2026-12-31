import { useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import type { Metres } from '../../music/metre';
import { tsLabel } from '../../music/timing';
import { dragRegion, rulerMarks, snapTick, type Grid, type Span } from './layout';

interface Props {
  metres: Metres;
  grid: Grid;
  total: number;
  /** Pixels per tick. */
  ppt: number;
  /** Pixels per bar. */
  zoom: number;
  span: Span;
  edges: readonly number[];
  loop: Span | null;
  loopOn: boolean;
  onLoop: (region: Span) => void;
  onToggleLoop: () => void;
  /** `done` is false while the pointer is still down. */
  onSeek: (tick: number, done: boolean) => void;
  onMenu: (at: DOMRect, tick: number) => void;
}

type Drag = { kind: 'seek' } | { kind: 'new' | 'start' | 'end'; from: number; x: number; moved: boolean } | { kind: 'body'; from: number; x: number; moved: boolean; region: Span };

/** Bar numbers. The lower part moves the playhead; the upper strip holds the loop. */
export function Ruler({ metres, grid, total, ppt, zoom, span, edges, loop, loopOn, onLoop, onToggleLoop, onSeek, onMenu }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [draft, setDraft] = useState<Span | null>(null);
  const raw = (e: MouseEvent) => (e.clientX - el.current!.getBoundingClientRect().left) / ppt;
  const at = (e: MouseEvent) => snapTick(raw(e), grid, edges, total);
  const shown = draft ?? loop;

  const down = (e: PointerEvent) => {
    if (e.button) return;
    el.current!.setPointerCapture(e.pointerId);
    const t = e.target as Element;
    const edge = t.closest<HTMLElement>('[data-edge]')?.dataset.edge as 'start' | 'end' | undefined;
    if (edge && loop) drag.current = { kind: edge, from: edge === 'start' ? loop.end : loop.start, x: e.clientX, moved: true };
    else if (t.closest('.arr-loop') && loop) drag.current = { kind: 'body', from: raw(e), x: e.clientX, moved: false, region: loop };
    else if (t.closest('.arr-loopstrip')) drag.current = { kind: 'new', from: at(e), x: e.clientX, moved: false };
    else { drag.current = { kind: 'seek' }; onSeek(at(e), false); }
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'seek') { onSeek(at(e), false); return; }
    if (!d.moved && Math.abs(e.clientX - d.x) < 4) return;
    d.moved = true;
    if (d.kind === 'body') {
      const len = d.region.end - d.region.start;
      const start = Math.min(total - len, snapTick(d.region.start + raw(e) - d.from, grid, edges, total));
      setDraft({ start: Math.max(0, start), end: Math.max(0, start) + len });
    } else setDraft(dragRegion(d.from, at(e), grid.unitAt(d.from), total));
  };
  const up = (e: PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setDraft(null);
    if (!d) return;
    if (d.kind === 'seek') onSeek(at(e), true);
    else if (draft) onLoop(draft);
    else if (d.kind === 'body') onToggleLoop();
    else if (d.kind === 'new') onSeek(at(e), true);
  };

  return (
    <div ref={el} className="arr-ruler" onContextMenu={(e) => { e.preventDefault(); onMenu(new DOMRect(e.clientX, e.clientY, 0, 0), at(e)); }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={(e) => { if (drag.current?.kind === 'seek') onSeek(at(e), true); drag.current = null; setDraft(null); }}>
      <div className="arr-loopstrip" title="Drag to set a loop" />
      {rulerMarks(span, metres, zoom).map((m) => <span key={m.tick} className={`arr-bar ${m.label ? 'numbered' : ''}`} style={{ left: Math.round(m.tick * ppt) }}>{m.label && m.bar}{m.metre && <i className="arr-metre" title={`${tsLabel(m.metre)} from bar ${m.bar}`}>{tsLabel(m.metre)}</i>}</span>)}
      {shown && (
        <div className={`arr-loop ${loopOn ? 'on' : ''}`} style={{ left: shown.start * ppt, width: Math.max(2, (shown.end - shown.start) * ppt) }} title={loopOn ? 'Loop. Drag to move, click to turn off' : 'Loop is off. Click to turn on'} data-testid="loop-region">
          <i data-edge="start" /><i data-edge="end" />
        </div>
      )}
    </div>
  );
}
