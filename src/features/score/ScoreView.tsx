import { prefersCalm } from '../../app/motion';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { useCommands } from '../../app/commands';
import { setUi, useNoteTrack, useStudio, useUi } from '../../app/studio';
import { useTransport, usePlayhead } from '../../app/transport';
import { segmentAt, type Arrangement } from '../../audio/arrange';
import { engine } from '../../audio/engine';
import { soundOfTrack } from '../../audio/library/assign';
import { useMediaQuery } from '../../components/ui';
import { baseTicks, displayNotes, type DisplayNote, type NoteBase } from '../../music/measures';
import { LETTERS, pitchOf, spokenName, type Letter, type Spelled } from '../../music/spelling';
import { barTicks } from '../../music/timing';
import { addTrack, editPart, LIMITS, newTrack, partNotes, sectionSig, sectionTicks, type Track } from '../../state/project';
import { deleteNotes, type NoteEvent } from '../../music/notes';
import * as ops from './edits';
import { loadEngraver, stepAt, tickAt, xAt, yOfStep, type DrawnHead, type DrawnSystem } from './engrave';
import { layoutScore, topsOf, STAFF_H, STEP_H, topStep, type ScoreStaff, type SystemLayout } from './layout';
import { writtenOctave } from './model';
import { usePrefs } from './prefs';
import { PrintedScore } from './PrintedScore';
import { ScoreToolbar } from './ScoreToolbar';
import { SystemView } from './SystemView';
import { useScore } from './useScore';
import './score.css';

const SCALE = { small: 0.62, normal: 0.8, large: 1.05 };
const VALUE_NAMES: Record<NoteBase, string> = { 1: 'whole', 2: 'half', 4: 'quarter', 8: 'eighth', 16: 'sixteenth', 32: 'thirty-second' };
const NO_WRITTEN: DisplayNote[] = [];

/** A place on a staff, found from a point on the page. */
interface Place { system: SystemLayout; drawn: DrawnSystem; staff: ScoreStaff; staffIndex: number; bar: number; x: number; y: number }

const AROUND = 900;

