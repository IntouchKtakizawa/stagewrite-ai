import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { setUi, useStudio } from '../../app/studio';
import { loadAsset } from '../../audio/clips/buffers';
import { curveOf } from '../../audio/clips/tuneRun';
import { engine } from '../../audio/engine';
import type { PitchCurve } from '../../audio/fx/kernels/pitch';
import type { ParamDef } from '../../audio/fx/types';
import { NumberField } from '../../components/NumberField';
import { tempoOf } from '../../music/tempo';
import { fileTime, heardTime } from '../../state/clipTiming';
import { LIMITS } from '../../state/schema';
import { isNeutral, TUNE_RANGE, type AudioClip, type TuneNote } from '../../state/daw';
import { centres, foundNotes, joinNotes, moveNotes, nearestInScale, nextInScale, patchNotes, resetNotes, setTune, snapNotes, splitNote, untouched, type Notes } from '../../state/tune';
import { IconZoomIn, IconZoomOut } from '../pianoroll/icons';
import { pitchName } from '../pianoroll/names';
import { Dial } from '../sampler/Dial';
import { playBuffer, stopPreview, usePreview } from '../sampler/preview';
import { GRIDS } from './grids';
import { addHarmony, HARMONIES, keyAt, levelsOf, melodyOf, writeMelody } from './melody';

type Found = { state: 'working'; share: number } | { state: 'ready'; curve: PitchCurve; notes: TuneNote[] } | { state: 'failed' };
interface Drag { x: number; y: number; id: string; ids: ReadonlySet<string>; by: number; moved: boolean; only: boolean }
interface Box { x: number; y: number; x2: number; y2: number; keep: ReadonlySet<string> }

