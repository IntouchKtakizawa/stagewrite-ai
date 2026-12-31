import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { IconMinus, IconPlus } from '../../components/Icons';
import { pitchName } from '../pianoroll/names';
import type { Notes } from './useNotes';

const BLACK = [1, 3, 6, 8, 10], isBlack = (p: number) => BLACK.includes(p % 12);
const OCTAVES = 3;

/** Three octaves to play with a finger, a mouse or the arrow and Enter keys. */
export function Keyboard({ notes, root, flats }: { notes: Notes; root: number; flats: boolean }) {
  const [low, setLow] = useState(() => Math.max(0, Math.min(96 - 12, Math.floor(root / 12) * 12 - 12)));
  const pitches = Array.from({ length: OCTAVES * 12 + 1 }, (_, i) => low + i).filter((p) => p < 128), whites = pitches.filter((p) => !isBlack(p));
  const [focus, setFocus] = useState(root), tab = pitches.includes(focus) ? focus : pitches[0];
  const down = useRef(new Map<number, number>()), box = useRef<HTMLDivElement>(null);
  const under = (e: PointerEvent) => { const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-pitch]'); return el && box.current?.contains(el) ? Number(el.dataset.pitch) : null; };
  const start = (e: PointerEvent) => {
    const p = under(e);
    if (e.button || p === null) return;
    e.preventDefault();
    box.current!.setPointerCapture(e.pointerId);
    box.current!.querySelector<HTMLElement>(`[data-pitch="${p}"]`)?.focus({ preventScroll: true });
    down.current.set(e.pointerId, p); notes.press(p, 100, e.timeStamp);
  };
  // Sliding over the keys plays one after the other.
  const move = (e: PointerEvent) => { const was = down.current.get(e.pointerId), p = was === undefined ? null : under(e); if (p === null || p === was) return; notes.lift(was!, e.timeStamp); down.current.set(e.pointerId, p); notes.press(p, 100, e.timeStamp); };
  const end = (e: PointerEvent) => { const p = down.current.get(e.pointerId); if (p !== undefined) { down.current.delete(e.pointerId); notes.lift(p, e.timeStamp); } };
  const key = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: -12, ArrowUp: 12 }[e.key];
    if (!by) return;
    e.preventDefault();
    const next = tab + by;
    if (pitches.includes(next)) { setFocus(next); box.current!.querySelector<HTMLElement>(`[data-pitch="${next}"]`)?.focus(); }
  };
  return (
    <div className="sm-keyboard">
      <button type="button" className="icon-btn" aria-label="An octave lower" title="An octave lower" disabled={low <= 0} onClick={() => setLow((l) => Math.max(0, l - 12))}><IconMinus size={15} /></button>
      <div ref={box} className="sm-keys" role="group" aria-label="Keyboard" data-owns-arrows onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onKeyDown={key}>
        {pitches.map((p) => {
          const before = whites.filter((w) => w < p).length, width = 100 / whites.length, black = isBlack(p);
          return <button key={p} type="button" data-pitch={p} tabIndex={p === tab ? 0 : -1} className={`${black ? 'black' : 'white'} ${notes.lit.has(p) ? 'lit' : ''}`} style={black ? { left: `${before * width - width * 0.32}%`, width: `${width * 0.64}%` } : { left: `${before * width}%`, width: `${width}%` }}
            aria-label={`${pitchName(p, flats)}${p === root ? ', root note' : ''}`} onFocus={() => setFocus(p)} onClick={(e) => { if (e.detail === 0) { notes.press(p); setTimeout(() => notes.lift(p), 300); } }}>
            {(p === root || p % 12 === 0) && <span aria-hidden className={p === root ? 'root' : ''}>{pitchName(p, flats)}</span>}
          </button>;
        })}
      </div>
      <button type="button" className="icon-btn" aria-label="An octave higher" title="An octave higher" disabled={low + OCTAVES * 12 >= 120} onClick={() => setLow((l) => l + 12)}><IconPlus size={15} /></button>
    </div>
  );
}
