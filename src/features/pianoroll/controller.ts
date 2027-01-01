// Everything that happens at pointer speed: scrolling, zooming, dragging and painting. It lives
// outside React and talks to it through callbacks, which are only called when a gesture is finished.
import { prefersCalm as calm } from '../../app/motion';
import { isMac } from '../../app/commands';
import { MIN_NOTE_TICKS, PITCH_MAX, placeNotes, rampVelocity, snapDown, snapNear, type NoteEvent } from '../../music/notes';
import { uid, type Chord, type ModeId } from '../../music/theory';
import { barAt, type Metres } from '../../music/metre';
import type { TimeSignature } from '../../music/timing';
import type { Segment } from '../../audio/arrange';
import { along, copyIds, dragMove, dragResize, dragVelocity, settle } from './gesture';
import {
  clampView, drawEnd, fitView, hitTest, indexNotes, locate, lowerBound, MOUSE, notesInRect, PITCHES, pitchToY, tickToX, TOUCH, xToTick, yToPitch, zoomAt,
  type Hit, type NoteIndex, type SnapGrid, type View,
} from './geometry';
import { stampPitches, type Stamp } from './tools/chords';
import { nearestInScale } from './tools/scale';
import type { SongKey } from '../../state/schema';
import { lengthName, pitchName, placeName } from './names';
import { paintGrid, paintKeys, paintRuler, paintVelocity, readTheme, RULER_H, velToY, yToVel, type Scene, type Theme } from './paint';

export type Tool = 'select' | 'draw';

export interface Model {
  /** Song, section and track. A drag never survives a change of any of them. */
  songId: string; sectionId: string; trackId: string;
  notes: NoteEvent[];
  selected: ReadonlySet<string>;
  ghosts: { index: NoteIndex; colour: number }[];
  colour: number;
  clef: 'treble' | 'bass';
  ts: TimeSignature; bar: number; beat: number;
  length: number; content: number;
  segments: readonly Segment[]; metres: Metres; sectionIndex: number;
  chords: { start: number; length: number; label: string; chord: Chord }[];
  loop: { start: number; end: number } | null;
  grid: number; snap: boolean;
  /** Length of a new note in ticks, or null to use the grid. */
  newLength: number | null;
  scale: { tonic: number; mode: ModeId } | null;
  /** Drawn and dragged notes keep to this scale. */
  stay: SongKey | null;
  /** What the pencil adds. Chords are built in `key`. */
  stamp: Stamp; inversion: number; key: SongKey;
  flats: boolean;
  tool: Tool;
  velocityOpen: boolean;
  follow: boolean;
}

export interface Callbacks {
  commit: (notes: NoteEvent[], select: ReadonlySet<string> | null) => void;
  select: (ids: ReadonlySet<string>) => void;
  audition: (pitch: number, vel?: number) => void;
  chord: (index: number) => void;
  /** Ticks from the start of the section. */
  seek: (tick: number) => void;
  loop: (range: { start: number; end: number } | null) => void;
  menu: (x: number, y: number) => void;
  /** The pane is too short for the velocity lane (or is tall enough again). */
  cramped: (yes: boolean) => void;
}

export interface Elements { body: HTMLDivElement; scroll: HTMLDivElement; sizer: HTMLDivElement; grid: HTMLCanvasElement; ruler: HTMLCanvasElement; keys: HTMLCanvasElement; velocity: HTMLCanvasElement; playhead: HTMLDivElement; tip: HTMLDivElement }

type Surface = 'grid' | 'ruler' | 'keys' | 'velocity';
interface Pt { x: number; y: number }
interface Mods { shift: boolean; alt: boolean; mod: boolean }

interface Common { id: number; surface: Surface; touch: boolean; start: Pt; moved: boolean; base: NoteEvent[]; before: ReadonlySet<string> }
type Gesture = Common & (
  | { kind: 'press'; hit: Hit | null; extend: boolean; was: boolean }
  | { kind: 'move'; grab: NoteEvent; ids: ReadonlySet<string>; t0: number; p0: number; copyId: (id: string) => string; heard: number }
  | { kind: 'resize'; grab: NoteEvent; ids: ReadonlySet<string>; edge: 'start' | 'end'; t0: number }
  | { kind: 'create'; notes: NoteEvent[] }
  | { kind: 'marquee'; t0: number; c0: number; add: boolean }
  | { kind: 'erase'; last: Pt; gone: Set<string> }
  | { kind: 'pan'; view: View; track: { x: number; y: number; at: number }[] }
  | { kind: 'velocity'; grab: NoteEvent; ids: ReadonlySet<string> }
  | { kind: 'ramp'; a: { tick: number; vel: number } }
  | { kind: 'seek'; last: number }
  | { kind: 'loop'; t0: number }
  | { kind: 'keys'; pitch: number }
);

const EMPTY: ReadonlySet<string> = new Set();
const KEYS_W = 54;
const STRIP_H = 24;
const LANE_H = 84;
const LONG_PRESS_MS = 420;
const DOUBLE_MS = 380;

/** Zoom is kept while the app is open, so moving between editors does not lose it. */
const memory: { ppt: number; row: number } = { ppt: 0, row: 0 };

const coarse = () => matchMedia('(pointer: coarse)').matches;


