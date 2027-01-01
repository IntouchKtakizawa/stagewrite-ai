import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { keyLabel } from '../../app/commands';
import { useStudio, useUi } from '../../app/studio';
import { laneValue } from '../../audio/automation';
import { engine } from '../../audio/engine';
import type { Project } from '../../state/schema';
import { MenuPopup, type MenuItem } from '../../components/Menu';
import { scalePoints } from '../../state/automate';
import type { Curve } from '../../state/daw';
import { addLane, addPoint, isSwitch, laneOf, movePoints, removePoints, setCurve, targetValue } from '../../state/mixer';
import { uid } from '../../music/theory';
import type { Channel } from '../band/channels';
import { useWritten } from '../mixer/useAutomation';
import { heightOf, linePath, valueAt, valueText } from './automation';
import { clearRange, copyRange, pasteRange, stretchItems, type Range } from './stretch';
import type { Grid, Span } from './layout';

const PAD = 7, CURVES: [Curve, string][] = [['linear', 'Straight to the next point'], ['smooth', 'Smooth to the next point'], ['slow', 'Slow at first, then fast'], ['fast', 'Fast at first, then slow'], ['hold', 'Hold until the next point']];
interface Drag { ids: ReadonlySet<string>; x: number; y: number; ticks: number; value: number; moved: boolean; /** The point under the pointer, which snaps. */ lead: string; only: string | null; /** A point that is only added when the pointer is let go. */ fresh?: { id: string; tick: number; value: number } }

