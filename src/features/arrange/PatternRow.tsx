// The drum patterns of a track, drawn as blocks where they play. Moving a block is done with the other regions, in
// useClipDrag. By its right edge it plays more or fewer rounds: the song changes once, when the pointer is let go.
import { useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { useStudio } from '../../app/studio';
import { STEP_TICKS } from '../../music/timing';
import { patternTicks, stepTicks } from '../../audio/patterns';
import type { Pattern, PatternBlock } from '../../state/daw';
import { moveBlock } from '../../state/patterns';
import type { Span } from './layout';

/** Hits of every round as small squares, one row for each lane that is used. */
function hits(p: Pattern, length: number, lead: number): string {
  const lanes = p.lanes.filter((l) => l.steps.length), one = patternTicks(p), step = stepTicks(p), h = 100 / Math.max(4, lanes.length);
  let d = '';
  for (let at = -(lead % one); at < length; at += one) lanes.forEach((l, i) => { for (const s of l.steps) { const x = at + s.at * step + (s.shift ?? 0); if (x > -step && x < length) d += `M${x} ${(100 - (i + 0.85) * h).toFixed(1)}h${step * 0.7}v${(h * 0.7).toFixed(1)}h${-step * 0.7}z`; } });
  return d;
}

interface Drag { id: string; x: number; from: PatternBlock; to: PatternBlock }

export function PatternRow({ blocks: there, ppt, span, selected, onSelect }: { blocks: readonly PatternBlock[]; ppt: number; span: Span; selected: ReadonlySet<string>; onSelect: (id: string) => void }) {
  const { api, project: p } = useStudio();
  const [drag, setDrag] = useState<Drag | null>(null), live = useRef<Drag | null>(null);
  const patterns = useMemo(() => new Map(p.patterns.map((x) => [x.id, x])), [p.patterns]);
  const show = (d: Drag | null) => { live.current = d; setDrag(d); };
  const down = (e: PointerEvent<HTMLDivElement>, b: PatternBlock) => {
    if (e.button || !(e.target as HTMLElement).closest('[data-grip]')) return;
    e.stopPropagation(); onSelect(b.id);
    e.currentTarget.setPointerCapture(e.pointerId);
    show({ id: b.id, x: e.clientX, from: b, to: b });
  };
  const move = (e: PointerEvent) => {
    const d = live.current;
    if (!d) return;
    const by = (e.clientX - d.x) / ppt, x = patterns.get(d.from.patternId), one = x ? patternTicks(x) : 16 * STEP_TICKS;
    show({ ...d, to: { ...d.from, length: Math.max(1, Math.round((d.from.length + by) / one)) * one } });
  };
  const up = () => {
    const d = live.current;
    if (!d) return;
    show(null);
    // A press that did not go anywhere only selects.
    if (d.to.length !== d.from.length) api.update((prev) => moveBlock(prev, d.id, d.to.start, d.to.length));
  };
  const blocks = there.map((b) => (drag?.id === b.id ? drag.to : b)).filter((b) => b.start < span.end && b.start + b.length > span.start);
  return (
    <>
      {blocks.map((b) => {
        const x = patterns.get(b.patternId);
        if (!x) return null;
        const round = patternTicks(x), lead = b.lead ?? 0;
        return (
          <div key={b.id} id={`block-${b.id}`} data-block={b.id} role="gridcell" aria-selected={selected.has(b.id)} aria-label={`${x.name}, pattern of ${x.steps} steps, ${+(b.length / round).toFixed(2)} rounds`}
            className={`arr-region arr-block ${selected.has(b.id) ? 'selected' : ''} ${drag?.id === b.id ? 'dragging' : ''}`} style={{ left: b.start * ppt, width: Math.max(3, b.length * ppt), '--round': `${round * ppt}px`, backgroundPositionX: -(lead % round) * ppt } as CSSProperties}
            onPointerDown={(e) => down(e, b)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => show(null)}>
            <svg viewBox={`0 0 ${b.length} 100`} preserveAspectRatio="none" aria-hidden><path d={hits(x, b.length, lead)} /></svg>
            <span className="arr-block-name">{x.name}</span>
            <i data-grip="end" />
          </div>
        );
      })}
    </>
  );
}