export class Roll {
  private m: Model;
  private view: View = { x: 0, y: 0, ppt: 0.1, row: 16, w: 0, h: 0 };
  private theme: Theme = readTheme();
  private index: NoteIndex;
  private draft: { notes: NoteEvent[]; ids: ReadonlySet<string> } | null = null;
  private draftIndex: NoteIndex | null = null;
  private g: Gesture | null = null;
  private last: Pt & Mods = { x: 0, y: 0, shift: false, alt: false, mod: false };
  private marquee: Scene['marquee'] = null;
  private ramp: Scene['marquee'] = null;
  private pointers = new Map<number, Pt>();
  private pinch: { view: View; a: Pt; b: Pt; zoomX: boolean; zoomY: boolean } | null = null;
  private hold = 0;
  private tap: (Pt & { at: number }) | null = null;
  private raf = 0;
  private glide = 0;
  private hover: number | null = null;
  private lit = new Set<number>();
  private pass: Segment | undefined;
  private playheadIn = true;
  private laneH = 0;
  private started = false;
  private reveal = false;
  private off: (() => void)[] = [];

  private el: Elements;
  private cb: Callbacks;

  constructor(el: Elements, model: Model, cb: Callbacks) {
    this.el = el;
    this.cb = cb;
    this.m = model;
    this.index = indexNotes(model.notes);
    this.pass = model.segments.find((s) => s.sectionIndex === model.sectionIndex);
    this.view.ppt = memory.ppt; this.view.row = memory.row;
    this.listen();
    this.layout();
  }

  destroy() {
    this.cancel(false);
    this.off.forEach((f) => f());
    cancelAnimationFrame(this.raf);
    cancelAnimationFrame(this.glide);
    clearTimeout(this.hold);
  }

  // ---------- model and view ----------

  setModel(m: Model) {
    const was = this.m;
    const elsewhere = m.songId !== was.songId || m.sectionId !== was.sectionId;
    const other = elsewhere || m.trackId !== was.trackId;
    this.m = m;
    // The notes under a drag have changed (undo, another section, a recording): the drag no longer means anything.
    if (this.g && (other || m.notes !== was.notes)) this.cancel(false);
    if (m.notes !== was.notes) this.index = indexNotes(m.notes);
    if (elsewhere || m.segments !== was.segments) this.pass = this.pass && m.segments.find((s) => s.sectionIndex === m.sectionIndex && s.pass === this.pass!.pass) || m.segments.find((s) => s.sectionIndex === m.sectionIndex);
    if (m.velocityOpen !== was.velocityOpen) this.layout();
    else if (elsewhere) { this.setView({ ...this.view, x: 0 }); this.centre(); }
    else if (other) { if (!this.anyInView()) this.centre(); }
    else if (m.content !== was.content) this.setView(this.view);
    if (m.tool !== was.tool) this.setCursor(null);
    if (this.reveal) { this.reveal = false; this.showSelection(); }
    this.schedule();
  }

  /** Bring the selection into view once the next change has arrived. */
  revealNext() { this.reveal = true; }

  setLit(pitch: number, on: boolean) { if (on) this.lit.add(pitch); else this.lit.delete(pitch); this.schedule(); }

  private anyInView() {
    const v = this.view;
    return notesInRect(this.index, xToTick(v, 0), xToTick(v, v.w), yToPitch(v, 0), yToPitch(v, v.h - 1)).length > 0;
  }

  /** Scroll up or down to the notes, or to where this clef usually is. */
  private centre() {
    const { notes, clef } = this.m;
    const v = this.view;
    let mid = clef === 'bass' ? 43 : 66;
    if (notes.length) {
      const t = xToTick(v, v.w), near = notes.filter((n) => n.start < t);
      const p = (near.length ? near : notes).map((n) => n.pitch);
      mid = (p.reduce((a, b) => Math.min(a, b)) + p.reduce((a, b) => Math.max(a, b))) / 2;
    }
    this.setView({ ...v, y: (PITCH_MAX - mid + 0.5) * v.row - v.h / 2 });
  }

  private setView(next: View) {
    const v = clampView(next, this.m.content);
    this.view = v;
    if (v.w > 0) { memory.ppt = v.ppt; memory.row = v.row; }
    const { sizer, scroll } = this.el;
    sizer.style.width = `${Math.max(v.w, Math.ceil(this.m.content * v.ppt))}px`;
    sizer.style.height = `${Math.max(v.h, Math.ceil(PITCHES * v.row))}px`;
    scroll.scrollLeft = v.x;
    scroll.scrollTop = v.y;
    this.schedule();
  }

  /** Measure, and give up the lane and the chord strip when the pane is too short for them. */
  layout() {
    const { body, scroll, grid, ruler, keys, velocity } = this.el;
    const H = body.clientHeight;
    const strip = H >= 130 ? STRIP_H : 0;
    const roomy = H >= 210;
    this.laneH = this.m.velocityOpen && roomy ? Math.min(LANE_H, Math.round(H * 0.3)) : 0;
    body.style.gridTemplateRows = `${RULER_H + strip}px minmax(0, 1fr) ${this.laneH}px`;
    this.cb.cramped(H > 0 && !roomy);
    const dpr = devicePixelRatio || 1;
    const w = scroll.clientWidth, h = scroll.clientHeight;
    const size = (c: HTMLCanvasElement, cw: number, ch: number) => {
      c.style.width = `${cw}px`; c.style.height = `${ch}px`;
      const W = Math.round(cw * dpr), Hh = Math.round(ch * dpr);
      if (c.width !== W || c.height !== Hh) { c.width = W; c.height = Hh; }
    };
    size(grid, w, h);
    size(ruler, w, RULER_H + strip);
    size(keys, KEYS_W, h);
    size(velocity, w, this.laneH);
    const first = !this.started && w > 0 && h > 0;
    this.view = { ...this.view, w, h };
    if (first) {
      this.started = true;
      if (!memory.ppt) {
        // Short sections are shown whole; in long ones eight bars is a good working width.
        this.view.ppt = w / Math.min(this.m.length * 1.02, this.m.bar * (w < 600 ? 2 : 8));
        this.view.row = coarse() ? 24 : 16;
      }
      this.setView(this.view);
      this.centre();
    } else this.setView(this.view);
    // Resizing a canvas clears it, so paint now rather than flash an empty frame.
    this.paint();
  }