/** The line of one control over a track. A press on it adds a point, a drag moves the chosen ones, and a drag with Shift chooses those it passes. */
export function AutomationLane({ channel: c, target, name, ppt, span, grid, height }: { channel: Channel; target: string; name: string; ppt: number; span: Span; grid: Grid; height: number }) {
  const { api, project: p } = useStudio();
  const lane = laneOf(p, c.id, target), stands = targetValue(p, c.id, target);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set()), [menu, setMenu] = useState<DOMRect | null>(null), [drag, setDrag] = useState<Drag | null>(null);
  const loop = useUi((s) => s.loopRegion), written = useWritten(c.id, target), [sweep, setSweep] = useState<{ from: number; to: number } | null>(null);
  const box = useRef<HTMLDivElement>(null), live = useRef<Drag | null>(null);
  // A point is dragged and the lane under it scrolls. `touch-action` cannot say so: it does nothing inside a drawing.
  useEffect(() => {
    const el = box.current!, hold = (e: TouchEvent) => { if (e.touches.length === 1 && (e.target as Element).closest('[data-point]')) e.preventDefault(); };
    el.addEventListener('touchstart', hold, { passive: false });
    return () => el.removeEventListener('touchstart', hold);
  }, []);
  const show = (d: Drag | null) => { live.current = d; setDrag(d); };
  const inner = height - 2 * PAD;
  // While dragging, the song stays as it is and the line is drawn as it will be.
  const dragged = useCallback((song: Project, d: Drag): Project => {
    let next = song;
    if (d.fresh) {
      next = addLane(song, c.id, target);
      const l = laneOf(next, c.id, target);
      if (!l) return song;
      // A new line starts level, so only what is after the new point changes.
      next = addPoint(next, l.id, d.fresh.tick, d.fresh.value, isSwitch(target) ? 'hold' : 'linear', d.fresh.id);
    }
    const l = laneOf(next, c.id, target);
    return l && d.moved ? movePoints(next, l.id, d.ids, d.ticks, d.value) : next;
  }, [c.id, target]);
  const shown = useMemo(() => (drag && (drag.moved || drag.fresh) ? laneOf(dragged(p, drag), c.id, target) ?? lane : lane), [p, lane, drag, dragged, c.id, target]);
  const path = useMemo(() => (shown?.points.length ? linePath(shown, target, ppt, span, height, PAD) : ''), [shown, target, ppt, span, height]);
  const y = (v: number) => PAD + (1 - heightOf(target, v)) * inner;
  const place = (e: { clientX: number; clientY: number }) => { const r = box.current!.getBoundingClientRect(); return { tick: Math.max(0, (e.clientX - r.left) / ppt), height: 1 - (e.clientY - r.top - PAD) / inner }; };
  const snap = (tick: number, free: boolean) => (free ? Math.round(tick) : grid.snap(tick));

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button) return;
    e.stopPropagation();
    const hit = (e.target as Element).closest<SVGElement>('[data-point]')?.dataset.point, free = e.metaKey || e.ctrlKey;
    e.currentTarget.setPointerCapture(e.pointerId);
    if (hit) {
      const next = e.shiftKey ? new Set(chosen) : chosen.has(hit) ? chosen : new Set([hit]);
      if (e.shiftKey) { if (chosen.has(hit)) (next as Set<string>).delete(hit); else (next as Set<string>).add(hit); }
      setChosen(next);
      if (next.has(hit)) show({ ids: next, x: e.clientX, y: e.clientY, ticks: 0, value: 0, moved: false, lead: hit, only: !e.shiftKey && next.size > 1 ? hit : null });
      return;
    }
    if (e.shiftKey) { const { tick } = place(e); setSweep({ from: tick, to: tick }); return; }
    const at = place(e), tick = snap(at.tick, free), id = uid() + uid(), value = valueAt(target, at.height);
    const d: Drag = { ids: new Set(), x: e.clientX, y: e.clientY, ticks: 0, value: 0, moved: false, lead: '', only: null, fresh: { id, tick, value } };
    const made = laneOf(dragged(api.current(), d), c.id, target)?.points.find((q) => q.tick === tick);
    if (made) show({ ...d, ids: new Set([made.id]), lead: made.id });
  };
  const move = (e: PointerEvent) => {
    if (sweep) { setSweep({ ...sweep, to: place(e).tick }); return; }
    const d = live.current, l = d && laneOf(dragged(api.current(), { ...d, moved: false }), c.id, target), lead = l?.points.find((q) => q.id === d?.lead);
    // A finger that moves scrolls the song. Only points themselves can be dragged with it.
    if (!d || !lead || (d.fresh && e.pointerType === 'touch')) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 3) return;
    const ticks = snap(lead.tick + dx / ppt, e.metaKey || e.ctrlKey) - lead.tick;
    show({ ...d, moved: true, ticks: e.shiftKey && Math.abs(dy) > Math.abs(dx) ? 0 : ticks, value: valueAt(target, heightOf(target, lead.value) - dy / inner) - lead.value });
  };
  const up = () => {
    if (sweep) { const [a, b] = [sweep.from, sweep.to].sort((m, n) => m - n); setChosen(new Set([...chosen, ...points.filter((q) => q.tick >= a && q.tick <= b).map((q) => q.id)])); setSweep(null); return; }
    const d = live.current;
    show(null);
    if (!d) return;
    if (d.fresh) setChosen(d.ids);
    if (d.moved || d.fresh) api.update((prev) => dragged(prev, d)); else if (d.only) setChosen(new Set([d.only]));
  };

  const points = lane?.points ?? [], first = points.find((q) => chosen.has(q.id)), last = points.findLast((q) => chosen.has(q.id)), count = points.filter((q) => chosen.has(q.id)).length;
  /** What copying and clearing apply to: from the first chosen point to the last, or else the loop. */
  const range: Range | null = first && last && last !== first ? { start: first.tick, end: last.tick, name: 'the chosen points' } : loop && { ...loop, name: 'the loop' };
  const scale = (by: number) => { if (lane) api.update((prev) => scalePoints(prev, lane.id, chosen, by, (v) => heightOf(target, v), (h) => valueAt(target, h)), { key: `scale-${lane.id}` }); };
  const remove = () => { if (lane) api.update((prev) => removePoints(prev, lane.id, chosen)); setChosen(new Set()); };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && live.current) { e.preventDefault(); e.stopPropagation(); show(null); return; }
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
      const run = { a: () => setChosen(new Set(points.map((q) => q.id))), c: () => { copyRange(api, c.id, target, range); }, x: () => { if (copyRange(api, c.id, target, range)) clearRange(api, c.id, target, range); }, v: () => pasteRange(api, c.id, target) }[e.key.toLowerCase()];
      if (run) { e.preventDefault(); e.stopPropagation(); run(); }
      return;
    }
    if (e.altKey && last !== first && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); scale(e.key === 'ArrowUp' ? 1.25 : 0.8); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key], rise = { ArrowUp: 1, ArrowDown: -1 }[e.key];
    if (by === undefined && rise === undefined && !['Delete', 'Backspace', 'Enter'].includes(e.key)) return;
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Enter') {
      const tick = Math.round(engine.tick);
      const after = api.update((prev) => { const on = addLane(prev, c.id, target), l = laneOf(on, c.id, target); return l ? addPoint(on, l.id, tick, l.points.length ? laneValue(l, tick) : stands, isSwitch(target) ? 'hold' : 'linear') : prev; });
      const made = laneOf(after ?? api.current(), c.id, target)?.points.find((q) => q.tick === tick);
      if (made) setChosen(new Set([made.id]));
      return;
    }
    if (!lane) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { if (first) remove(); return; }
    if (by !== undefined && e.shiftKey) { if (first) api.update((prev) => movePoints(prev, lane.id, chosen, by * grid.unitAt(first.tick), 0), { key: `auto-${lane.id}` }); return; }
    if (by !== undefined) { const i = first ? points.indexOf(first) + by : by > 0 ? 0 : points.length - 1, q = points[Math.max(0, Math.min(points.length - 1, i))]; if (q) setChosen(new Set([q.id])); return; }
    if (first) { const step = valueAt(target, heightOf(target, first.value) + rise! * (e.shiftKey ? 0.1 : 0.02)) - first.value; api.update((prev) => movePoints(prev, lane.id, chosen, 0, step), { key: `auto-${lane.id}` }); }
  };
  const context = (e: MouseEvent) => {
    const hit = (e.target as Element).closest<SVGElement>('[data-point]')?.dataset.point;
    e.preventDefault(); e.stopPropagation();
    if (hit && !chosen.has(hit)) setChosen(new Set([hit]));
    { const r = box.current!.getBoundingClientRect(); setMenu(e.clientX ? new DOMRect(e.clientX, e.clientY, 0, 0) : new DOMRect(r.left + (first?.tick ?? span.start) * ppt, r.top + 20, 0, 0)); }
  };
  const items: MenuItem[] = [
    ...CURVES.map(([id, label]) => ({ disabled: !first, why: 'choose a point first', id, label, checked: first?.curve === id, run: () => { if (lane) api.update((prev) => setCurve(prev, lane.id, chosen, id)); } })),
    { id: 'all', label: 'Select all points', hint: keyLabel('Mod+A'), rule: true, disabled: !points.length, why: 'nothing is drawn yet', run: () => setChosen(new Set(points.map((q) => q.id))) },
    { id: 'larger', label: 'Make their moves larger', hint: keyLabel('Alt+ArrowUp'), disabled: last === first, why: 'choose several points first', run: () => scale(1.25) },
    { id: 'smaller', label: 'Make their moves smaller', hint: keyLabel('Alt+ArrowDown'), disabled: last === first, why: 'choose several points first', run: () => scale(0.8) },
    ...stretchItems(api, c.id, target, range),
    { id: 'delete', label: count > 1 ? `Delete ${count} points` : 'Delete point', danger: true, rule: true, disabled: !first, why: 'choose a point first', run: remove },
  ];
  const now = first?.value ?? stands, text = valueText(p, c.id, target, now);
  return (<>
    <div ref={box} className={`arr-auto ${lane && !lane.on ? 'off' : ''}`} tabIndex={0} role="slider" aria-orientation="vertical" data-owns-arrows style={{ '--c': c.colour } as CSSProperties}
      aria-label={`${name} automation of ${c.name}. Enter adds a point at the playhead, left and right choose points, up and down change the value`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(heightOf(target, now) * 100)}
      aria-valuetext={first ? `${text}, point ${points.indexOf(first) + 1} of ${points.length}` : `${text}, ${points.length ? `${points.length} points` : 'no automation'}`}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { show(null); setSweep(null); }} onKeyDown={key} onContextMenu={context} onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}>
      {sweep && <i className="arr-auto-sweep" style={{ left: Math.min(sweep.from, sweep.to) * ppt, width: Math.abs(sweep.to - sweep.from) * ppt }} />}
      <svg width="100%" height={height} aria-hidden>
        {path ? <path className="line" d={path} /> : <line className="line rest" x1={span.start * ppt} x2={span.end * ppt} y1={y(stands)} y2={y(stands)} />}
        {written && written.length > 1 && <path className="written" d={`M${written.map((s) => `${(s.tick * ppt).toFixed(1)} ${y(s.value).toFixed(1)}`).join('L')}`} />}
        {shown?.points.filter((q) => q.tick >= span.start && q.tick <= span.end).map((q) => (
          <g key={q.id} data-point={q.id} className={`point ${chosen.has(q.id) ? 'chosen' : ''}`}><circle className="reach" cx={q.tick * ppt} cy={y(q.value)} r={11} /><circle cx={q.tick * ppt} cy={y(q.value)} r={4} /></g>
        ))}
      </svg>
      {drag && (() => { const q = shown?.points.find((x) => x.id === drag.lead); return q && <output className="arr-auto-value" style={{ left: q.tick * ppt, top: y(q.value) }}>{valueText(p, c.id, target, q.value)}</output>; })()}
    </div>
    {/* Beside the lane, or presses in the menu would reach it. */}
    {menu && <MenuPopup items={items} anchor={menu} label="Point" onClose={() => { setMenu(null); box.current?.focus(); }} />}
  </>);
}
