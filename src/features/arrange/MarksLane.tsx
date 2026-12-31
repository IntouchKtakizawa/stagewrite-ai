import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { flushSync } from 'react-dom';
import { useStudio } from '../../app/studio';
import { MenuPopup } from '../../components/Menu';
import { NumberField } from '../../components/NumberField';
import { Dialog } from '../../components/ui';
import { layoutSong } from '../../audio/arrange';
import { barAt, type Metres } from '../../music/metre';
import { tempoOf } from '../../music/tempo';
import { BPM_MAX, BPM_MIN } from '../../music/theory';
import { moveMark, placeTempo, removeMark, renameMark } from '../../state/marks';
import type { Project } from '../../state/project';
import type { Grid, Span } from './layout';

interface Mark { id: string; tick: number; text: string; kind: 'marker' | 'tempo' }
const marksOf = (p: Project): Mark[] => [
  ...p.markers.map((m) => ({ id: m.id, tick: m.tick, text: m.name, kind: 'marker' as const })),
  ...p.tempo.map((t) => ({ id: t.id, tick: t.tick, text: `${+t.bpm.toFixed(2)} BPM`, kind: 'tempo' as const })),
].sort((a, b) => a.tick - b.tick);
const barOf = (tick: number, metres: Metres) => `bar ${barAt(metres, tick).bar + 1}`;

/** Named places and changes of tempo, as flags under the bar numbers. */
export function MarksLane({ ppt, span, metres, grid, onSeek, onEdit }: { ppt: number; span: Span; metres: Metres; grid: Grid; onSeek: (tick: number) => void; onEdit: (id: string) => void }) {
  const { api, project: p } = useStudio();
  const [drag, setDrag] = useState<{ id: string; tick: number } | null>(null), [menu, setMenu] = useState<{ id: string; anchor: DOMRect } | null>(null);
  const live = useRef<{ id: string; x: number; from: number; to: number | null } | null>(null);
  const down = (e: PointerEvent, m: Mark) => { if (e.button) return; e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); live.current = { id: m.id, x: e.clientX, from: m.tick, to: null }; };
  const move = (e: PointerEvent) => {
    const d = live.current;
    if (!d || (d.to === null && Math.abs(e.clientX - d.x) < 4)) return;
    const raw = d.from + (e.clientX - d.x) / ppt;
    d.to = Math.max(0, e.metaKey || e.ctrlKey ? Math.round(raw) : grid.snap(raw));
    setDrag({ id: d.id, tick: d.to });
  };
  const up = () => { const d = live.current; live.current = null; setDrag(null); if (!d) return; const to = d.to; if (to === null) onSeek(d.from); else api.update((prev) => moveMark(prev, d.id, to)); };
  const remove = (id: string) => api.update((prev) => removeMark(prev, id));
  const key = (e: KeyboardEvent, m: Mark) => {
    const unit = grid.unitAt(m.tick), by = { ArrowLeft: -unit, ArrowRight: unit }[e.key];
    if (e.key === 'Escape' && live.current) { live.current = null; setDrag(null); }
    else if (e.key === 'Delete' || e.key === 'Backspace') remove(m.id);
    else if (e.key === 'F2') onEdit(m.id);
    else if (e.key === 'Enter' || e.key === ' ') onSeek(m.tick);
    else if (by) api.update((prev) => moveMark(prev, m.id, m.tick + by), { key: `mark-${m.id}` });
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  const context = (e: MouseEvent, m: Mark) => { e.preventDefault(); e.stopPropagation(); setMenu({ id: m.id, anchor: e.clientX ? new DOMRect(e.clientX, e.clientY, 0, 0) : e.currentTarget.getBoundingClientRect() }); };
  const marks = marksOf(p);
  return (
    <div className="arr-marks" role="group" aria-label="Markers and changes of tempo">
      {marks.map((m, i) => {
        const tick = drag?.id === m.id ? drag.tick : m.tick, next = marks[i + 1];
        if (tick > span.end || tick < span.start - 200 / ppt) return null;
        return (
          <button type="button" key={m.id} className={`arr-mark ${m.kind}`} data-owns-arrows style={{ left: tick * ppt, maxWidth: next && !drag ? Math.max(18, (next.tick - tick) * ppt - 2) : 200 }}
            aria-label={`${m.kind === 'marker' ? 'Marker' : 'Tempo'} ${m.text}, ${barOf(m.tick, metres)}`} title={`${m.text}, ${barOf(m.tick, metres)}. Click to go there, double-click to change, drag to move`}
            onPointerDown={(e) => down(e, m)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { live.current = null; setDrag(null); }} onDoubleClick={() => onEdit(m.id)} onKeyDown={(e) => key(e, m)} onContextMenu={(e) => context(e, m)}>{m.text}</button>
        );
      })}
      {menu && <MenuPopup label="Marker" anchor={menu.anchor} onClose={() => setMenu(null)} items={[{ id: 'edit', label: 'Change…', run: () => onEdit(menu.id) }, { id: 'delete', label: 'Delete', danger: true, run: () => remove(menu.id) }]} />}
    </div>
  );
}