  zoom(fx: number, fy: number, at?: Pt) {
    const v = this.view;
    this.setView(zoomAt(v, fx, fy, at?.x ?? v.w / 2, at?.y ?? v.h / 2, this.m.content));
  }

  fit() {
    const { notes, selected, length } = this.m;
    const sel = notes.filter((n) => selected.has(n.id));
    const show = sel.length > 1 ? sel : notes;
    const p = show.map((n) => n.pitch);
    const mid = this.m.clef === 'bass' ? 43 : 66;
    const low = p.length ? p.reduce((a, b) => Math.min(a, b)) : mid - 9, high = p.length ? p.reduce((a, b) => Math.max(a, b)) : mid + 9;
    const start = sel.length > 1 ? sel[0].start : 0;
    const end = sel.length > 1 ? sel.reduce((m, n) => Math.max(m, n.start + n.dur), 0) : length;
    this.setView(fitView(this.view, { start, end, low, high }, this.m.content));
  }

  private showSelection() {
    const sel = this.m.notes.filter((n) => this.m.selected.has(n.id));
    if (!sel.length) return;
    const v = this.view;
    // For a large selection its first note is the useful one to see.
    const n = sel[0];
    const x = tickToX(v, n.start), y = pitchToY(v, n.pitch), w = Math.min(n.dur * v.ppt, v.w / 2);
    const next = { ...v };
    if (x < 0 || x + w > v.w) next.x = v.x + x - v.w * 0.2;
    if (y < 0 || y + v.row > v.h) next.y = v.y + y - v.h / 2;
    if (next.x !== v.x || next.y !== v.y) this.setView(next);
  }

  // ---------- playhead ----------

  /** Called on every frame while playing. Only moves one element, unless the view has to follow. */
  setPlayhead(tick: number, playing: boolean) {
    const { m, view: v, el } = this;
    const at = locate(m.segments, m.sectionIndex, tick);
    if (at && at.seg !== this.pass) { this.pass = at.seg; this.schedule(); }
    if (!at) { el.playhead.style.visibility = 'hidden'; this.playheadIn = false; return; }
    let x = tickToX(v, at.local);
    const inside = x >= 0 && x <= v.w;
    // Turn the page when the playhead walks out of view, but let someone scroll away to look at another bar.
    if (playing && m.follow && !inside && this.playheadIn && !this.g) {
      this.setView({ ...v, x: at.local * v.ppt - Math.min(40, v.w * 0.08) });
      x = tickToX(this.view, at.local);
    }
    this.playheadIn = x >= 0 && x <= v.w;
    el.playhead.style.visibility = this.playheadIn ? 'visible' : 'hidden';
    el.playhead.style.transform = `translateX(${x}px)`;
  }

  // ---------- painting ----------