const ROW = 14, MARGIN = 6, LEAST_ROWS = 18, KEYS = 40, CLOSEST = 1200;
const share = (id: string, name: string): ParamDef => ({ id, name, min: 0, max: 100, def: 100, unit: '%', step: 1 });
const DRIFT = share('drift', 'Drift'), VIBRATO = share('vibrato', 'Vibrato');
const NONE: ReadonlySet<string> = new Set();
const semitones = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)} st`;

/** The pitch of a file and the notes in it, found beside the page. */
function useFound(asset: string, again: number): Found {
  const [got, setGot] = useState<{ asset: string; again: number; found: Found }>({ asset: '', again: 0, found: { state: 'working', share: 0 } });
  useEffect(() => {
    const stop = new AbortController(), set = (found: Found) => { if (!stop.signal.aborted) setGot({ asset, again, found }); };
    (async () => {
      const b = await loadAsset(asset, engine.ensure().sampleRate);
      if (!b) throw new Error('missing');
      if (stop.signal.aborted) return;
      const curve = await curveOf(asset, b, stop.signal, (x) => set({ state: 'working', share: x }));
      set({ state: 'ready', curve, notes: foundNotes(curve) });
    })().catch(() => set({ state: 'failed' }));
    return () => stop.abort();
  }, [asset, again]);
  return got.asset === asset && got.again === again ? got.found : { state: 'working', share: 0 };
}

interface Props { clip: AudioClip; /** Length of the file. */ seconds: number; /** The clip as it sounds now, or null while it is being made. */ sound: AudioBuffer | null }

/** The notes that were sung, as bars that can be moved. The recording itself is never changed. */
export function NotesView(props: Props) {
  const [again, setAgain] = useState(0), found = useFound(props.clip.asset, again);
  if (found.state === 'working') return (
    <div className="pn-state" role="status">
      <p>Finding the notes… {Math.round(found.share * 100)}%</p>
      <progress max={1} value={found.share} aria-label="Finding the notes" />
    </div>
  );
  if (found.state === 'failed') return <div className="pn-state" role="alert"><p>The notes of this recording could not be found.</p><button type="button" className="btn" onClick={() => setAgain(again + 1)}>Try again</button></div>;
  if (!found.notes.length && !props.clip.tune.length) return <div className="pn-state"><h3>No clear pitch found</h3><p>This works on one voice or instrument that plays one note at a time, without a backing track.</p></div>;
  return <Editor {...props} curve={found.curve} found={found.notes} />;
}

function Editor({ clip: c, seconds, sound, curve, found }: Props & { curve: PitchCurve; found: TuneNote[] }) {
  const { api, project: p, flats, toast } = useStudio(), preview = usePreview(), key = keyAt(p, c.start);
  const notes: Notes = c.tune.length ? c.tune : found;
  const own = useMemo(() => centres(curve, notes), [curve, notes]);
  const [chosen, setChosen] = useState(NONE), [focus, setFocus] = useState<string | null>(null), [strength, setStrength] = useState(100), [timing, setTiming] = useState(0), [steps, setSteps] = useState<number>(2);
  const [drag, setDrag] = useState<Drag | null>(null), [box, setBox] = useState<Box | null>(null);
  const live = useRef<Drag | null>(null), scroll = useRef<HTMLDivElement>(null), grid = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0), [view, setView] = useState({ left: 0, width: 800 });

  // ---------- where things are ----------
  const flip = (t: number) => (c.reverse ? seconds - t : t), long = c.loopLength || c.length;
  const used = [flip(fileTime(seconds, c, c.offset)), flip(fileTime(seconds, c, c.offset + long))].sort((a, b) => a - b);
  const heardAt = (n: TuneNote) => { const at = [heardTime(seconds, c, flip(n.start)), heardTime(seconds, c, flip(n.end))].sort((a, b) => a - b); return at; };
  const pitchOf = (n: TuneNote) => (own.get(n.id) ?? 60) + n.shift + c.pitch;
  const heights = notes.map(pitchOf), mid = heights.length ? (Math.min(...heights) + Math.max(...heights)) / 2 : 60;
  const low = Math.min(Math.floor(Math.min(...heights, mid)) - MARGIN, Math.round(mid - LEAST_ROWS / 2)), high = Math.max(Math.ceil(Math.max(...heights, mid)) + MARGIN, Math.round(mid + LEAST_ROWS / 2));
  const rows = high - low + 1, y = (pitch: number) => (high - pitch + 0.5) * ROW;
  const fit = Math.max(10, (view.width - KEYS - 16) / Math.max(0.5, used[1] - used[0])), scale = Math.min(CLOSEST, fit * 2 ** zoom), width = Math.max(view.width - KEYS, seconds * scale);
  const chosenNow = notes.filter((n) => chosen.has(n.id)), ids = new Set(chosenNow.map((n) => n.id)), target = ids.size ? ids : new Set(notes.map((n) => n.id));
  const first = chosenNow[0], stop = focus && notes.some((n) => n.id === focus) ? focus : notes[0]?.id;

  useLayoutEffect(() => {
    const el = scroll.current!, read = () => setView((v) => (v.left === el.scrollLeft && v.width === el.clientWidth ? v : { left: el.scrollLeft, width: el.clientWidth }));
    const watch = new ResizeObserver(read);
    watch.observe(el); el.addEventListener('scroll', read, { passive: true });
    return () => { watch.disconnect(); el.removeEventListener('scroll', read); };
  }, []);
  // The view opens at the part of the file that this clip plays, and around its notes.
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (placed.current || view.width === 800) return;
    placed.current = true;
    const el = scroll.current!;
    el.scrollLeft = used[0] * scale; el.scrollTop = Math.max(0, y(mid) - el.clientHeight / 2);
  });
  const zoomBy = (by: number) => {
    const el = scroll.current!, at = (el.scrollLeft + (view.width - KEYS) / 2) / scale, next = Math.max(-3, Math.min(Math.log2(CLOSEST / fit), zoom + by));
    setZoom(next);
    requestAnimationFrame(() => { el.scrollLeft = at * Math.min(CLOSEST, fit * 2 ** next) - (view.width - KEYS) / 2; });
  };

  // ---------- changing them ----------
  const commit = (next: Notes, gesture?: string) => {
    if (next.length === notes.length && next.every((n, i) => { const o = notes[i]; return n === o || (n.start === o.start && n.end === o.end && n.shift === o.shift && n.drift === o.drift && n.vibrato === o.vibrato); })) return;
    const same = next.length === found.length && untouched(next) && next.every((n, i) => n.start === found[i].start && n.end === found[i].end);
    api.update((now) => setTune(now, c.id, same ? [] : next), gesture ? { key: `${c.id}-${gesture}` } : undefined);
  };
  const choose = (id: string, more: boolean) => {
    const next = new Set(more ? ids : NONE);
    if (more && next.has(id)) next.delete(id); else next.add(id);
    setChosen(next); setFocus(id);
  };
  const show = (d: Drag | null) => { live.current = d; setDrag(d); };
  const down = (n: TuneNote) => (e: PointerEvent<HTMLDivElement>) => {
    if (e.button) return;
    e.stopPropagation();
    if (e.shiftKey || e.metaKey || e.ctrlKey) { choose(n.id, true); return; }
    e.currentTarget.setPointerCapture(e.pointerId);
    const mine = ids.has(n.id) ? ids : new Set([n.id]);
    setChosen(mine); setFocus(n.id);
    show({ x: e.clientX, y: e.clientY, id: n.id, ids: mine, by: 0, moved: false, only: mine.size > 1 });
  };
  const move = (e: PointerEvent) => {
    const d = live.current, lead = d && notes.find((n) => n.id === d.id);
    if (!d || !lead || (!d.moved && Math.abs(e.clientY - d.y) < 3)) return;
    const was = pitchOf(lead), to = was + (d.y - e.clientY) / ROW;
    show({ ...d, moved: true, by: (e.metaKey || e.ctrlKey ? Math.round(to * 100) / 100 : nearestInScale(to, key)) - was });
  };
  const up = () => {
    const d = live.current;
    show(null);
    if (d?.moved) commit(moveNotes(notes, d.ids, d.by)); else if (d?.only) setChosen(new Set([d.id]));
  };
  const split = (id: string, at?: number) => {
    const n = notes.find((x) => x.id === id);
    if (!n) return;
    const s = tempoOf(p).between(c.start, engine.tick), here = s >= 0 && s < c.length ? flip(fileTime(seconds, c, c.offset + (c.loopLength ? s % long : s))) : -1;
    const next = splitNote(notes, id, at ?? (here > n.start && here < n.end ? here : (n.start + n.end) / 2));
    if (next.length === notes.length) { toast('This note is too short to split there.'); return; }
    commit(next);
  };
  const join = () => { const r = joinNotes(notes, ids); commit(r.notes); if (r.id) { setChosen(new Set([r.id])); setFocus(r.id); } };
  const go = (id: string) => { setFocus(id); grid.current?.querySelector<HTMLElement>(`[data-note="${CSS.escape(id)}"]`)?.focus(); };
  const waiting = useRef<string | null>(null);
  // A note far away is only drawn once the view is there.
  useEffect(() => { if (waiting.current) { const id = waiting.current; waiting.current = null; go(id); } });

  const press = (e: KeyboardEvent, n: TuneNote) => {
    const more = e.metaKey || e.ctrlKey, i = notes.indexOf(n);
    if (more && e.key.toLowerCase() === 'a') { e.preventDefault(); e.stopPropagation(); setChosen(new Set(notes.map((x) => x.id))); return; }
    if (more || e.altKey) return;
    const to = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: notes.length - 1 }[e.key];
    if (to !== undefined) {
      e.preventDefault(); e.stopPropagation();
      const next = notes[Math.max(0, Math.min(notes.length - 1, to))];
      setChosen(new Set(e.shiftKey ? [...ids, next.id] : [next.id])); setFocus(next.id);
      const el = scroll.current!, x = next.start * scale;
      if (x < el.scrollLeft || next.end * scale > el.scrollLeft + view.width - KEYS) el.scrollLeft = x - 60;
      waiting.current = next.id;
      return;
    }
    const mine = ids.has(n.id) ? ids : new Set([n.id]);
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const rise = e.key === 'ArrowUp', was = pitchOf(n);
      commit(moveNotes(notes, mine, e.shiftKey ? (rise ? 0.1 : -0.1) : nextInScale(was, rise, key) - was), 'note-keys');
    } else if (e.key === ' ' || e.key === 'Enter') choose(n.id, e.shiftKey || (ids.has(n.id) && ids.size > 1));
    else if (e.key === 'Delete' || e.key === 'Backspace') commit(resetNotes(notes, mine));
    else return;
    e.preventDefault(); e.stopPropagation();
  };

  // ---------- choosing with a rectangle ----------
  const place = (e: { clientX: number; clientY: number }) => { const r = grid.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const start = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button || e.pointerType === 'touch') return;
    const at = place(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    setBox({ x: at.x, y: at.y, x2: at.x, y2: at.y, keep: e.shiftKey || e.metaKey || e.ctrlKey ? ids : NONE });
  };
  const stretch = (e: PointerEvent) => {
    if (!box) return;
    const at = place(e), next = { ...box, x2: at.x, y2: at.y }, [l, r] = [Math.min(next.x, at.x), Math.max(next.x, at.x)], [t, b] = [Math.min(next.y, at.y), Math.max(next.y, at.y)];
    setBox(next);
    setChosen(new Set([...box.keep, ...notes.filter((n) => n.end * scale > l && n.start * scale < r && Math.abs(y(pitchOf(n)) - (t + b) / 2) < (b - t + ROW) / 2).map((n) => n.id)]));
  };

  // ---------- drawing ----------
  const from = view.left / scale - 1, to = (view.left + view.width) / scale + 1;
  const by = (n: TuneNote) => (drag?.moved && drag.ids.has(n.id) ? drag.by : 0);
  const seen = notes.filter((n) => (n.end > from && n.start < to) || n.id === stop);
  const path = useMemo(() => {
    let d = '', last = -1, k = 0;
    const step = Math.max(1, Math.floor(1 / (scale * (curve.hop / curve.sampleRate))));
    for (let i = 0; i < curve.points.length; i += step) {
      const q = curve.points[i];
      if (q.time < from || q.time > to || !q.voiced) { last = -1; continue; }
      while (k < notes.length && notes[k].end <= q.time) k++;
      const n = notes[k], shift = (n && n.start <= q.time ? n.shift + (drag?.moved && drag.ids.has(n.id) ? drag.by : 0) : 0) + c.pitch;
      d += `${last === k ? 'L' : 'M'}${(q.time * scale).toFixed(1)} ${((high - q.midi - shift + 0.5) * ROW).toFixed(1)}`;
      last = k;
    }
    return d;
  }, [curve, notes, from, to, scale, high, drag, c.pitch]);
  const lanes = Array.from({ length: rows }, (_, i) => high - i);
  const name = (n: TuneNote) => {
    const h = pitchOf(n), near = Math.round(h), off = Math.round((h - near) * 100);
    return `${pitchName(near, flats)}${off ? `, ${Math.abs(off)} cents ${off > 0 ? 'sharp' : 'flat'}` : ''}, ${n.start.toFixed(2)} to ${n.end.toFixed(2)} seconds${n.shift ? `, moved by ${semitones(n.shift)}` : ''}`;
  };

  // ---------- taking them further ----------
  const copy = async () => {
    const b = await loadAsset(c.asset, engine.ensure().sampleRate).catch(() => null), now = api.current(), those = notes.filter((n) => target.has(n.id));
    if (now !== p) { toast('The song changed in the meantime. Try again.'); return; }
    const w = writeMelody(now, c, melodyOf(now, c, seconds, those, own, b ? levelsOf(b, those) : undefined), timing || null);
    if (!w.count) { toast(w.outside ? 'These notes lie after the end of the song. Make a section longer first.' : now.tracks.length >= LIMITS.tracks ? 'This song has as many tracks as it can hold.' : 'There is no note here to write.'); return; }
    const done = api.update(() => w.project);
    setUi({ trackId: w.trackId });
    toast([`${w.count} ${w.count === 1 ? 'note' : 'notes'} written to a new track.`, w.repeats && 'A section repeats, so its notes play each time.', w.outside && `${w.outside} after the end of the song ${w.outside === 1 ? 'was' : 'were'} left out.`].filter(Boolean).join(' '), { label: 'Undo', run: () => { api.undoIfLatest(done); } });
  };
  const harmonise = () => {
    const name = HARMONIES.find(([, n]) => n === steps)![0], r = addHarmony(api.current(), c, seconds, notes, own, steps, name);
    if (!r.clipId) { toast('This song has as many tracks or recordings as it can hold.'); return; }
    const done = api.update(() => r.project);
    toast(`${name} added on a track of its own.`, { label: 'Undo', run: () => { api.undoIfLatest(done); } });
  };

  // ---------- listening ----------
  const mine = `notes:${c.id}`, playing = preview.id === mine;
  const listen = () => {
    if (playing) { stopPreview(); return; }
    if (!sound) return;
    const parts = chosenNow.map(heardAt), a = parts.length ? Math.min(...parts.map((x) => x[0])) : c.offset, b = parts.length ? Math.max(...parts.map((x) => x[1])) : c.offset + long;
    playBuffer(mine, sound, Math.max(0, a - (parts.length ? 0.05 : 0)), b - a + (parts.length ? 0.1 : 0));
  };
  useEffect(() => () => stopPreview(), []);

  return (<>
    <div className="pn-tools">
      <button type="button" className="btn" disabled={!sound && !playing} onClick={listen}>{playing ? 'Stop' : ids.size ? 'Listen to these' : 'Listen'}</button>
      <span className="pn-count" role="status">{ids.size ? `${ids.size} of ${notes.length} chosen` : `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}`}</span>
      <span className="sm-gap" />
      <button type="button" className="icon-btn" aria-label="Zoom out of the notes" title="Zoom out" onClick={() => zoomBy(-0.7)}><IconZoomOut /></button>
      <button type="button" className="icon-btn" aria-label="Zoom in on the notes" title="Zoom in" onClick={() => zoomBy(0.7)}><IconZoomIn /></button>
    </div>
    <div ref={scroll} className="pn-scroll">
      <div className="pn-sheet" style={{ width: width + KEYS, height: rows * ROW }}>
        <div className="pn-keys" aria-hidden>{lanes.map((m) => <span key={m} className={nearestInScale(m, key) === m ? '' : 'out'}>{pitchName(m, flats)}</span>)}</div>
        <svg className="pn-back" style={{ left: KEYS }} width={width} height={rows * ROW} aria-hidden>
          {lanes.map((m, i) => (nearestInScale(m, key) === m ? null : <rect key={m} className="out" x={0} y={i * ROW} width={width} height={ROW} />))}
          {lanes.map((m, i) => (((m % 12) + 12) % 12 === key.tonic ? <line key={m} className="tonic" x1={0} x2={width} y1={(i + 1) * ROW} y2={(i + 1) * ROW} /> : null))}
        </svg>
        <div ref={grid} className="pn-notes" style={{ left: KEYS, width }} role="listbox" aria-multiselectable aria-label={`Notes of ${c.name}. Up and down move a note through the scale, with Shift by 10 cents`}
          onPointerDown={start} onPointerMove={stretch} onPointerUp={() => { if (box && Math.hypot(box.x2 - box.x, box.y2 - box.y) < 3 && !box.keep.size) setChosen(NONE); setBox(null); }}
          onPointerCancel={() => { if (box) setChosen(box.keep); setBox(null); }} onClick={(e: MouseEvent) => { if (e.target === e.currentTarget && (e.nativeEvent as globalThis.PointerEvent).pointerType === 'touch') setChosen(NONE); }}>
          {seen.map((n) => (
            <div key={n.id} data-note={n.id} role="option" aria-selected={ids.has(n.id)} aria-label={name(n)} tabIndex={n.id === stop ? 0 : -1} title="Drag to move. Double-click to split"
              className={`pn-note ${isNeutral(n) ? '' : 'changed'} ${own.get(n.id) === null ? 'silent' : ''}`} style={{ left: n.start * scale, width: Math.max(4, (n.end - n.start) * scale - 1), top: y(pitchOf(n) + by(n)) - ROW / 2 }}
              onPointerDown={down(n)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => show(null)} onKeyDown={(e) => press(e, n)} onFocus={() => setFocus(n.id)}
              onDoubleClick={(e) => { e.stopPropagation(); split(n.id, place(e).x / scale); }}>
              {(n.end - n.start) * scale > 34 && <span>{pitchName(Math.round(pitchOf(n) + by(n)), flats)}</span>}
            </div>
          ))}
        </div>
        <svg className="pn-front" style={{ left: KEYS }} width={width} height={rows * ROW} aria-hidden>
          <path d={path} />
          {used[0] > 0.001 && <rect className="unused" x={0} y={0} width={used[0] * scale} height={rows * ROW} />}
          {used[1] < seconds - 0.001 && <rect className="unused" x={used[1] * scale} y={0} width={width - used[1] * scale} height={rows * ROW} />}
          {box && <rect className="box" x={Math.min(box.x, box.x2)} y={Math.min(box.y, box.y2)} width={Math.abs(box.x2 - box.x)} height={Math.abs(box.y2 - box.y)} />}
        </svg>
        <Now clip={c} at={(heard) => KEYS + flip(fileTime(seconds, c, heard)) * scale} long={long} />
        {drag?.moved && (() => { const n = notes.find((q) => q.id === drag.id); return n && <output className="pn-value" style={{ left: KEYS + n.start * scale, top: Math.max(0, y(pitchOf(n) + drag.by) - ROW * 2.2) }}>{semitones(n.shift + drag.by)}</output>; })()}
      </div>
    </div>
    <div className="sm-groups">
      <section className="sm-panel"><h3>Scale</h3><div className="sm-row">
        <label className="sm-field"><span>Strength</span><NumberField label="Strength of the scale" value={strength} min={5} max={100} coarse={5} onChange={setStrength} format={(v) => `${v}%`} /></label>
        <button type="button" className="btn" onClick={() => { const next = snapNotes(notes, target, pitchOf, key, strength / 100); if (next.every((n, i) => n.shift === notes[i].shift)) toast('These notes are in the scale already.'); else commit(next); }}>Snap to scale</button>
      </div></section>
      <section className="sm-panel"><h3>{ids.size === 1 ? 'Note' : ids.size ? 'Chosen notes' : 'All notes'}</h3>
        <div className="sm-row">
          <label className="sm-field"><span>Moved by</span><NumberField label="Moved by, in semitones" value={(first ?? notes[0])?.shift ?? 0} min={-TUNE_RANGE} max={TUNE_RANGE} step={0.01} coarse={0.1} onChange={(v, g) => commit(patchNotes(notes, target, { shift: v }), g)} format={semitones} /></label>
          <Dial def={DRIFT} value={((first ?? notes[0])?.drift ?? 1) * 100} onChange={(v, g) => commit(patchNotes(notes, target, { drift: v / 100 }), g ?? 'drift')} />
          <Dial def={VIBRATO} value={((first ?? notes[0])?.vibrato ?? 1) * 100} onChange={(v, g) => commit(patchNotes(notes, target, { vibrato: v / 100 }), g ?? 'vibrato')} />
        </div>
      </section>
      <section className="sm-panel"><h3>Edit</h3><div className="sm-row">
        <button type="button" className="btn" disabled={ids.size !== 1} title="At the playhead, or in the middle" onClick={() => split(first.id)}>Split</button>
        <button type="button" className="btn" disabled={ids.size < 2} onClick={join}>Join</button>
        <button type="button" className="btn ghost" disabled={!chosenNow.some((n) => !isNeutral(n))} onClick={() => commit(resetNotes(notes, ids))}>Reset chosen</button>
        <button type="button" className="btn ghost" disabled={!c.tune.length} onClick={() => { api.update((now) => setTune(now, c.id, [])); setChosen(NONE); }}>Reset all</button>
      </div></section>
      <section className="sm-panel"><h3>Copy to a track</h3><div className="sm-row">
        <label className="sm-field"><span>Timing</span><select className="select" aria-label="Timing of the copied notes" value={timing} onChange={(e) => setTiming(Number(e.target.value))}><option value={0}>As sung</option>{GRIDS.map(([n, v]) => <option key={v} value={v}>{n}</option>)}</select></label>
        <button type="button" className="btn" onClick={() => void copy()}>{ids.size ? 'Copy chosen as MIDI' : 'Copy as MIDI'}</button>
      </div><p className="ae-note">For one voice at a time, without chords. Slides become the nearest single notes.</p></section>
      <section className="sm-panel"><h3>Harmony</h3><div className="sm-row">
        <label className="sm-field"><span>In the key</span><select className="select" aria-label="Harmony" value={steps} onChange={(e) => setSteps(Number(e.target.value))}>{HARMONIES.map(([n, v]) => <option key={v} value={v}>{n}</option>)}</select></label>
        <button type="button" className="btn" onClick={harmonise}>Make harmony</button>
      </div><p className="ae-note">For one voice at a time. It follows the key, not the chords, so listen for notes that rub.</p></section>
    </div>
  </>);
}

/** Where the song is in this recording. Moved outside React, once per frame. */
function Now({ clip: c, at, long }: { clip: AudioClip; at: (heard: number) => number; long: number }) {
  const ref = useRef<HTMLElement>(null), { project: p } = useStudio();
  useEffect(() => {
    const tempo = tempoOf(p);
    let frame = 0;
    const draw = () => {
      const s = tempo.between(c.start, engine.tick), el = ref.current;
      if (el) { el.hidden = !(s >= 0 && s < c.length); el.style.transform = `translateX(${at(c.offset + (c.loopLength ? s % long : s))}px)`; }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  });
  return <i ref={ref} className="pn-now" aria-hidden />;
}
