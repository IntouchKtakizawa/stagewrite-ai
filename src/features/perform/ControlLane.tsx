import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { useStudio } from '../../app/studio';
import { BEND_MAX, BEND_RANGE, restOf } from '../../audio/controls';
import { IconTrash } from '../../components/Icons';
import { NumberField } from '../../components/NumberField';
import { snapDown, snapNear, snapNext } from '../../music/notes';
import type { Section, Track } from '../../state/project';
import { CONTROL, type ControlPoint } from '../../state/schema';
import { between, LANES, setBendRange, setLane, settle, slope, useLane, valueAt, valueText } from './lane';
import { setMoves } from './take';
import './perform.css';

interface Props {
  section: Section; track: Track;
  /** The grid above. The lane follows its scrolling and its zoom. */
  scroll: RefObject<HTMLDivElement | null>; sizer: RefObject<HTMLDivElement | null>;
  content: number; length: number; bar: number; beat: number; grid: number; snap: boolean;
}
interface View { x: number; ppt: number; w: number }
interface Drag { from: number; to: number; at: { tick: number; value: number }; erase: boolean; steps: Map<number, number> }

const HEIGHT = 72, PAD = 5, NONE: ControlPoint[] = [];
const yOf = (value: number) => PAD + (1 - value) * (HEIGHT - PAD * 2);