  private schedule() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.frame(); }); }

  private frame() {
    if (this.g?.moved) { this.autoScroll(); this.track(); }
    this.paint();
  }

  private scene(): Scene {
    const { m, theme: t, draft } = this;
    if (draft && !this.draftIndex) this.draftIndex = indexNotes(draft.notes);
    return {
      view: this.view, theme: t, notes: draft ? this.draftIndex! : this.index, selected: draft ? draft.ids : m.selected,
      ghosts: m.ghosts.map((g) => ({ index: g.index, colour: t.tracks[g.colour % t.tracks.length] })), colour: t.tracks[m.colour % t.tracks.length],
      ts: m.ts, bar: m.bar, beat: m.beat, grid: m.grid, length: m.length, content: m.content, scale: m.scale, flats: m.flats, chords: m.chords,
      firstBar: this.firstBar(), loop: this.loopDraft ?? m.loop, marquee: this.marquee, lit: this.lit, hover: this.hover,
    };
  }
  private loopDraft: { start: number; end: number } | null = null;

  /** The bar number the transport shows at the start of this repeat. */
  private firstBar() { return this.pass ? barAt(this.m.metres, this.pass.start).bar + 1 : 1; }

  paint() {
    const { grid, ruler, keys, velocity } = this.el;
    const dpr = devicePixelRatio || 1;
    if (this.view.w <= 0) return;
    const s = this.scene();
    const on = (c: HTMLCanvasElement) => { const ctx = c.getContext('2d', { alpha: false })!; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return ctx; };
    if (this.view.h > 0) { paintGrid(on(grid), s); paintKeys(on(keys), s, KEYS_W); }
    paintRuler(on(ruler), s, this.view.w, ruler.height / dpr);
    if (this.laneH) paintVelocity(on(velocity), s, this.laneH, this.ramp);
  }

  private setDraft(d: { notes: NoteEvent[]; ids: ReadonlySet<string> } | null) { this.draft = d; this.draftIndex = null; }

  // ---------- pointer ----------

  private listen() {
    const { grid, ruler, keys, velocity, scroll, body } = this.el;
    const on = <K extends keyof HTMLElementEventMap>(el: HTMLElement, type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(type, fn, opts);
      this.off.push(() => el.removeEventListener(type, fn, opts));
    };
    const surfaces: [HTMLCanvasElement, Surface][] = [[grid, 'grid'], [ruler, 'ruler'], [keys, 'keys'], [velocity, 'velocity']];
    for (const [el, surface] of surfaces) {
      on(el, 'pointerdown', (e) => this.down(e, el, surface));
      on(el, 'pointermove', (e) => this.moveEvent(e, el, surface));
      on(el, 'pointerup', (e) => this.up(e, el));
      on(el, 'pointercancel', (e) => { this.pointers.delete(e.pointerId); this.pinch = null; this.cancel(); });
      on(el, 'pointerleave', () => { if (!this.g && this.hover !== null) { this.hover = null; this.schedule(); } });
      if (surface !== 'grid') on(el, 'wheel', (e) => { if (this.wheelZoom(e, surface)) return; e.preventDefault(); scroll.scrollBy(e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX, surface === 'keys' ? e.deltaY : 0); }, { passive: false });
    }
    on(scroll, 'wheel', (e) => { this.wheelZoom(e, 'grid'); }, { passive: false });
    on(scroll, 'scroll', () => {
      const v = this.view;
      // The browser rounds scroll positions; keep the exact one so repeated zooming does not drift.
      if (Math.abs(scroll.scrollLeft - v.x) >= 1) v.x = scroll.scrollLeft;
      if (Math.abs(scroll.scrollTop - v.y) >= 1) v.y = scroll.scrollTop;
      this.schedule();
    });
    on(scroll, 'contextmenu', (e) => {
      e.preventDefault();
      if (this.lastTouch || this.m.tool === 'draw') return;
      const r = scroll.getBoundingClientRect();
      // The keyboard's menu key reports no position.
      const keyboard = e.target === scroll;
      this.cb.menu(keyboard ? r.left + 40 : e.clientX, keyboard ? r.top + 40 : e.clientY);
    });
    for (const el of [keys, ruler, velocity]) on(el, 'contextmenu', (e) => e.preventDefault());

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && this.g) { e.preventDefault(); e.stopPropagation(); this.cancel(); return; }
      // Pressing or releasing a modifier changes a drag even when the pointer is still.
      if (this.g?.moved && ['Shift', 'Alt', 'Meta', 'Control'].includes(e.key)) { this.mods(e); this.schedule(); if (e.key === 'Alt') e.preventDefault(); }
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    this.off.push(() => { window.removeEventListener('keydown', onKey, true); window.removeEventListener('keyup', onKey, true); });

    const resize = new ResizeObserver(() => this.layout());
    resize.observe(body);
    resize.observe(scroll);
    const themes = new MutationObserver(() => { this.theme = readTheme(); this.schedule(); });
    themes.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    // Canvas text does not repaint by itself when a web font arrives.
    const fonts = () => this.schedule();
    document.fonts.addEventListener('loadingdone', fonts);
    this.off.push(() => { document.fonts.removeEventListener('loadingdone', fonts); resize.disconnect(); themes.disconnect(); });
  }
  private lastTouch = false;

  private wheelZoom(e: WheelEvent, surface: Surface): boolean {
    // A trackpad pinch arrives as a wheel event with Ctrl held.
    if (!e.ctrlKey && !e.metaKey && !e.altKey) return false;
    e.preventDefault();
    const f = Math.exp(-(e.deltaY || e.deltaX) * (e.ctrlKey ? 0.01 : 0.004));
    const r = this.el.grid.getBoundingClientRect();
    const at = { x: e.clientX - r.left, y: Math.min(this.view.h, Math.max(0, e.clientY - r.top)) };
    const vertical = e.altKey || surface === 'keys';
    this.zoom(vertical ? 1 : f, vertical ? f : 1, { x: surface === 'keys' ? 0 : at.x, y: at.y });
    return true;
  }

  private mods(e: { shiftKey: boolean; altKey: boolean; metaKey: boolean; ctrlKey: boolean }) {
    this.last.shift = e.shiftKey; this.last.alt = e.altKey; this.last.mod = isMac ? e.metaKey : e.ctrlKey;
  }
  private point(e: PointerEvent, el: HTMLElement): Pt { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  private snapping(): SnapGrid | null { return this.m.snap && !this.last.mod ? { grid: this.m.grid, bar: this.m.bar } : null; }
  /** The key that places notes freely leaves the scale too. */
  private staying(): SongKey | null { return this.last.mod ? null : this.m.stay; }
  private reach(touch: boolean) { return touch ? TOUCH : MOUSE; }

  private down(e: PointerEvent, el: HTMLCanvasElement, surface: Surface) {
    const touch = e.pointerType === 'touch';
    const p = this.point(e, el);
    cancelAnimationFrame(this.glide);
    this.lastTouch = touch;
    if (touch) {
      this.pointers.set(e.pointerId, p);
      if (surface === 'grid' && this.pointers.size === 2) { this.startPinch(); el.setPointerCapture(e.pointerId); return; }
      if (this.pointers.size > 1) return;
    }
    if (this.g) return;
    this.mods(e);
    this.last.x = p.x; this.last.y = p.y;
    this.el.scroll.focus({ preventScroll: true });
    el.setPointerCapture(e.pointerId);
    const m = this.m, v = this.view;
    const common: Common = { id: e.pointerId, surface, touch, start: p, moved: false, base: m.notes, before: m.selected };
    const extend = e.shiftKey || e.metaKey || (!isMac && e.ctrlKey);

    if (e.button === 1) { e.preventDefault(); this.g = { ...common, kind: 'pan', view: v, track: [] }; return; }

    if (surface === 'keys') {
      const pitch = yToPitch(v, p.y);
      if (e.shiftKey) { this.cb.select(new Set(m.notes.filter((n) => n.pitch === pitch).map((n) => n.id))); return; }
      this.g = { ...common, kind: 'keys', pitch };
      this.sound(pitch);
      return;
    }
    if (surface === 'ruler') {
      const tick = Math.min(m.content, Math.max(0, xToTick(v, p.x)));
      if (p.y >= RULER_H) {
        const i = m.chords.findIndex((c) => tick >= c.start && tick < c.start + c.length);
        if (i >= 0) this.cb.chord(i);
        return;
      }
      if (e.shiftKey) this.g = { ...common, kind: 'loop', t0: this.rulerTick(p.x) };
      else { const at = Math.min(m.length - 1, this.rulerTick(p.x)); this.g = { ...common, kind: 'seek', last: at }; this.cb.seek(at); }
      return;
    }
    if (surface === 'velocity') { this.velocityDown(common, p, extend); return; }

    const hit = hitTest(this.index, v, p.x, p.y, this.reach(touch));
    if (e.button === 2 || (isMac && e.ctrlKey && e.button === 0)) {
      if (m.tool === 'draw') { this.g = { ...common, kind: 'erase', last: { x: p.x + v.x, y: p.y + v.y }, gone: new Set() }; this.erase(p); this.g.moved = true; this.schedule(); }
      else if (hit && !m.selected.has(hit.note.id)) this.cb.select(new Set([hit.note.id]));
      return;
    }
    if (e.button !== 0) return;

    if (m.tool === 'draw' && !hit) {
      const notes = this.newNotes(xToTick(v, p.x), yToPitch(v, p.y));
      if (!notes) return;
      this.g = { ...common, kind: 'create', notes };
      this.setDraft({ notes: placeNotes(m.notes, notes), ids: new Set(notes.map((n) => n.id)) });
      for (const n of notes) this.sound(n.pitch, n.vel);
      this.showTip(notes[0]);
      this.schedule();
      return;
    }

    const was = !!hit && m.selected.has(hit.note.id);
    this.g = { ...common, kind: 'press', hit, extend, was };
    if (touch) {
      clearTimeout(this.hold);
      this.hold = window.setTimeout(() => this.longPress(), LONG_PRESS_MS);
    } else if (hit) {
      if (!was) this.cb.select(extend ? new Set([...m.selected, hit.note.id]) : new Set([hit.note.id]));
      this.sound(hit.note.pitch, hit.note.vel);
    }
  }

  private moveEvent(e: PointerEvent, el: HTMLCanvasElement, surface: Surface) {
    const p = this.point(e, el);
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
    if (this.pinch) { this.pinchMove(); return; }
    const g = this.g;
    if (!g) { if (e.pointerType !== 'touch') this.hoverAt(p, surface, e); return; }
    if (e.pointerId !== g.id) return;
    this.mods(e);
    this.last.x = p.x; this.last.y = p.y;
    if (!g.moved && Math.hypot(p.x - g.start.x, p.y - g.start.y) > (g.touch ? 8 : 3)) { g.moved = true; if (g.kind === 'press') this.beginDrag(g); }
    if (this.g?.kind === 'pan') { this.pan(this.g, p); return; }
    if (g.moved) this.schedule();
  }

  /** A press has moved far enough to be a drag. Decide which one. */
  private beginDrag(g: Extract<Gesture, { kind: 'press' }>) {
    clearTimeout(this.hold);
    const v = this.view, { hit } = g;
    const t0 = xToTick(v, g.start.x), p0 = yToPitch(v, g.start.y);
    const common: Common = { id: g.id, surface: g.surface, touch: g.touch, start: g.start, moved: true, base: g.base, before: g.before };
    // A finger scrolls, unless it is on a note that was already selected or the pencil is out.
    if (g.touch && !(hit && (g.was || this.m.tool === 'draw'))) { this.g = { ...common, kind: 'pan', view: v, track: [] }; return; }
    if (!hit) { this.g = { ...common, kind: 'marquee', t0, c0: g.start.y + v.y, add: g.extend }; return; }
    const ids = this.m.selected.has(hit.note.id) ? this.m.selected : new Set([hit.note.id]);
    if (ids !== this.m.selected) this.cb.select(ids);
    this.g = hit.zone === 'body'
      ? { ...common, kind: 'move', grab: hit.note, ids, t0, p0, copyId: copyIds(), heard: hit.note.pitch }
      : { ...common, kind: 'resize', grab: hit.note, ids, edge: hit.zone, t0 };
  }

  private longPress() {
    const g = this.g;
    if (g?.kind !== 'press' || g.moved) return;
    navigator.vibrate?.(8);
    if (g.hit) {
      // Adds to the selection; the same finger can then carry on and drag the group.
      this.cb.select(new Set([...this.m.selected, g.hit.note.id]));
      this.g = { ...g, was: true, extend: true, hit: g.hit, base: this.m.notes };
      this.held = true;
    } else {
      this.g = { id: g.id, surface: g.surface, touch: true, start: g.start, moved: true, base: g.base, before: g.before, kind: 'marquee', t0: xToTick(this.view, g.start.x), c0: g.start.y + this.view.y, add: true };
      this.schedule();
    }
  }
  /** The current press already did its work as a long press. */
  private held = false;

  /** Work out the draft from the pointer position. Runs at most once per frame. */
  private track() {
    const g = this.g;
    if (!g) return;
    const { m, view: v, last } = this;
    const snap = this.snapping();
    const tick = xToTick(v, last.x);
    switch (g.kind) {
      case 'move': {
        let dx = (tick - g.t0) * v.ppt, dPitch = yToPitch(v, last.y) - g.p0;
        if (last.shift) { if (Math.abs(dx) >= Math.abs(dPitch) * v.row) dPitch = 0; else dx = 0; }
        // A hand that only means to change the pitch is never perfectly still sideways.
        const dTicks = Math.abs(dx) < 4 ? 0 : dx / v.ppt;
        const args = { base: g.base, ids: g.ids, grab: g.grab, dTicks, dPitch, snap, end: m.content, key: this.staying() };
        let d = dragMove(args), now = d.notes.find((n) => n.id === g.grab.id);
        // A copy that has not gone anywhere yet is not a copy.
        if (last.alt && now && (now.start !== g.grab.start || now.pitch !== g.grab.pitch)) {
          d = dragMove({ ...args, copyId: g.copyId });
          now = d.notes.find((n) => n.id === g.copyId(g.grab.id));
        }
        this.setDraft(d);
        if (now) { this.showTip(now); if (now.pitch !== g.heard) { g.heard = now.pitch; this.sound(now.pitch, now.vel); } }
        break;
      }
      case 'resize': {
        const d = dragResize({ base: g.base, ids: g.ids, grab: g.grab, edge: g.edge, dTicks: tick - g.t0, snap, end: m.content });
        this.setDraft(d);
        const now = d.notes.find((n) => n.id === g.grab.id);
        if (now) this.showTip(now);
        break;
      }
      case 'create': {
        const [note] = g.notes;
        const end = Math.min(note.start < m.length ? m.length : m.content, drawEnd(note.start, tick, snap, MIN_NOTE_TICKS));
        g.notes = g.notes.map((n) => ({ ...n, dur: Math.max(MIN_NOTE_TICKS, end - n.start) }));
        this.setDraft({ notes: placeNotes(g.base, g.notes), ids: new Set(g.notes.map((n) => n.id)) });
        this.showTip(g.notes[0]);
        break;
      }
      case 'marquee': {
        const y0 = g.c0 - v.y, x0 = tickToX(v, g.t0);
        this.marquee = { x0, y0, x1: last.x, y1: last.y };
        const inside = notesInRect(this.index, g.t0, tick, yToPitch(v, y0), yToPitch(v, last.y));
        const ids = new Set(g.add ? g.before : EMPTY);
        for (const n of inside) ids.add(n.id);
        this.setDraft({ notes: g.base, ids });
        this.draftIndex = this.index;
        break;
      }
      case 'erase': this.erase(last); break;
      case 'velocity': {
        const h = this.laneH;
        const vel = g.grab.vel + yToVel(last.y, h) - yToVel(g.start.y, h);
        const notes = dragVelocity(g.base, g.ids, g.grab, vel);
        this.setDraft({ notes, ids: g.ids });
        const now = notes.find((n) => n.id === g.grab.id);
        if (now) this.tip(`${now.vel}`, tickToX(v, now.start), velToY(now.vel, h), 'velocity');
        break;
      }
      case 'ramp': {
        const h = this.laneH;
        const b = { tick, vel: Math.min(127, Math.max(1, yToVel(last.y, h))) };
        this.ramp = { x0: tickToX(v, g.a.tick), y0: velToY(g.a.vel, h), x1: last.x, y1: velToY(b.vel, h) };
        this.setDraft({ notes: rampVelocity(g.base, this.rampIds(g.base, g.a.tick, tick), g.a, b), ids: m.selected });
        this.tip(`${Math.round(g.a.vel)} to ${Math.round(b.vel)}`, last.x, velToY(b.vel, h), 'velocity');
        break;
      }
      case 'seek': {
        const at = Math.min(m.length - 1, this.rulerTick(last.x));
        if (at !== g.last) { g.last = at; this.cb.seek(at); }
        break;
      }
      case 'loop': {
        const a = g.t0, b = this.rulerTick(last.x);
        this.loopDraft = { start: Math.min(a, b), end: Math.min(m.length, Math.max(a, b)) };
        break;
      }
      case 'keys': {
        const pitch = yToPitch(v, last.y);
        if (pitch !== g.pitch) { g.pitch = pitch; this.sound(pitch); }
        this.hover = pitch;
        break;
      }
    }
  }

  private up(e: PointerEvent, el: HTMLCanvasElement) {
    this.pointers.delete(e.pointerId);
    clearTimeout(this.hold);
    if (this.pinch) { if (this.pointers.size === 0) this.pinch = null; return; }
    const g = this.g;
    if (!g || g.id !== e.pointerId) return;
    const p = this.point(e, el);
    this.mods(e);
    this.last.x = p.x; this.last.y = p.y;
    // The last position may not have been painted yet.
    if (g.moved && g.kind !== 'pan') this.track();
    const { draft } = this;
    const wasHeld = this.held;
    this.held = false;
    this.end();
    switch (g.kind) {
      case 'press': if (!wasHeld) this.click(g, p); break;
      case 'move': case 'resize': if (draft && draft.notes !== g.base) this.cb.commit(settle(draft), draft.ids); break;
      case 'create': this.cb.commit(placeNotes(g.base, g.notes), new Set(g.notes.map((n) => n.id))); break;
      case 'marquee': if (draft) this.cb.select(draft.ids); break;
      case 'erase': if (g.gone.size) this.cb.commit(g.base.filter((n) => !g.gone.has(n.id)), null); break;
      case 'velocity': case 'ramp': if (g.moved && draft) this.cb.commit(draft.notes, null); break;
      case 'loop': {
        const a = g.t0, b = this.rulerTick(p.x);
        this.cb.loop(g.moved && Math.abs(b - a) >= MIN_NOTE_TICKS ? { start: Math.min(a, b), end: Math.min(this.m.length, Math.max(a, b)) } : null);
        break;
      }
      case 'pan': this.coast(g.track); break;
    }
    if (e.pointerType !== 'touch') this.setCursor(p); else { this.hover = null; }
    this.schedule();
  }

  private click(g: Extract<Gesture, { kind: 'press' }>, p: Pt) {
    const { m, view: v } = this;
    const now = performance.now();
    const double = !!this.tap && now - this.tap.at < DOUBLE_MS && Math.hypot(p.x - this.tap.x, p.y - this.tap.y) < (g.touch ? 24 : 6) && m.tool === 'select';
    this.tap = double ? null : { ...p, at: now };
    const { hit } = g;
    if (double && hit) { this.cb.commit(m.notes.filter((n) => n.id !== hit.note.id), EMPTY); return; }
    if (double) {
      const notes = this.newNotes(xToTick(v, p.x), yToPitch(v, p.y), 'note');
      if (notes) { this.sound(notes[0].pitch, notes[0].vel); this.cb.commit(placeNotes(m.notes, notes), new Set([notes[0].id])); }
      return;
    }
    if (!hit) { if (!g.extend && m.selected.size) this.cb.select(EMPTY); return; }
    if (g.touch) this.sound(hit.note.pitch, hit.note.vel);
    if (g.extend) { if (g.was) this.cb.select(new Set([...m.selected].filter((id) => id !== hit.note.id))); }
    else if (g.touch ? !g.was || m.selected.size > 1 : g.was && m.selected.size > 1) this.cb.select(new Set([hit.note.id]));
  }

  /** Forget the drag. Nothing was written, so there is nothing to undo. */
  cancel(restore = true) {
    const g = this.g;
    clearTimeout(this.hold);
    this.held = false;
    if (!g) return;
    const { grid, ruler, keys, velocity } = this.el;
    for (const c of [grid, ruler, keys, velocity]) if (c.hasPointerCapture(g.id)) c.releasePointerCapture(g.id);
    this.end();
    if (restore && g.before !== this.m.selected && g.base === this.m.notes) this.cb.select(g.before);
    this.schedule();
  }

  private end() {
    this.g = null;
    this.setDraft(null);
    this.marquee = null; this.ramp = null; this.loopDraft = null;
    this.el.tip.style.visibility = 'hidden';
  }

  // ---------- parts of gestures ----------

  private newNotes(tick: number, pitch: number, stamp = this.m.stamp): NoteEvent[] | null {
    const { m } = this;
    const snap = this.snapping();
    const start = Math.max(0, snap ? snapDown(tick, snap.grid, snap.bar) : Math.round(tick));
    if (start >= m.content) return null;
    const under = m.chords.find((c) => start >= c.start && start < c.start + c.length)?.chord, key = this.staying();
    const pitches = stampPitches(stamp, key ? nearestInScale(pitch, key) : pitch, m.key, m.inversion, under);
    if (!pitches.length) return null;
    const dur = m.newLength ?? (snap ? drawEnd(start, start, snap, MIN_NOTE_TICKS) - start : m.grid);
    return pitches.map((p) => ({ id: uid(), pitch: p, start, dur: Math.max(MIN_NOTE_TICKS, Math.min(dur, (start < m.length ? m.length : m.content) - start)), vel: 90 }));
  }

  private rulerTick(x: number) {
    const { m } = this;
    const t = Math.min(m.length, Math.max(0, xToTick(this.view, x)));
    return Math.min(m.length, this.snapping() ? snapNear(t, m.grid, m.bar) : Math.round(t));
  }

  private erase(p: Pt) {
    const g = this.g;
    if (g?.kind !== 'erase') return;
    const v = this.view, to = { x: p.x + v.x, y: p.y + v.y };
    for (const q of along(g.last, to, 4)) {
      const hit = hitTest(this.index, v, q.x - v.x, q.y - v.y, { edge: 0, slop: 0, whole: 0 });
      if (hit) g.gone.add(hit.note.id);
    }
    g.last = to;
    this.setDraft({ notes: g.base.filter((n) => !g.gone.has(n.id)), ids: this.m.selected });
  }

  private velocityDown(common: Common, p: Pt, extend: boolean) {
    const { m, view: v } = this;
    const h = this.laneH, reach = common.touch ? 18 : 7;
    const { notes } = this.index;
    let best: NoteEvent | null = null, score = Infinity;
    for (let i = lowerBound(notes, xToTick(v, p.x - reach - 5)); i < notes.length; i++) {
      const n = notes[i], dx = Math.abs(tickToX(v, n.start) + 2 - p.x);
      if (tickToX(v, n.start) > p.x + reach) break;
      // In a chord the stems share a place, so take the one whose head is nearest, and a selected one first.
      const s = dx * 2 + Math.abs(velToY(n.vel, h) - p.y) + (m.selected.has(n.id) ? 0 : 400);
      if (dx <= reach + 5 && s < score) { best = n; score = s; }
    }
    if (!best) { this.g = { ...common, kind: 'ramp', a: { tick: Math.max(0, xToTick(v, p.x)), vel: Math.min(127, Math.max(1, yToVel(p.y, h))) } }; return; }
    const ids = m.selected.has(best.id) ? m.selected : new Set(extend ? [...m.selected, best.id] : [best.id]);
    if (ids !== m.selected) this.cb.select(ids);
    this.g = { ...common, kind: 'velocity', grab: best, ids };
    this.tip(`${best.vel}`, tickToX(v, best.start), velToY(best.vel, h), 'velocity');
  }

  /** A ramp shapes the selected notes under it, or every note under it when none of them is selected. */
  private rampIds(notes: NoteEvent[], a: number, b: number): ReadonlySet<string> {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const under = notes.filter((n) => n.start >= lo && n.start <= hi);
    const chosen = under.filter((n) => this.m.selected.has(n.id));
    return new Set((chosen.length ? chosen : under).map((n) => n.id));
  }

  private sound(pitch: number, vel?: number) { this.cb.audition(pitch, vel); }

  private startPinch() {
    this.cancel();
    const [a, b] = [...this.pointers.values()];
    const dx = Math.abs(a.x - b.x), dy = Math.abs(a.y - b.y);
    // Fingers side by side zoom time, one above the other zoom pitch, diagonal does both.
    this.pinch = { view: this.view, a, b, zoomX: dx > dy * 0.5 && dx > 24, zoomY: dy > dx * 0.5 && dy > 24 };
  }

  private pinchMove() {
    const z = this.pinch!;
    if (this.pointers.size < 2) return;
    const [a, b] = [...this.pointers.values()];
    const ratio = (now: number, then: number) => Math.max(0.05, Math.abs(now) / Math.max(1, Math.abs(then)));
    const c0 = { x: (z.a.x + z.b.x) / 2, y: (z.a.y + z.b.y) / 2 }, c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const next = zoomAt(z.view, z.zoomX ? ratio(a.x - b.x, z.a.x - z.b.x) : 1, z.zoomY ? ratio(a.y - b.y, z.a.y - z.b.y) : 1, c0.x, c0.y, this.m.content);
    this.setView({ ...next, x: next.x - (c.x - c0.x), y: next.y - (c.y - c0.y) });
  }

  private pan(g: Extract<Gesture, { kind: 'pan' }>, p: Pt) {
    const now = performance.now();
    g.track = [...g.track.filter((t) => now - t.at < 90), { ...p, at: now }];
    this.setView({ ...this.view, x: g.view.x - (p.x - g.start.x), y: g.surface === 'grid' ? g.view.y - (p.y - g.start.y) : this.view.y });
  }

  /** Let a flicked view run on and slow down, as touch screens lead people to expect. */
  private coast(track: { x: number; y: number; at: number }[]) {
    const a = track[0], b = track[track.length - 1];
    if (!a || !b || b.at - a.at < 12 || performance.now() - b.at > 60 || calm()) return;
    let vx = (a.x - b.x) / (b.at - a.at), vy = (a.y - b.y) / (b.at - a.at), then = performance.now();
    const step = (now: number) => {
      const dt = Math.min(40, now - then);
      then = now;
      this.setView({ ...this.view, x: this.view.x + vx * dt, y: this.view.y + vy * dt });
      const slow = Math.exp(-dt / 325);
      vx *= slow; vy *= slow;
      if (Math.hypot(vx, vy) > 0.03) this.glide = requestAnimationFrame(step);
    };
    this.glide = requestAnimationFrame(step);
  }

  /** Dragging near an edge scrolls, faster the further out the pointer is. */
  private autoScroll() {
    const g = this.g!, v = this.view, { x, y } = this.last;
    const along = ['move', 'resize', 'create', 'marquee', 'loop', 'ramp', 'seek'].includes(g.kind);
    const across = g.kind === 'move' || g.kind === 'marquee' || g.kind === 'keys';
    const push = (at: number, size: number) => { const zone = Math.min(28, size / 5); return at < zone ? at - zone : at > size - zone ? at - size + zone : 0; };
    // Starting a drag close to an edge must not scroll until the pointer moves towards that edge.
    const towards = (d: number, from: number, at: number) => (d < 0 ? at < from - 2 : at > from + 2) ? Math.max(-40, Math.min(40, d)) * 0.45 : 0;
    const dx = along ? towards(push(x, v.w), g.start.x, x) : 0, dy = across ? towards(push(y, v.h), g.start.y, y) : 0;
    if (!dx && !dy) return;
    const { x: x0, y: y0 } = v;
    this.setView({ ...v, x: x0 + dx, y: y0 + dy });
    if (this.view.x !== x0 || this.view.y !== y0) this.schedule();
  }

  // ---------- feedback ----------

  private hoverAt(p: Pt, surface: Surface, e: PointerEvent) {
    const pitch = surface === 'grid' || surface === 'keys' ? yToPitch(this.view, p.y) : null;
    if (pitch !== this.hover) { this.hover = pitch; this.schedule(); }
    if (surface === 'grid') this.setCursor(p);
    else if (surface === 'ruler') this.el.ruler.style.cursor = p.y >= RULER_H ? 'pointer' : e.shiftKey ? 'ew-resize' : 'default';
  }

  private setCursor(p: Pt | null) {
    const hit = p && hitTest(this.index, this.view, p.x, p.y, MOUSE);
    this.el.grid.style.cursor = hit ? (hit.zone === 'body' ? 'grab' : 'ew-resize') : this.m.tool === 'draw' ? 'crosshair' : 'default';
  }

  private showTip(n: NoteEvent) {
    const { m, view: v } = this;
    this.tip(`${pitchName(n.pitch, m.flats)}  ${placeName(n.start, m.ts, this.firstBar())}  ${lengthName(n.dur)}`, tickToX(v, n.start), pitchToY(v, n.pitch), 'grid');
  }

  private tip(text: string, x: number, y: number, surface: 'grid' | 'velocity') {
    const { tip, body } = this.el;
    tip.textContent = text;
    const w = tip.offsetWidth, base = surface === 'grid' ? this.el.grid : this.el.velocity;
    const r = base.getBoundingClientRect(), b = body.getBoundingClientRect();
    const left = Math.min(Math.max(x, 2), Math.max(2, this.view.w - w - 4)) + r.left - b.left;
    const above = y + r.top - b.top - 26;
    const top = above >= 0 ? above : y + r.top - b.top + this.view.row + 6;
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(Math.max(0, top))}px)`;
    tip.style.visibility = 'visible';
  }
}
