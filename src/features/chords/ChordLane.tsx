import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { setUi, useStudio } from '../../app/studio';
import { useNames } from '../../app/names';
import { useAudition } from '../../app/audition';
import { useTransport } from '../../app/transport';
import { IconLock } from '../../components/Icons';
import { chordFunction, chordNumeral, chordRole, chordSymbol, type Chord } from '../../music/theory';
import { barTicks, beatTicks, PPQ } from '../../music/timing';
import { sectionSig, sectionTicks } from '../../state/project';
import { fitChordName } from '../arrange/layout';
import { Sym } from '../../components/Sym';
import { beatsLabel, MIN_BEATS, moveRoot, reorder, resize } from './edit';

/** Narrowest a bar may get before the lane scrolls instead. */
const MIN_BAR = 104;

type Gesture =
  | { kind: 'move'; id: string; from: number; to: number; x: number; live: boolean }
  | { kind: 'size'; id: string; beats: number; from: number; x: number; live: boolean };

export function ChordLane({ selected, onEdit, onRemove }: { selected: string | null; onEdit: (fn: (chords: Chord[]) => Chord[], key?: string) => void; onRemove: (id: string) => void }) {
  const { project: p, section, auditionChord } = useStudio(), { key: home, flats, spell } = useNames();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [g, setG] = useState<Gesture | null>(null);
  const auditioning = useAudition((a) => a !== null);
  const now = useTransport((s) => (s.pos && s.pos.sectionIndex === p.activeSection ? s.pos.chordIndex : -1));

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const ts = sectionSig(p, section), bar = barTicks(ts), beat = beatTicks(ts);
  const chords = g?.kind === 'size' && g.live ? resize(section.chords, g.id, g.beats) : section.chords;
  const total = Math.max(sectionTicks(section, p.timeSig), chords.reduce((n, c) => n + c.beats * PPQ, 0), bar);
  const bars = Math.ceil(total / bar), inner = Math.max(width - 1, bars * MIN_BAR), ppt = inner / (bars * bar);
  const starts: number[] = [];
  chords.reduce((at, c) => { starts.push(at); return at + c.beats * PPQ; }, 0);
  const at = chords.findIndex((c) => c.id === selected);
  // An undo or a delete during a drag changes what is being dragged, so the drag ends there.
  useEffect(() => { setG(null); }, [section.chords]);

  // Keep the chosen chord in view when it was chosen from somewhere else.
  const left = at < 0 ? 0 : starts[at] * ppt, right = at < 0 ? 0 : left + chords[at].beats * PPQ * ppt;
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || at < 0 || g) return;
    // Keys act on the focused chord, so focus goes along when a paste or a split chooses another one.
    if (el.contains(document.activeElement)) el.querySelector<HTMLElement>(`[data-chord="${selected}"]`)?.focus({ preventScroll: true });
    if (left < el.scrollLeft) el.scrollLeft = left - 8;
    else if (right > el.scrollLeft + el.clientWidth) el.scrollLeft = right - el.clientWidth + 8;
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps
  // One that was added at the end without being chosen comes into view too.
  const count = useRef(chords.length);
  useLayoutEffect(() => { if (at < 0 && box.current && chords.length > count.current) box.current.scrollLeft = starts[chords.length - 1] * ppt - 8; count.current = chords.length; }, [chords.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const focus = (id: string) => requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-chord="${id}"]`)?.focus());
  const choose = (c: Chord | undefined, hear: boolean) => { if (!c) return; setUi({ chordId: c.id }); if (hear) auditionChord(c); };

  const tickAt = (x: number) => { const el = box.current!; return (x - el.getBoundingClientRect().left + el.scrollLeft) / ppt; };
  const down = (e: PointerEvent<HTMLElement>, c: Chord, i: number) => {
    if (e.button || (e.pointerType === 'touch' && c.id !== selected)) return;
    const size = (e.target as HTMLElement).dataset.edge !== undefined;
    e.currentTarget.setPointerCapture(e.pointerId);
    setG(size ? { kind: 'size', id: c.id, beats: c.beats, from: c.beats, x: e.clientX, live: false } : { kind: 'move', id: c.id, from: i, to: i, x: e.clientX, live: false });
  };
  const move = (e: PointerEvent) => {
    if (!g) return;
    const live = g.live || Math.abs(e.clientX - g.x) > 4;
    if (!live) return;
    if (g.kind === 'size') {
      const unit = (e.shiftKey ? PPQ / 4 : beat) / PPQ;
      setG({ ...g, live, beats: Math.max(Math.min(unit, g.from), Math.round((g.from + (e.clientX - g.x) / ppt / PPQ) / unit) * unit) });
    } else {
      const t = tickAt(e.clientX);
      const to = section.chords.findIndex((c, i) => t < starts[i] + c.beats * PPQ);
      setG({ ...g, live, to: to < 0 ? section.chords.length - 1 : to });
    }
  };
  const up = (commit: boolean) => {
    const done = g;
    setG(null);
    if (!done?.live || !commit) return;
    if (done.kind === 'size') onEdit((l) => resize(l, done.id, done.beats));
    else onEdit((l) => reorder(l, l.findIndex((c) => c.id === done.id), done.to));
    setUi({ chordId: done.id });
  };

  const key = (e: KeyboardEvent, c: Chord, i: number) => {
    const mod = e.metaKey || e.ctrlKey, side = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, rise = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    if (e.altKey) return;
    if (side && mod) onEdit((l) => reorder(l, i, i + side));
    else if (side && e.shiftKey) onEdit((l) => resize(l, c.id, Math.max(MIN_BEATS, c.beats + (side * beat) / PPQ)), `chord-length-${c.id}`);
    else if (side) { const to = section.chords[i + side]; if (to) { choose(to, false); focus(to.id); } }
    else if (rise && !mod) { const next = moveRoot(c, (c.root + rise * (e.shiftKey ? 7 : 1) + 24) % 12); onEdit((l) => l.map((x) => (x.id === c.id ? next : x)), `chord-root-${c.id}`); auditionChord(next); }
    else if (e.key === 'Home' || e.key === 'End') { const to = section.chords.at(e.key === 'Home' ? 0 : -1); if (to) { choose(to, false); focus(to.id); } }
    else if (e.key === 'Enter') choose(c, true);
    else if (e.key === 'Escape' && g) up(false);
    else if ((e.key === 'Backspace' || e.key === 'Delete') && !mod) { const to = section.chords[i + 1] ?? section.chords[i - 1]; onRemove(c.id); if (to) focus(to.id); }
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const names = chords.map((c) => chordSymbol(c, flats, spell));
  const small = chords.some((c, i) => fitChordName(names[i], c.beats * PPQ * ppt)?.small);
  const marker = g?.kind === 'move' && g.live && g.to !== g.from && chords[g.to] ? (g.to > g.from ? starts[g.to] + chords[g.to].beats * PPQ : starts[g.to]) * ppt : null;
  return (
    <div ref={box} className="chl" data-gesture={g?.live ? g.kind : undefined}>
      <div className="chl-inner" style={{ width: inner }}>
        <div className="chl-ruler" aria-hidden>{Array.from({ length: bars }, (_, b) => <span key={b} style={{ left: b * bar * ppt }}>{b + 1}</span>)}</div>
        <div className="chl-lane" role="group" aria-label={`Chords of ${section.name}`} data-owns-arrows
          style={{ backgroundSize: `${bar * ppt}px 100%, ${beat * ppt}px 100%` }}>
          {chords.map((c, i) => {
            const w = c.beats * PPQ * ppt, fn = chordFunction(c, home.tonic, home.mode), fits = fitChordName(names[i], w, small), on = c.id === selected;
            return (
              <button key={c.id} type="button" data-chord={c.id} data-fn={fn} className={`chl-chord ${on ? 'selected' : ''} ${!auditioning && now === i ? 'now' : ''} ${g?.id === c.id && g.live ? 'held' : ''}`}
                style={{ left: starts[i] * ppt, width: w }} aria-pressed={on} tabIndex={on || (at < 0 && i === 0) ? 0 : -1}
                aria-label={`${names[i]}, ${chordNumeral(c, home.tonic, home.mode)}, ${chordRole(c, home.tonic, home.mode).label}, ${beatsLabel(c.beats, ts)}, bar ${Math.floor(starts[i] / bar) + 1}${c.locked ? ', locked' : ''}`}
                title={`${names[i]}, ${beatsLabel(c.beats, ts)}`}
                onClick={() => choose(section.chords[i], true)} onKeyDown={(e) => key(e, c, i)}
                onPointerDown={(e) => down(e, c, i)} onPointerMove={move} onPointerUp={() => up(true)} onPointerCancel={() => up(false)}>
                <span className={`chl-name ${fits?.small ? 'small' : ''}`}>{fits ? <Sym symbol={fits.text} /> : '·'}</span>
                {w > 44 && <span className="chl-roman">{chordNumeral(c, home.tonic, home.mode)}</span>}
                {c.locked && <IconLock size={11} />}
                <i className="chl-edge" data-edge aria-hidden />
              </button>
            );
          })}
          {marker !== null && <i className="chl-marker" style={{ left: marker }} />}
        </div>
      </div>
      {g?.kind === 'size' && g.live && <p className="sr-only" role="status">{beatsLabel(g.beats, ts)}</p>}
    </div>
  );
}
