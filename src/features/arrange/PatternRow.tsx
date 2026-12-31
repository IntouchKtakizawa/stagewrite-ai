// The drum patterns of a track, drawn as blocks where they play. A block is dragged to move it, and by its
// right edge to play more or fewer rounds. The song changes once, when the pointer is let go.
import { useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { useStudio } from '../../app/studio';
import { STEP_TICKS } from '../../music/timing';
import { patternTicks, stepTicks } from '../../audio/patterns';
import type { Pattern, PatternBlock } from '../../state/daw';
import { blocksOf, moveBlock } from '../../state/patterns';
import type { Grid, Span } from './layout';

/** Hits of every round as small squares, one row for each lane that is used. */
function hits(p: Pattern, length: number, lead: number): string {
  const lanes = p.lanes.filter((l) => l.steps.length), one = patternTicks(p), step = stepTicks(p), h = 100 / Math.max(4, lanes.length);
  let d = '';
  for (let at = -lead; at < length; at += one) lanes.forEach((l, i) => { for (const s of l.steps) { const x = at + s.at * step + (s.shift ?? 0); if (x > -step && x < length) d += `M${x} ${(100 - (i + 0.85) * h).toFixed(1)}h${step * 0.7}v${(h * 0.7).toFixed(1)}h${-step * 0.7}z`; } });
  return d;
}

interface Drag { id: string; end: boolean; x: number; from: PatternBlock; to: PatternBlock }

export function PatternRow({ trackId, ppt, grid, span, selected, onSelect }: { trackId: string; ppt: number; grid: Grid; span: Span; selected: string | null; onSelect: (id: string) => void }) {
  const { api, project: p } = useStudio();
  const [drag, setDrag] = useState<Drag | null>(null), live = useRef<Drag | null>(null);
  const patterns = useMemo(() => new Map(p.patterns.map((x) => [x.id, x])), [p.patterns]);
  const show = (d: Drag | null) => { live.current = d; setDrag(d); };
  const down = (e: PointerEvent<HTMLDivElement>, b: PatternBlock) => {
    if (e.button) return;
    e.stopPropagation(); onSelect(b.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    show({ id: b.id, end: !!(e.target as HTMLElement).closest('[data-grip]'), x: e.clientX, from: b, to: b });
  };
  const move = (e: PointerEvent) => {
    const d = live.current;
    if (!d) return;
    const by = (e.clientX - d.x) / ppt, at = d.from.start + by;
    if (d.end) {
      const x = patterns.get(d.from.patternId), one = x ? patternTicks(x) : 16 * STEP_TICKS;
      show({ ...d, to: { ...d.from, length: Math.max(1, Math.round((d.from.length + by) / one)) * one } });
    } else show({ ...d, to: { ...d.from, start: Math.max(0, e.metaKey || e.ctrlKey ? Math.round(at / STEP_TICKS) * STEP_TICKS : grid.snap(at)) } });
  };
  const up = () => {
    const d = live.current;
    if (!d) return;
    show(null);
    // A press that did not go anywhere only selects. The block may also stand between two lines, and stay there.
    if (Math.abs(d.to.start - d.from.start) + Math.abs(d.to.length - d.from.length)) api.update((prev) => moveBlock(prev, d.id, d.to.start, d.to.length));
  };
  const blocks = blocksOf(p, trackId).map((b) => (drag?.id === b.id ? drag.to : b)).filter((b) => b.start < span.end && b.start + b.length > span.start);
  return (
    <>
      {blocks.map((b) => {
        const x = patterns.get(b.patternId);
        if (!x) return null;
        return (
          <div key={b.id} id={`block-${b.id}`} data-block={b.id} role="gridcell" aria-selected={selected === b.id} aria-label={`${x.name}, pattern of ${x.steps} steps, ${+(b.length / patternTicks(x)).toFixed(2)} rounds`}
            className={`arr-region arr-block ${selected === b.id ? 'selected' : ''} ${drag?.id === b.id ? 'dragging' : ''}`} style={{ left: b.start * ppt, width: Math.max(3, b.length * ppt), '--round': `${patternTicks(x) * ppt}px` } as CSSProperties}
            onPointerDown={(e) => down(e, b)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => show(null)}>
            <svg viewBox={`0 0 ${b.length} 100`} preserveAspectRatio="none" aria-hidden><path d={hits(x, b.length, b.lead ?? 0)} /></svg>
            <span className="arr-block-name">{x.name}</span>
            <i data-grip="end" />
          </div>
        );
      })}
    </>
  );
}