/** Pedals and wheels of the open part: drawn, erased and read under the notes they belong to. */
export function ControlLane({ section, track, scroll, sizer, content, length, bar, beat, grid, snap }: Props) {
  const { api, project: p } = useStudio(), { control } = useLane();
  const [view, setView] = useState<View>({ x: 0, ppt: 0.1, w: 0 }), [erasing, setErasing] = useState(false), [draft, setDraft] = useState<ControlPoint[] | null>(null), [cursor, setCursor] = useState(0);
  const drag = useRef<Drag | null>(null), area = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const s = scroll.current!, z = sizer.current!;
    const read = () => setView((v) => { const next = { x: s.scrollLeft, ppt: z.offsetWidth / content, w: s.clientWidth }; return next.x === v.x && next.ppt === v.ppt && next.w === v.w ? v : next; });
    read();
    const o = new ResizeObserver(read);
    o.observe(s); o.observe(z);
    s.addEventListener('scroll', read, { passive: true });
    return () => { o.disconnect(); s.removeEventListener('scroll', read); };
  }, [scroll, sizer, content]);

  const saved = section.controls?.[track.id] ?? NONE, points = draft ?? saved, range = track.bend ?? BEND_RANGE, pedal = control === CONTROL.sustain, label = LANES.find((l) => l.control === control)!.label;
  const { x, ppt, w } = view, xOf = (tick: number) => tick * ppt - x;

  const write = (next: ControlPoint[], key?: string) => {
    api.update((q) => {
      const i = q.sections.findIndex((s) => s.id === section.id);
      return i < 0 || !q.tracks.some((t) => t.id === track.id) || JSON.stringify(next) === JSON.stringify(q.sections[i].controls?.[track.id] ?? []) ? q : setMoves(q, i, track.id, next);
    }, { key });
  };

  // ---------- pointer ----------
  const place = (e: PointerEvent) => {
    const r = area.current!.getBoundingClientRect();
    return { tick: Math.min(length, Math.max(0, (e.clientX - r.left + x) / ppt)), value: settle(control, 1 - (e.clientY - r.top - PAD) / (HEIGHT - PAD * 2)) };
  };
  const draw = (d: Drag) => {
    const free = !pedal && !d.erase, near = (t: number) => (snap && !free ? snapNear(t, grid, bar) : t);
    let from = near(d.from), to = near(d.to);
    // One click fills the step it is in.
    if (to - from < 1) { from = snap ? snapDown(d.from, grid, bar) : d.from; to = snap ? snapNext(from, grid, bar) : from + grid; }
    const steps = d.erase ? [{ tick: Math.round(from), value: restOf(control) }] : pedal ? [{ tick: Math.round(from), value: 1 }] : [...d.steps].map(([tick, value]) => ({ tick, value })).sort((a, b) => a.tick - b.tick);
    setDraft(between(saved, control, from, to, length, steps));
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 2) return;
    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    const at = place(e);
    drag.current = { from: at.tick, to: at.tick, at, erase: erasing || e.button === 2, steps: new Map([[Math.round(at.tick), at.value]]) };
    setCursor(snapDown(Math.min(length - 1, at.tick), grid, bar));
    draw(drag.current);
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const at = place(e), a = Math.min(d.at.tick, at.tick), b = Math.max(d.at.tick, at.tick);
    // Going back over a place draws it again.
    for (const t of d.steps.keys()) if (t >= a && t <= b) d.steps.delete(t);
    for (const s of slope(d.at, at)) d.steps.set(s.tick, settle(control, s.value));
    d.from = Math.min(d.from, a); d.to = Math.max(d.to, b); d.at = at;
    draw(d);
  };
  const up = () => { if (drag.current && draft) write(draft); drag.current = null; setDraft(null); };
  const cancel = () => { drag.current = null; setDraft(null); };

  // ---------- keyboard ----------
  const here = Math.min(cursor, snapDown(length - 1, grid, bar)), next = Math.min(length, snapNext(here, grid, bar)), value = valueAt(points, control, here);
  const key = (e: KeyboardEvent) => {
    const set = (v: number) => write(between(saved, control, here, next, length, [{ tick: here, value: v }]), `lane-${control}-${here}`);
    const step = pedal ? 1 : e.shiftKey ? 0.01 : 0.05;
    if (e.key === 'ArrowLeft') setCursor(here > 0 ? snapDown(here - 1, grid, bar) : 0);
    else if (e.key === 'ArrowRight') setCursor(next < length ? next : here);
    else if (e.key === 'Home') setCursor(0);
    else if (e.key === 'End') setCursor(snapDown(length - 1, grid, bar));
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') set(Math.min(1, Math.max(0, value + (e.key === 'ArrowUp' ? step : -step))));
    else if (e.key === 'Delete' || e.key === 'Backspace') set(restOf(control));
    else return;
    e.preventDefault(); e.stopPropagation();
    if (e.key.startsWith('Arrow') && scroll.current) { const at = xOf(here); if (at < 0 || at > w - 40) scroll.current.scrollTo({ left: Math.max(0, here * ppt - w / 2) }); }
  };

  // ---------- picture ----------
  const mine = useMemo(() => points.filter((q) => q.control === control), [points, control]);
  const rest = restOf(control), line: string[] = [];
  for (const q of mine) { if (q.tick * ppt - x > w) break; line.push(`H${xOf(q.tick).toFixed(1)}V${yOf(q.value).toFixed(1)}`); }
  const path = `M${xOf(0).toFixed(1)} ${yOf(rest)}${line.join('')}H${xOf(length).toFixed(1)}`;
  const every = bar * ppt < 24 ? bar * 4 : beat * ppt < 14 ? bar : beat, first = Math.floor(x / ppt / every) * every, marks: number[] = [];
  for (let t = first; t <= length && t * ppt - x <= w && ppt > 0; t += every) marks.push(t);
  const colour = `var(--track-${Math.max(0, p.tracks.findIndex((t) => t.id === track.id)) % 8})`, where = `Bar ${Math.floor(here / bar) + 1}, beat ${Number(((here % bar) / beat + 1).toFixed(2))}`;

  if (track.patch?.type === 'pads') return <section className="pf-lane" aria-label="Pedal and wheels"><p className="pf-none">Pads start and end by themselves, so pedals and wheels do not move them.</p></section>;
  return (
    <section className="pf-lane" aria-label="Pedal and wheels">
      <div className="pf-head">
        <select className="select" aria-label="Pedal or wheel to show" value={control} onChange={(e) => setLane({ control: Number(e.target.value) })}>
          {LANES.map((l) => <option key={l.control} value={l.control}>{l.label}{saved.some((q) => q.control === l.control) ? ' (used)' : ''}</option>)}
        </select>
        <button type="button" className="icon-btn" aria-label="Erase in the lane" title="Erase: drag over what should go. Right-drag does the same" aria-pressed={erasing} onClick={() => setErasing(!erasing)}><IconTrash size={16} /></button>
        {control === CONTROL.bend && <label className="pf-range"><span>Range</span><NumberField label="Pitch bend range in semitones" value={range} min={1} max={BEND_MAX} format={(v) => `${v} st`} onChange={(v, k) => api.update((q) => setBendRange(q, track.id, v), { key: k })} /></label>}
        <output className="pf-value" aria-hidden>{valueText(control, value, range)}</output>
      </div>
      <div className="pf-gutter" aria-hidden><span>{pedal ? 'Down' : control === CONTROL.bend ? `+${range}` : '100'}</span><span>{pedal ? 'Up' : control === CONTROL.bend ? `-${range}` : '0'}</span></div>
      <div className="pf-area" ref={area} role="slider" tabIndex={0} data-owns-arrows data-erase={erasing || undefined} aria-label={`${label} of ${track.name}. Left and right arrows choose a step, up and down change it, Delete clears it`}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value * 100)} aria-valuetext={`${where}: ${valueText(control, value, range)}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onContextMenu={(e) => e.preventDefault()} onKeyDown={key}>
        <svg width={w} height={HEIGHT} aria-hidden>
          {marks.map((t) => <path key={t} className={t % bar ? 'pf-beat' : 'pf-bar'} d={`M${xOf(t).toFixed(1)} 0V${HEIGHT}`} />)}
          <path className="pf-rest" d={`M0 ${yOf(rest)}H${w}`} />
          {length < content && <rect className="pf-past" x={Math.max(0, xOf(length))} y="0" width={Math.max(0, w - xOf(length))} height={HEIGHT} />}
          <rect className="pf-cursor" x={xOf(here)} y="1" width={Math.max(2, (next - here) * ppt)} height={HEIGHT - 2} />
          <path className="pf-fill" d={`${path}V${yOf(rest)}Z`} style={{ fill: colour }} />
          <path className="pf-line" d={path} style={{ stroke: colour }} />
        </svg>
      </div>
    </section>
  );
}