/** The tempo from a place on. It has the focus with its number chosen, so that typing replaces it, and Enter is Done. */
function TempoRow({ value, onChange, onDone }: { value: number; onChange: (v: number, key: string) => void; onDone: () => void }) {
  const row = useRef<HTMLDivElement>(null);
  // The dialog takes the focus itself when it opens. What the field shows changes with the focus, and only then can it be chosen.
  useEffect(() => { const frame = requestAnimationFrame(() => { const field = row.current?.querySelector('input'); flushSync(() => field?.focus()); field?.select(); }); return () => cancelAnimationFrame(frame); }, []);
  return (
    <div className="prop" ref={row} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onDone(); } }}>
      <span className="label">Tempo</span><NumberField label="Tempo from here" value={value} min={BPM_MIN} max={BPM_MAX} step={0.01} coarse={1} format={(v) => `${+v.toFixed(2)} BPM`} onChange={onChange} />
    </div>
  );
}

const TEMPO_NOTE = ' Notes and automation follow the tempo. Recordings keep their own speed until you match them to it.';

/** A change of tempo that is not in the song before Done. */
function NewTempo({ tick, onClose }: { tick: number; onClose: () => void }) {
  const { api, project: p } = useStudio(), [bpm, setBpm] = useState(() => tempoOf(p).bpmAt(tick)), latest = useRef(bpm);
  const done = () => { api.update((prev) => placeTempo(prev, tick, latest.current)); onClose(); };
  return (
    <>
      <div className="dialog-body arr-length">
        {/* Leaving the field and Done come in one go, before the new value is drawn. */}
        <TempoRow value={bpm} onChange={(v) => { latest.current = v; setBpm(v); }} onDone={done} />
        <p className="muted">From {barOf(tick, layoutSong(p).metres)}.{TEMPO_NOTE}</p>
      </div>
      <div className="dialog-foot"><button type="button" className="btn ghost" onClick={onClose}>Cancel</button><button type="button" className="btn primary" onClick={done}>Done</button></div>
    </>
  );
}

/** `mark` is a marker or change of tempo by its id, or the place for a new change of tempo. */
export function MarkDialog({ mark, onClose }: { mark: string | number | null; onClose: () => void }) {
  const { api, project: p } = useStudio(), marker = p.markers.find((m) => m.id === mark), tempo = p.tempo.find((t) => t.id === mark), at = typeof mark === 'number' ? mark : null;
  return (
    <Dialog open={!!(marker || tempo) || at !== null} onClose={onClose} title={marker ? 'Marker' : 'Change of tempo'}>
      {at !== null ? <NewTempo tick={at} onClose={onClose} /> : <>
        <div className="dialog-body arr-length">
          {marker && <div className="prop"><label className="label" htmlFor="mark-name">Name</label><input id="mark-name" className="input" data-autofocus value={marker.name} maxLength={60} onFocus={(e) => e.currentTarget.select()} onChange={(e) => api.update((prev) => renameMark(prev, marker.id, e.target.value), { key: `mark-name-${marker.id}` })} /></div>}
          {tempo && <TempoRow value={tempo.bpm} onChange={(v, key) => api.update((prev) => placeTempo(prev, tempo.tick, v, tempo.id), { key })} onDone={onClose} />}
          <p className="muted">From {barOf((marker ?? tempo)?.tick ?? 0, layoutSong(p).metres)}.{tempo ? TEMPO_NOTE : ''}</p>
        </div>
        <div className="dialog-foot"><button type="button" className="btn ghost" onClick={() => { if (typeof mark === 'string') api.update((prev) => removeMark(prev, mark)); onClose(); }}>Delete</button><button type="button" className="btn primary" onClick={onClose}>Done</button></div>
      </>}
    </Dialog>
  );
}