export function ScoreView({ arrangement }: { arrangement: Arrangement }) {
  const { api, project: p, section, flats, spell, toast } = useStudio(), track = useNoteTrack();
  const prefs = usePrefs();
  const noteIds = useUi((s) => s.noteIds);
  const [ready, setReady] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    loadEngraver().then(() => { if (live) setReady('ready'); }, () => { if (live) setReady('failed'); });
    return () => { live = false; };
  }, [attempt]);

  const [input, setInput] = useState(false);
  const [value, setValue] = useState<ops.EntryValue>({ base: 4, dot: false, triplet: false });
  const [accidental, setAccidental] = useState<ops.Accidental | null>(null);
  const [caret, setCaret] = useState(0);
  const [printing, setPrinting] = useState(false);

  const { keys, bars, staves, chordStaff } = useScore(p, flats, !spell, { all: prefs.all, chords: prefs.chords, track });
  const ts = sectionSig(p, section);
  const sectionIndex = p.sections.indexOf(section), key = keys[sectionIndex];
  const length = sectionTicks(section, ts);
  const notes = partNotes(section, track?.id ?? null);
  const written = useMemo(() => (notes.length ? displayNotes(notes, length, ts) : NO_WRITTEN), [notes, length, ts]);
  const staff = staves.find((s) => s.id === track?.id);

  // ---- page: width, scroll window, layout ----
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ width: 0, top: 0, height: 800 });
  useLayoutEffect(() => {
    const el = scroller.current!;
    const measure = () => setView((v) => {
      // Rounded, so scrolling only renders when a new stretch of the page comes near.
      const next = { width: el.clientWidth, top: Math.floor(el.scrollTop / 200) * 200, height: Math.ceil(el.clientHeight / 200) * 200 };
      return v.width === next.width && v.top === next.top && v.height === next.height ? v : next;
    });
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    el.addEventListener('scroll', measure, { passive: true });
    return () => { seen.disconnect(); el.removeEventListener('scroll', measure); };
  }, []);
  const narrow = view.width < 600;
  const scale = SCALE[prefs.size] * (narrow ? 0.94 : 1);
  const margin = narrow ? 10 : 28;
  const width = Math.max(240, (view.width - margin * 2) / scale);
  const { tempo } = prefs;
  const systems = useMemo(() => layoutScore(bars, staves, { width, narrow, tempo }), [bars, staves, width, narrow, tempo]);
  const tops = useMemo(() => topsOf(systems), [systems]);
  const total = systems.length ? tops.at(-1)! + systems.at(-1)!.height : 0;
  const drawnRef = useRef(new Map<number, DrawnSystem>());
  const register = useCallback((i: number, d: DrawnSystem | null) => { if (d) drawnRef.current.set(i, d); else drawnRef.current.delete(i); }, []);
  /** Pixels past the view that are drawn too. What can be seen comes first and the rest in steps, so that opening a long score does not hold up the page. */
  const [around, setAround] = useState(0);
  useEffect(() => { if (ready !== 'ready' || around >= AROUND) return; const t = setTimeout(() => setAround(around + AROUND / 3), 30); return () => clearTimeout(t); }, [ready, around]);
  const near = systems.filter((s, i) => tops[i] * scale < view.top + view.height + around && (tops[i] + s.height) * scale > view.top - around * 0.8);

  // ---- marks laid over the engraving: selection, caret, playhead. Written straight to the page. ----
  const caretEl = useRef<HTMLDivElement>(null);
  const headEl = useRef<HTMLDivElement>(null);
  const ghostEl = useRef<SVGSVGElement>(null);
  const marqueeEl = useRef<HTMLDivElement>(null);
  const sounding = useRef(new Set<SVGElement>());

  const barAt = (section: number, tick: number) => {
    let hit = -1;
    for (let i = 0; i < bars.length; i++) if (bars[i].sectionIndex === section && bars[i].start <= tick) hit = i;
    return hit;
  };
  const systemOf = (bar: number) => systems.findIndex((s) => bar >= s.from && bar < s.to);

  useLayoutEffect(() => {
    for (const d of drawnRef.current.values()) for (const h of d.heads) h.el.classList.toggle('is-selected', h.staff === track?.id && h.ids.some((id) => noteIds.has(id)));
    const el = caretEl.current!;
    const b = input && staff ? barAt(sectionIndex, caret) : -1;
    const si = b < 0 ? -1 : systemOf(b);
    const d = drawnRef.current.get(si);
    if (!d || !staff) { el.hidden = true; return; }
    const s = systems[si];
    const x = xAt(d.points[b - s.from], caret - bars[b].start);
    el.hidden = false;
    el.style.transform = `translate(${(x - 3) * scale}px, ${(tops[si] + s.tops[staves.indexOf(staff)] - 10) * scale}px)`;
    el.style.width = `${16 * scale}px`;
    el.style.height = `${(STAFF_H + 20) * scale}px`;
  });

  /** Scroll only when the line is not already fully in view. */
  const followTo = (si: number) => {
    const el = scroller.current, s = systems[si];
    if (!el || !s) return;
    const top = tops[si] * scale, bottom = top + s.height * scale;
    if (top >= el.scrollTop && bottom <= el.scrollTop + el.clientHeight) return;
    const calm = prefersCalm();
    el.scrollTo({ top: Math.max(0, top - 8), behavior: calm ? 'auto' : 'smooth' });
  };

  const playing = useTransport((t) => t.status === 'playing');
  const followed = useRef(-1);
  usePlayhead((tick) => {
    const line = headEl.current;
    if (!line) return;
    const seg = segmentAt(arrangement, tick);
    const local = seg ? tick - seg.start : 0;
    const b = seg && local < seg.length ? barAt(seg.sectionIndex, local) : -1;
    const si = b < 0 ? -1 : systemOf(b);
    const s = systems[si];
    if (s && playing && followed.current !== si) followTo(si);
    if (s) followed.current = si;
    const d = drawnRef.current.get(si);
    const live = new Set<SVGElement>();
    if (!s || !d) line.hidden = true;
    else {
      const at = local - bars[b].start;
      line.hidden = false;
      line.style.transform = `translate(${(xAt(d.points[b - s.from], at) - 4) * scale}px, ${(tops[si] + s.tops[0] - 12) * scale}px)`;
      line.style.height = `${(s.tops.at(-1)! - s.tops[0] + STAFF_H + 24) * scale}px`;
      if (playing) for (const h of d.heads) if (h.bar === b && h.tick <= at && h.tick + h.ticks > at) live.add(h.el);
    }
    for (const el of sounding.current) if (!live.has(el)) el.classList.remove('is-sounding');
    for (const el of live) if (!sounding.current.has(el)) el.classList.add('is-sounding');
    sounding.current = live;
  });

  const reveal = (section: number, tick: number) => { const b = barAt(section, tick); if (b >= 0) followTo(systemOf(b)); };

  // ---- finding things ----
  const placeAt = (clientX: number, clientY: number): Place | null => {
    const r = sheet.current!.getBoundingClientRect();
    const x = (clientX - r.left) / scale, pageY = (clientY - r.top) / scale;
    const si = systems.findIndex((s, i) => pageY >= tops[i] && pageY < tops[i] + s.height);
    const drawn = drawnRef.current.get(si);
    if (si < 0 || !drawn) return null;
    const system = systems[si], y = pageY - tops[si];
    let staffIndex = 0;
    system.tops.forEach((t, i) => { if (Math.abs(y - t - 20) < Math.abs(y - system.tops[staffIndex] - 20)) staffIndex = i; });
    let bar = system.to - 1;
    for (let i = system.from; i < system.to; i++) if (x < drawn.points[i - system.from].at(-1)!.x) { bar = i; break; }
    return { system, drawn, staff: staves[staffIndex], staffIndex, bar, x, y };
  };
  const headAt = (at: Place, reach: number): DrawnHead | null => {
    let best: DrawnHead | null = null, distance = reach;
    for (const h of at.drawn.heads) {
      const d = Math.hypot(Math.max(0, h.x - at.x, at.x - h.x - h.w), (at.y - h.y) * 1.15);
      if (d <= distance) { best = h; distance = d; }
    }
    return best;
  };
  const sheet = useRef<HTMLDivElement>(null);

  // ---- selection ----
  /** Select notes, opening their section and track first when they are elsewhere. */
  const select = (section: number, trackId: string, ids: Iterable<string>) => {
    // The app clears the selection when the section changes, so that has to have happened before notes are chosen.
    if (api.current().activeSection !== section) flushSync(() => { api.update((prev) => ({ ...prev, activeSection: section }), { record: false }); });
    setUi({ trackId, noteIds: new Set(ids) });
  };
  const anchor = useRef<string | null>(null);
  const range = (from: string, to: string) => {
    const a = written.find((w) => w.id === from), b = written.find((w) => w.id === to);
    if (!a || !b) return [to];
    const lo = Math.min(a.start, b.start), hi = Math.max(a.start, b.start);
    return written.filter((w) => w.start >= lo && w.start <= hi).map((w) => w.id);
  };
  const chosen = useMemo(() => written.filter((w) => noteIds.has(w.id)).sort((a, b) => a.start - b.start || b.pitch - a.pitch), [written, noteIds]);
  const audition = (t: Track | null, pitches: number[]) => { if (t && !engine.playing) for (const pitch of pitches.slice(0, 6)) void engine.preview(t.instrument, pitch, 0.7, undefined, undefined, soundOfTrack(api.current(), t)); };

  // ---- editing ----
  const burst = useRef(0);
  useEffect(() => {
    // Every new press starts its own undo step; only the repeats of a held key belong together.
    const fresh = (e: Event) => { if (!(e instanceof KeyboardEvent && e.repeat)) burst.current++; };
    window.addEventListener('keydown', fresh, true);
    window.addEventListener('pointerdown', fresh, true);
    return () => { window.removeEventListener('keydown', fresh, true); window.removeEventListener('pointerdown', fresh, true); };
  }, []);
  /** One undo step on the selected part. `held` joins the repeats of a held key. */
  const edit = (fn: (n: NoteEvent[]) => NoteEvent[], held = false) => {
    if (!track) return;
    api.update((prev) => editPart(prev, sectionIndex, track.id, (n) => { const next = fn(n); return same(n, next) ? n : next; }), held ? { key: `score-hold-${burst.current}` } : {});
  };
  const pitchesOf = (list: NoteEvent[]) => list.filter((n) => noteIds.has(n.id)).map((n) => n.pitch);
  const move = (fn: (n: NoteEvent[]) => NoteEvent[]) => {
    const next = fn(notes);
    if (same(notes, next)) return;
    edit(() => next, true);
    audition(track, pitchesOf(next));
  };

  const goCaret = (tick: number) => {
    const next = p.sections[sectionIndex + 1];
    // Writing runs on into the next section, as it would on paper. After the last one it adds bars.
    if (tick >= length && next && track) { select(sectionIndex + 1, track.id, []); setCaret(0); reveal(sectionIndex + 1, 0); }
    else { setCaret(Math.max(0, tick)); reveal(sectionIndex, tick); }
  };

  /** Take the keyboard without a focus ring, which is only for reaching the score with Tab. */
  const focusScore = () => {
    const el = scroller.current;
    if (!el || el === document.activeElement) return;
    el.dataset.clicked = '';
    el.focus({ preventScroll: true });
  };
  const startInput = () => {
    if (!track) {
      const t = newTrack('piano', 'Melody');
      api.update((prev) => addTrack(prev, t));
      setUi({ trackId: t.id });
      toast('Added a piano track to write on.');
    }
    const first = chosen[0]?.start;
    const seg = segmentAt(arrangement, engine.tick);
    const local = seg && seg.sectionIndex === sectionIndex ? Math.floor((engine.tick - seg.start) / barTicks(ts)) * barTicks(ts) : 0;
    setCaret(first ?? Math.min(local, Math.max(0, length - 1)));
    setInput(true);
    focusScore();
  };
  const toggleInput = () => { if (input) { setInput(false); setAccidental(null); } else startInput(); };

  /** Write at a tick of the open section, then move the caret past it. */
  const enter = (tick: number, pitch: number, chord: boolean) => {
    if (!track) return;
    if (notes.length >= LIMITS.notesPerPart) { toast('This part is full, so no more notes can be added.'); return; }
    if (tick >= LIMITS.bars * barTicks(ts)) { toast(`A section can have at most ${LIMITS.bars} bars.`); return; }
    const end = tick < length ? length : (Math.floor(tick / barTicks(ts)) + 1) * barTicks(ts);
    const dur = Math.min(ops.entryTicks(value), end - tick);
    const r = ops.enterNote(notes, written, { tick, dur, pitch, vel: 96, chord });
    edit(() => r.notes);
    setUi({ noteIds: new Set([r.id]) });
    anchor.current = r.id;
    audition(track, [pitch]);
    setAccidental(null);
    goCaretAfter(tick + dur, end);
  };
  const goCaretAfter = (tick: number, end: number) => {
    if (tick >= end && p.sections[sectionIndex + 1]) goCaret(tick);
    else { setCaret(tick); reveal(sectionIndex, Math.min(tick, end - 1)); }
  };
  const octaveOf = track ? writtenOctave(track) : 0;
  const stepOfPitch = (id: string | undefined): number => {
    const h = id ? spelledOf(id) : null;
    // With nothing before it, a letter lands in the middle of the staff.
    return h ? h.octave * 7 + LETTERS.indexOf(h.letter) : topStep(track?.clef ?? 'treble') - 4 - octaveOf * 7;
  };
  const spelledOf = (id: string): Spelled | null => {
    for (const s of staves) if (s.id === track?.id) for (const b of s.bars) for (const v of b.voices) for (const it of v.items) for (const h of it.heads) if (h.ids.includes(id)) return h.spelled;
    return null;
  };
  const typeLetter = (letter: Letter, chord: boolean) => {
    const last = chosen.at(-1) ?? written.filter((w) => w.voice === 0 && w.start < caret).at(-1);
    if (chord && chosen[0]) {
      const top = chosen[0];
      let step = ops.nearestStep(letter, stepOfPitch(top.id) + 3);
      while (step <= stepOfPitch(top.id)) step += 7;
      const pitch = ops.pitchAtStep(step, key.fifths, accidental);
      if (pitch > 127) return;
      const r = ops.enterNote(notes, written, { tick: top.start, dur: top.end - top.start, pitch, vel: 96, chord: true });
      edit(() => r.notes);
      setUi({ noteIds: new Set([...noteIds, r.id]) });
      audition(track, [...chosen.map((c) => c.pitch), pitch]);
      setAccidental(null);
      return;
    }
    const pitch = ops.pitchAtStep(ops.nearestStep(letter, stepOfPitch(last?.id)), key.fifths, accidental);
    if (pitch >= 0 && pitch <= 127) enter(caret, pitch, false);
  };
  const writeRest = () => {
    if (!input) { remove(); return; }
    const dur = ops.entryTicks(value);
    edit((n) => ops.enterRest(n, written, caret, dur));
    setUi({ noteIds: new Set() });
    goCaret(Math.min(caret + dur, Math.max(length, caret)));
  };
  const remove = () => {
    if (chosen.length) {
      const at = chosen[0].start;
      edit((n) => deleteNotes(n, noteIds));
      setUi({ noteIds: new Set() });
      setCaret(at);
    } else if (input && caret > 0) {
      const back = previousStop(caret);
      edit((n) => ops.enterRest(n, written, back, caret - back));
      setCaret(back);
    }
  };
  const setLength = (next: ops.EntryValue) => {
    setValue(next);
    if (!input && chosen.length) edit((n) => ops.setDuration(n, written, noteIds, ops.entryTicks(next)));
  };
  // Selected notes all of one length show it in the toolbar; while writing, it is the length of the next note.
  const lengths = new Set(chosen.map((c) => c.end - c.start));
  const shown = !input && chosen.length ? (lengths.size === 1 ? ops.valueOf([...lengths][0]) : null) : value;
  const triplet = () => setLength({ ...(shown ?? value), dot: false, triplet: !shown?.triplet });
  const dot = () => {
    if (!input && chosen.length) edit((n) => ops.setDuration(n, written, noteIds, ops.toggleDot));
    else setValue({ ...value, dot: !value.dot, triplet: false });
  };
  const alter = (acc: ops.Accidental) => {
    if (chosen.length && !input) {
      const to = new Map<string, number>();
      for (const c of chosen) { const s = spelledOf(c.id); if (s) to.set(c.id, pitchOf({ ...s, acc })); }
      move((n) => ops.setPitches(n, to));
    } else setAccidental(accidental === acc ? null : acc);
  };
  const tie = () => {
    edit((n) => ops.tieNotes(n, written, noteIds, ops.entryTicks(value), length));
    if (input) goCaretAfter(Math.min(length, Math.max(...chosen.map((c) => c.end)) + ops.entryTicks(value)), length);
  };

  // ---- moving about ----
  const stops = () => {
    const out = new Set<number>();
    bars.forEach((b, i) => {
      if (b.sectionIndex !== sectionIndex) return;
      out.add(b.start);
      if (staff) for (const it of staff.bars[i].voices[0].items) if (!it.full) out.add(b.start + it.start);
    });
    out.add(length);
    return [...out].sort((a, b) => a - b);
  };
  const previousStop = (t: number) => Math.max(stops().filter((s) => s < t).at(-1) ?? 0, t - ops.entryTicks(value));
  const sideways = (dir: 1 | -1, extend: boolean) => {
    if (input && !extend) {
      setUi({ noteIds: new Set() });
      if (dir < 0) goCaret(previousStop(caret));
      else goCaret(Math.min(stops().find((s) => s > caret) ?? Infinity, caret + ops.entryTicks(value)));
      return;
    }
    if (!track) return;
    const edge = dir > 0 ? chosen.at(-1) : chosen[0];
    const others = edge ? written.filter((w) => (dir > 0 ? w.start > edge.start : w.start < edge.start)) : written;
    const start = others.length ? (dir > 0 ? Math.min(...others.map((w) => w.start)) : Math.max(...others.map((w) => w.start))) : null;
    const next = start === null ? null : others.filter((w) => w.start === start).reduce((a, b) => (b.pitch > a.pitch ? b : a));
    if (next) {
      if (extend && edge) setUi({ noteIds: new Set([...noteIds, ...others.filter((w) => w.start === start).map((w) => w.id)]) });
      else { setUi({ noteIds: new Set([next.id]) }); anchor.current = next.id; audition(track, [next.pitch]); }
      reveal(sectionIndex, next.start);
      return;
    }
    if (extend) return;
    for (let i = sectionIndex + dir; i >= 0 && i < p.sections.length; i += dir) {
      const list = displayNotes(partNotes(p.sections[i], track.id), sectionTicks(p.sections[i], p.timeSig), sectionSig(p, p.sections[i]));
      if (!list.length) continue;
      const to = list.reduce((a, b) => ((dir > 0 ? b.start < a.start : b.start > a.start) ? b : a));
      select(i, track.id, [to.id]);
      anchor.current = to.id;
      audition(track, [to.pitch]);
      reveal(i, to.start);
      return;
    }
  };

  // ---- pointer ----
  const drag = useRef<{ x: number; y: number; on: boolean; at: Place } | null>(null);
  const reach = useMediaQuery('(pointer: coarse)') ? 20 : 9;
  /** Where a click in input mode would write: the nearest note or beat, and the staff line under the pointer. */
  const target = (at: Place) => {
    const line = at.drawn.points[at.bar - at.system.from], bar = bars[at.bar];
    const grid = Math.max(60, value.triplet ? ops.entryTicks(value) : baseTicks(value.base, 0));
    const ticks = new Set<number>([0]);
    for (let t = grid; t < bar.ticks; t += grid) ticks.add(t);
    for (const h of at.drawn.heads) if (h.bar === at.bar && h.staff === at.staff.id) ticks.add(h.tick);
    let tick = 0, distance = Infinity;
    for (const t of ticks) { const d = Math.abs(xAt(line, t) + 6 - at.x); if (d < distance) { distance = d; tick = t; } }
    const step = Math.max(topStep(at.staff.clef) - 22, Math.min(topStep(at.staff.clef) + 14, stepAt(at.staff, at.system.tops[at.staffIndex], at.y)));
    return { tick, step, x: xAt(line, tick) };
  };
  const seek = (at: Place) => {
    const bar = bars[at.bar];
    const seg = arrangement.segments.find((s) => s.sectionIndex === bar.sectionIndex);
    if (!seg) return;
    const beat = ts.den >= 8 ? 240 : 480;
    engine.seek(seg.start + bar.start + Math.floor(tickAt(at.drawn.points[at.bar - at.system.from], at.x) / beat) * beat);
  };
  const dragged = useRef(false);
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    focusScore();
    dragged.current = false;
    if (e.pointerType !== 'mouse' || e.button !== 0 || input) return;
    const at = placeAt(e.clientX, e.clientY);
    if (at) drag.current = { x: e.clientX, y: e.clientY, on: false, at };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = ghostEl.current!;
    if (input && e.pointerType === 'mouse') {
      const at = placeAt(e.clientX, e.clientY);
      const t = at && at.staff.kind === 'notes' ? target(at) : null;
      g.style.display = t ? 'block' : 'none';
      if (t && at) {
        const top = at.system.tops[at.staffIndex], si = at.system.index;
        g.style.transform = `translate(${t.x * scale}px, ${(tops[si] + yOfStep(at.staff, top, t.step)) * scale}px)`;
        const above = t.step - topStep(at.staff.clef), below = topStep(at.staff.clef) - 8 - t.step;
        // Ledger lines, for a note above or below the staff.
        const lines: string[] = [];
        for (let k = above; k >= 2; k--) if (k % 2 === 0) lines.push(`M-4 ${(above - k) * STEP_H}h20`);
        for (let k = below; k >= 2; k--) if (k % 2 === 0) lines.push(`M-4 ${-(below - k) * STEP_H}h20`);
        g.querySelector('path')!.setAttribute('d', lines.join(''));
      }
      return;
    }
    const d = drag.current;
    if (!d) return;
    if (!d.on && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    if (!d.on) { d.on = true; e.currentTarget.setPointerCapture(e.pointerId); }
    dragged.current = true;
    const r = sheet.current!.getBoundingClientRect(), m = marqueeEl.current!;
    const x0 = Math.min(d.x, e.clientX) - r.left, y0 = Math.min(d.y, e.clientY) - r.top;
    m.hidden = false;
    m.style.transform = `translate(${x0}px, ${y0}px)`;
    m.style.width = `${Math.abs(e.clientX - d.x)}px`;
    m.style.height = `${Math.abs(e.clientY - d.y)}px`;
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    marqueeEl.current!.hidden = true;
    if (!d?.on) return;
    const r = sheet.current!.getBoundingClientRect();
    const [x0, x1] = [d.x, e.clientX].sort((a, b) => a - b).map((x) => (x - r.left) / scale);
    const [y0, y1] = [d.y, e.clientY].sort((a, b) => a - b).map((y) => (y - r.top) / scale);
    const inside: DrawnHead[] = [];
    for (const [i, s] of drawnRef.current) for (const h of s.heads) if (h.x + h.w > x0 && h.x < x1 && tops[i] + h.y > y0 && tops[i] + h.y < y1) inside.push(h);
    // A selection belongs to one part of one section: the one the drag began on, if it caught any of it.
    const lead = inside.find((h) => h.staff === d.at.staff.id && bars[h.bar].sectionIndex === bars[d.at.bar].sectionIndex) ?? inside[0];
    if (!lead) { if (!e.shiftKey) setUi({ noteIds: new Set() }); return; }
    const home = bars[lead.bar].sectionIndex;
    const ids = inside.filter((h) => h.staff === lead.staff && bars[h.bar].sectionIndex === home).flatMap((h) => h.ids);
    const add = e.shiftKey && home === sectionIndex && lead.staff === track?.id ? noteIds : [];
    select(home, lead.staff, [...add, ...ids]);
  };
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (dragged.current) { dragged.current = false; return; }
    const at = placeAt(e.clientX, e.clientY);
    if (!at) return;
    const bar = bars[at.bar];
    if (input) {
      if (at.staff.kind !== 'notes') { toast('Click a staff with a clef to write notes. This one shows the chords.'); return; }
      const t = target(at);
      const pitch = ops.pitchAtStep(t.step - at.staff.octave * 7, bar.fifths, accidental);
      if (at.staff.id !== track?.id || bar.sectionIndex !== sectionIndex) {
        // The first click on another staff moves the caret there, so nothing is written by surprise.
        select(bar.sectionIndex, at.staff.id, []);
        setCaret(bar.start + t.tick);
        return;
      }
      if (pitch >= 0 && pitch <= 127) enter(bar.start + t.tick, pitch, true);
      return;
    }
    const h = headAt(at, reach);
    if (!h) {
      if (at.staff.kind === 'notes') select(bar.sectionIndex, at.staff.id, []);
      else if (bar.sectionIndex !== sectionIndex) api.update((prev) => ({ ...prev, activeSection: bar.sectionIndex }), { record: false });
      seek(at);
      return;
    }
    const t = p.tracks.find((x) => x.id === h.staff) ?? null;
    const here = bars[h.bar].sectionIndex === sectionIndex && h.staff === track?.id;
    const mod = e.metaKey || e.ctrlKey;
    if (here && mod) { const next = new Set(noteIds); for (const id of h.ids) if (next.has(id)) next.delete(id); else next.add(id); setUi({ noteIds: next }); return; }
    if (here && e.shiftKey && anchor.current) { setUi({ noteIds: new Set([...range(anchor.current, h.ids[0]), ...h.ids]) }); return; }
    anchor.current = h.ids[0];
    select(bars[h.bar].sectionIndex, h.staff, h.ids);
    const sound = p.sections[bars[h.bar].sectionIndex].notes[h.staff]?.find((n) => n.id === h.ids[0]);
    if (sound) audition(t, [sound.pitch]);
  };

  // ---- print ----
  const print = useCallback(() => {
    if (ready !== 'ready') { toast('The score is still loading. Try again in a moment.'); return; }
    flushSync(() => setPrinting(true));
    window.print();
  }, [ready, toast]);
  useEffect(() => {
    // Also when the browser's own Print is used.
    const before = () => { if (ready === 'ready' && !document.documentElement.classList.contains('ly-printing')) flushSync(() => setPrinting(true)); };
    const after = () => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after); };
  }, [ready]);

  // ---- commands ----
  const some = chosen.length > 0;
  const active = input || some;
  const g = { menu: 'Notes' as const };
  useCommands([
    { id: 'file.print', label: 'Print score…', menu: 'File', group: 'io', keys: ['Mod+P'], run: print },
    { ...g, id: 'score.input', label: 'Write notes', group: 'input', keys: ['N'], checked: input, run: toggleInput },
    { ...g, id: 'score.done', label: input ? 'Stop writing notes' : 'Clear selection', group: 'input', keys: ['Escape'], enabled: active, hidden: true, run: () => { if (input) toggleInput(); else setUi({ noteIds: new Set() }); } },
    ...([1, 2, 4, 8, 16, 32] as NoteBase[]).map((base, i) => ({ ...g, id: `score.value.${base}`, label: `${VALUE_NAMES[base][0].toUpperCase()}${VALUE_NAMES[base].slice(1)} note`, group: 'value', keys: [String(i + 1)], enabled: active, run: () => setLength({ base, dot: false, triplet: value.triplet && input }) })),
    { ...g, id: 'score.dot', label: 'Dotted', group: 'mark', keys: ['.'], enabled: active, run: dot },
    { ...g, id: 'score.triplet', label: 'Triplet', group: 'mark', keys: ['Shift+T'], enabled: active, run: triplet },
    { ...g, id: 'score.sharp', label: 'Sharp', group: 'mark', keys: ['+'], enabled: active, run: () => alter(1) },
    { ...g, id: 'score.natural', label: 'Natural', group: 'mark', keys: ['='], enabled: active, run: () => alter(0) },
    { ...g, id: 'score.flat', label: 'Flat', group: 'mark', keys: ['-'], enabled: active, run: () => alter(-1) },
    { ...g, id: 'score.tie', label: 'Tie or extend', group: 'mark', keys: ['T'], enabled: some, run: tie },
    { ...g, id: 'score.rest', label: input ? 'Write a rest' : 'Turn into rests', group: 'mark', keys: ['0', 'R'], enabled: active, run: writeRest },
    { ...g, id: 'score.up', label: 'Up a step', group: 'move', keys: ['ArrowUp'], enabled: some, repeat: true, run: () => move((n) => ops.stepNotes(n, noteIds, 1, key.tonic, key.mode)) },
    { ...g, id: 'score.down', label: 'Down a step', group: 'move', keys: ['ArrowDown'], enabled: some, repeat: true, run: () => move((n) => ops.stepNotes(n, noteIds, -1, key.tonic, key.mode)) },
    { ...g, id: 'score.semiup', label: 'Up a semitone', group: 'move', keys: ['Shift+ArrowUp'], enabled: some, repeat: true, run: () => move((n) => ops.shiftNotes(n, noteIds, 1)) },
    { ...g, id: 'score.semidown', label: 'Down a semitone', group: 'move', keys: ['Shift+ArrowDown'], enabled: some, repeat: true, run: () => move((n) => ops.shiftNotes(n, noteIds, -1)) },
    { ...g, id: 'score.octaveup', label: 'Up an octave', group: 'move', keys: ['Mod+ArrowUp'], enabled: some, repeat: true, run: () => move((n) => ops.shiftNotes(n, noteIds, 12)) },
    { ...g, id: 'score.octavedown', label: 'Down an octave', group: 'move', keys: ['Mod+ArrowDown'], enabled: some, repeat: true, run: () => move((n) => ops.shiftNotes(n, noteIds, -12)) },
    { ...g, id: 'score.next', label: 'Next note', group: 'go', keys: ['ArrowRight'], enabled: !!track, repeat: true, run: () => sideways(1, false) },
    { ...g, id: 'score.previous', label: 'Previous note', group: 'go', keys: ['ArrowLeft'], enabled: !!track, repeat: true, run: () => sideways(-1, false) },
    { ...g, id: 'score.extend', label: 'Extend selection right', group: 'go', keys: ['Shift+ArrowRight'], enabled: some, repeat: true, hidden: true, run: () => sideways(1, true) },
    { ...g, id: 'score.extendback', label: 'Extend selection left', group: 'go', keys: ['Shift+ArrowLeft'], enabled: some, repeat: true, hidden: true, run: () => sideways(-1, true) },
    { ...g, id: 'score.all', label: 'Select all notes in this section', group: 'edit', keys: ['Mod+A'], enabled: written.length > 0, run: () => setUi({ noteIds: new Set(written.map((w) => w.id)) }) },
    { ...g, id: 'score.delete', label: 'Delete notes', group: 'edit', keys: ['Backspace', 'Delete'], enabled: active, run: remove },
    ...LETTERS.flatMap((letter) => [
      { ...g, id: `score.letter.${letter}`, label: `Write ${letter}`, keys: [letter], enabled: input, hidden: true, run: () => typeLetter(letter, false) },
      { ...g, id: `score.add.${letter}`, label: `Add ${letter} to the chord`, keys: [`Shift+${letter}`], enabled: input && some, hidden: true, run: () => typeLetter(letter, true) },
    ]),
  ]);

  // Leaving a part or section some other way must not leave the caret beyond its end.
  const at = Math.min(caret, length);
  if (at !== caret) setCaret(at);

  const describe = (): string => {
    if (some) {
      if (chosen.length > 1) return `${chosen.length} notes selected in ${track?.name}, ${section.name}.`;
      const c = chosen[0], v = ops.valueOf(c.end - c.start), s = spelledOf(c.id);
      const bar = bars[barAt(sectionIndex, c.start)];
      return `${s ? spokenName(s) : ''}, ${v ? `${v.dot ? 'dotted ' : ''}${v.triplet ? 'triplet ' : ''}${VALUE_NAMES[v.base]} note` : 'tied note'}, bar ${bar?.number}, beat ${Math.floor((c.start - (bar?.start ?? 0)) / (1920 / ts.den)) + 1}, ${track?.name}.`;
    }
    if (input) return `Writing on ${track?.name}, ${section.name}, bar ${bars[barAt(sectionIndex, caret)]?.number}.`;
    return `${bars.length} ${bars.length === 1 ? 'bar' : 'bars'}, ${staves.length} ${staves.length === 1 ? 'staff' : 'staves'}. Nothing selected.`;
  };

  return (
    <div className="score" data-input={input}>
      <ScoreToolbar input={input} shown={shown} keepTriplet={value.triplet && input} accidental={accidental} some={some} chordStaff={chordStaff}
        actions={{ toggleInput, setLength, dot, triplet, alter, tie, writeRest, remove, letter: (l) => typeLetter(l, false), move: (n) => move((x) => ops.stepNotes(x, noteIds, n, key.tonic, key.mode)), sideways: (d) => sideways(d, false), print }} />
      <div className="score-scroll" ref={scroller} tabIndex={0} role="group" aria-label="Score" aria-describedby="score-status" onBlur={(e) => { if (e.target === e.currentTarget) delete e.currentTarget.dataset.clicked; }}>
        {ready === 'failed' ? (
          <div className="score-message" role="alert"><p>The music font could not be loaded, so the score cannot be drawn. Check your connection.</p><button type="button" className="btn" onClick={() => { setReady('loading'); setAttempt(attempt + 1); }}>Try again</button></div>
        ) : ready === 'loading' ? <div className="pane-loading" role="status">Loading score</div> : null}
        <div className="score-sheet" ref={sheet} style={{ height: total * scale, width: width * scale, marginInline: margin }} hidden={ready !== 'ready'}
          // Otherwise a shift-click selects the page's text, and the next drag moves that text.
          onMouseDown={(e) => e.preventDefault()}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => { drag.current = null; marqueeEl.current!.hidden = true; }}
          onPointerLeave={() => { ghostEl.current!.style.display = 'none'; }} onClick={onClick}>
          {ready === 'ready' && near.map((s) => (
            <SystemView key={s.index} system={s} bars={bars} staves={staves} tempo={tempo} narrow={narrow} width={width} top={tops[s.index]} scale={scale} register={register} />
          ))}
          <div className="score-playhead" ref={headEl} hidden />
          <div className="score-caret" ref={caretEl} hidden />
          <div className="score-marquee" ref={marqueeEl} hidden />
          <svg className="score-ghost" ref={ghostEl} width={24 * scale} height={24 * scale} viewBox="0 0 24 24" aria-hidden="true">
            <text className="score-glyph" fontSize="40">{value.base === 1 ? '\uE0A2' : value.base === 2 ? '\uE0A3' : '\uE0A4'}</text>
            {accidental !== null && <text className="score-glyph" fontSize="40" x="-13">{{ '-1': '\uE260', 0: '\uE261', 1: '\uE262' }[accidental]}</text>}
            <path stroke="currentColor" strokeWidth="1.3" />
          </svg>
        </div>
      </div>
      <p id="score-status" className="sr-only" role="status">{describe()}</p>
      {printing && createPortal(<PrintedScore project={p} bars={bars} staves={staves} tempo={tempo} header={prefs.header} composer={prefs.composer} />, document.body)}
    </div>
  );
}

const same = (a: readonly NoteEvent[], b: readonly NoteEvent[]) => a.length === b.length && a.every((n, i) => { const m = b[i]; return n === m || (n.id === m.id && n.pitch === m.pitch && n.start === m.start && n.dur === m.dur && n.vel === m.vel); });
