// Draws one system with VexFlow into an SVG, and reports where everything landed so that selection,
// note entry and the playhead can work from positions instead of guessing.
// Every colour is currentColor or a class: themes, selection and print are plain CSS.
import { Accidental, Barline, Beam, Dot, Element as VexElement, Font, Formatter, GhostNote, Stave, StaveNote, StaveTie, SVGContext, Tuplet, VexFlow, Voice } from 'vexflow/core';
import musicFontUrl from './font/Bravura.woff2?url';
import type { VoiceItem } from '../../music/measures';
import { staffStep, type Spelled } from '../../music/spelling';
import { tsLabel } from '../../music/timing';
import { slashTicks, type ScoreBar } from './model';
import { STAFF_H, STEP_H, topStep, type ScoreStaff, type SystemLayout } from './layout';

const MUSIC = 'Bravura';
const NS = 'http://www.w3.org/2000/svg';
let ready: Promise<void> | null = null;

/** The music font has to be there before anything is measured. It comes from our own origin, so the strict CSP stays as it is. */
export function loadEngraver(): Promise<void> {
  ready ??= Promise.all([
    Font.load(MUSIC, new URL(musicFontUrl, document.baseURI).href, { display: 'block' }),
    // Chord symbols are measured too.
    document.fonts.load('600 17px "Fraunces Variable"'),
  ]).then(() => {
    VexFlow.setFonts(MUSIC);
    VexElement.clearTextMeasurementCache();
  }).catch((e: unknown) => { ready = null; throw e; });
  return ready;
}

export interface DrawnHead {
  ids: string[];
  staff: string;
  bar: number;
  /** Ticks from the start of the bar. */
  tick: number;
  ticks: number;
  x: number;
  y: number;
  w: number;
  el: SVGElement;
}
export interface DrawnSystem {
  svg: SVGSVGElement;
  heads: DrawnHead[];
  /** For each bar of the system: positions in time, first and last included, so any tick can be placed. */
  points: { tick: number; x: number }[][];
}

export interface EngraveInput {
  system: SystemLayout;
  bars: ScoreBar[];
  staves: ScoreStaff[];
  /** Whether tempo marks are written. */
  tempo: boolean;
  narrow: boolean;
  width: number;
}

const FLAT_KEYS = ['C', 'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb'], SHARP_KEYS = ['C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#'];
const keySpec = (fifths: number) => (fifths < 0 ? FLAT_KEYS[-fifths] : SHARP_KEYS[fifths]);
const VALUE: Record<number, string> = { 1: 'w', 2: 'h', 4: 'q', 8: '8', 16: '16', 32: '32' };
const ACC: Record<string, string> = { '-2': 'bb', '-1': 'b', 0: 'n', 1: '#', 2: '##' };
const vexKey = (s: Spelled, octave: number) => `${s.letter.toLowerCase()}${s.acc ? ACC[s.acc] : ''}/${s.octave + octave}`;

function put<K extends keyof SVGElementTagNameMap>(parent: Element, tag: K, attrs: Record<string, string | number>, text?: string): SVGElementTagNameMap[K] {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  parent.appendChild(el);
  return el;
}
export const glyph = (parent: Element, char: string, x: number, y: number, cls: string, size = 40) => put(parent, 'text', { x, y, class: `score-glyph ${cls}`, 'font-size': size, fill: 'currentColor', stroke: 'none' }, char);

interface Placed { note: StaveNote; item: VoiceItem; bar: number; order: number[]; stem: number | null }

export function engraveSystem(host: HTMLElement, { system: s, bars, staves, tempo, narrow, width }: EngraveInput): DrawnSystem {
  host.replaceChildren();
  const ctx = new SVGContext(host as HTMLDivElement);
  const svg = ctx.svg as SVGSVGElement;
  svg.setAttribute('viewBox', `0 0 ${width} ${s.height}`);
  svg.setAttribute('aria-hidden', 'true');
  svg.removeAttribute('pointer-events');
  ctx.setDefaultStyle({ fillStyle: 'currentColor', strokeStyle: 'currentColor' });
  ctx.setFillStyle('currentColor');
  ctx.setStrokeStyle('currentColor');

  const points: DrawnSystem['points'] = [];
  const heads: DrawnHead[] = [];
  const pending: { staff: ScoreStaff; placed: Placed }[] = [];
  /** Tied heads waiting for the note that ends the tie, by staff and note id. */
  const open = new Map<string, { placed: Placed; index: number }>();
  let x = s.left;

  for (let b = s.from; b < s.to; b++) {
    const bar = bars[b], { ts } = bar;
    const isFirst = b === s.from;
    const w = s.widths[b - s.from] + (isFirst ? s.header : 0);
    const rows = staves.map((staff, k) => {
      const stave = new Stave(x, s.tops[k], w, { spaceAboveStaffLn: 0, leftBar: false, rightBar: true });
      stave.setStyle({ lineWidth: 1 }).setDefaultLedgerLineStyle({ lineWidth: 1.3 });
      if (isFirst) {
        stave.addClef(staff.clef, 'default', staff.octave ? '8vb' : undefined);
        if (bar.fifths) stave.addKeySignature(keySpec(bar.fifths));
        if (bar.signed) stave.addTimeSignature(tsLabel(ts));
      }
      if (bar.first && bar.repeat > 1) stave.setBegBarType(Barline.type.REPEAT_BEGIN);
      stave.setEndBarType(bar.last && bar.repeat > 1 ? Barline.type.REPEAT_END : b === bars.length - 1 ? Barline.type.END : bar.last ? Barline.type.DOUBLE : Barline.type.SINGLE);
      if (bar.caution) {
        const { fifths, was, ts: next } = bar.caution;
        if (fifths !== undefined) stave.setEndKeySignature(keySpec(fifths), keySpec(was));
        if (next) stave.addEndTimeSignature(tsLabel(next));
      }
      return stave.setContext(ctx);
    });
    Stave.formatBegModifiers(rows);
    const startX = Math.max(...rows.map((v) => v.getNoteStartX())), endX = Math.min(...rows.map((v) => v.getNoteEndX()));
    for (const v of rows) v.setNoteStartX(startX);

    const voices: Voice[] = [];
    const formatter = new Formatter({ spacing: { mode: 'optical' } });
    const drawn: (() => void)[] = [];
    const here: { staff: ScoreStaff; placed: Placed }[] = [];
    const fullRests: number[] = [];

    staves.forEach((staff, k) => {
      if (staff.kind === 'slash') return;
      const own: Voice[] = [];
      const lineOfVoices = staff.bars[b].voices;
      lineOfVoices.forEach((v, vi) => {
        if (v.items.length === 1 && v.items[0].full) { fullRests.push(k); return; }
        const stem = lineOfVoices.length > 1 ? (vi === 0 ? 1 : -1) : null;
        const placed: Placed[] = [];
        const notes = v.items.map((item) => {
          const duration = VALUE[item.base];
          if (item.hidden) return new GhostNote({ duration, dots: item.dots });
          if (!item.heads.length) {
            const middle = staff.clef === 'bass' ? 'd/3' : 'b/4';
            const rest = new StaveNote({ keys: [middle], duration: `${duration}r`, dots: item.dots, clef: staff.clef });
            if (stem) rest.setKeyLine(0, stem > 0 ? 5 : 1);
            if (item.dots) Dot.buildAndAttach([rest], { all: true });
            placed.push({ note: rest, item, bar: b, order: [], stem });
            return rest;
          }
          // The engraver wants heads from low to high on the staff, which is not always low to high in pitch.
          const order = item.heads.map((_, i) => i).sort((p, q) => staffStep(item.heads[p].spelled) - staffStep(item.heads[q].spelled) || item.heads[p].pitch - item.heads[q].pitch);
          const note = new StaveNote({ keys: order.map((i) => vexKey(item.heads[i].spelled, staff.octave)), duration, dots: item.dots, clef: staff.clef, ...(stem ? { stemDirection: stem } : { autoStem: true }) });
          order.forEach((i, at) => { const h = item.heads[i]; if (h.showAcc) note.addModifier(new Accidental(ACC[h.spelled.acc]), at); });
          if (item.dots) Dot.buildAndAttach([note], { all: true });
          placed.push({ note, item, bar: b, order, stem });
          return note;
        });
        const beams = v.beams.map((g) => {
          const beam = new Beam(g.items.map((i) => notes[i]), stem === null);
          beam.renderOptions.maxSlope = 0.12;
          beam.renderOptions.minSlope = -0.12;
          if (g.breaks.length) beam.breakSecondaryAt(g.breaks);
          return beam;
        });
        const tuplets = v.tuplets.map((t) => {
          const inside = notes.slice(t.first, t.last + 1);
          const beamed = v.beams.some((g) => g.items[0] === t.first && g.items.at(-1) === t.last);
          const up = stem ?? (inside.find((n) => !n.isRest()) as StaveNote | undefined)?.getStemDirection() ?? 1;
          return new Tuplet(inside, { numNotes: t.actual, notesOccupied: t.normal, bracketed: !beamed, location: up > 0 ? 1 : -1 });
        });
        const voice = new Voice(tsLabel(ts)).setMode(Voice.Mode.SOFT).addTickables(notes);
        voice.setStave(rows[k]);
        own.push(voice);
        drawn.push(() => { voice.setContext(ctx).drawWithStyle(); for (const m of [...beams, ...tuplets]) m.setContext(ctx).drawWithStyle(); });
        for (const p of placed) here.push({ staff, placed: p });
      });
      if (own.length) { formatter.joinVoices(own); voices.push(...own); }
    });
    if (voices.length) formatter.format(voices, Math.max(20, endX - startX - 6), { context: ctx });
    for (const v of rows) v.drawWithStyle();
    for (const d of drawn) d();
    for (const k of fullRests) glyph(svg, '\uE4E3', (startX + endX) / 2 - 6, s.tops[k] + 10, 'score-rest');

    // Positions in time, from every staff together.
    const at = new Map<number, number>();
    for (const { placed } of here) { const px = placed.note.getNoteHeadBeginX(); const old = at.get(placed.item.start); at.set(placed.item.start, old === undefined ? px : Math.min(old, px)); }
    const timeline = [...at].map(([tick, px]) => ({ tick, x: px })).sort((p, q) => p.tick - q.tick);
    if (timeline[0]?.tick !== 0) timeline.unshift({ tick: 0, x: startX + 6 });
    timeline.push({ tick: bar.ticks, x: endX });
    points.push(timeline);
    pending.push(...here);
    x += w;
  }

  // ---- ties ----
  type End = { placed: Placed; index: number };
  const tie = (from: End | null, to: End | null) => {
    const { placed, index } = (from ?? to)!;
    const count = placed.order.length;
    // Ties curve away from the stem; in a chord the upper half curves up and the lower half down.
    const direction = placed.stem ? -placed.stem : count > 1 ? (index >= count / 2 ? -1 : 1) : placed.note.getStemDirection();
    new StaveTie({ firstNote: from?.placed.note ?? null, lastNote: to?.placed.note ?? null, firstIndexes: [from?.index ?? to!.index], lastIndexes: [to?.index ?? from!.index] })
      .setDirection(direction).setContext(ctx).drawWithStyle();
  };
  for (const { staff, placed } of pending) {
    placed.order.forEach((i, index) => {
      const h = placed.item.heads[i];
      const key = `${staff.id}/${h.ids[0]}`;
      if (h.tieIn) { tie(open.get(key) ?? null, { placed, index }); open.delete(key); }
      if (h.tieOut) open.set(key, { placed, index });
    });
  }
  for (const from of open.values()) tie(from, null);

  // ---- what VexFlow does not draw ----
  const bottom = s.tops.at(-1)! + STAFF_H;
  if (staves.length > 1) {
    put(svg, 'path', { d: `M${s.left} ${s.tops[0]}V${bottom}`, stroke: 'currentColor', 'stroke-width': 1, fill: 'none' });
    put(svg, 'path', { d: `M${s.left - 6} ${s.tops[0] - 5}V${bottom + 5}`, stroke: 'currentColor', 'stroke-width': 3.5, fill: 'none' });
    glyph(svg, '\uE003', s.left - 7.7, s.tops[0] - 4, 'score-bracket');
    glyph(svg, '\uE004', s.left - 7.7, bottom + 4, 'score-bracket');
  }
  staves.forEach((staff, k) => {
    if (staff.kind === 'slash') {
      points.forEach((line, i) => { const bar = bars[s.from + i]; if (bar.harmony) for (const t of slashTicks(bar)) glyph(svg, '\uE101', xAt(line, t), s.tops[k] + 20, 'score-slash'); });
    }
    if (narrow && bars[s.from].first) put(svg, 'text', { x: s.left + (staves.length > 1 && !k ? 14 : 2), y: s.tops[k] - 20, class: 'score-name' }, staff.name);
    else if (!narrow && s.index === 0) put(svg, 'text', { x: s.left - (staves.length > 1 ? 16 : 8), y: s.tops[k] + 24, class: 'score-name', 'text-anchor': 'end' }, clip(staff.name));
  });
  if (s.from > 0) put(svg, 'text', { x: s.left + (narrow && bars[s.from].first ? -8 : 0), y: s.tops[0] - 20, class: 'score-number', 'data-bar': s.from }, String(bars[s.from].number));

  let chordEnd = -Infinity, markEnd = -Infinity;
  for (let b = s.from; b < s.to; b++) {
    const bar = bars[b], line = points[b - s.from];
    if (bar.first) {
      const g = put(svg, 'g', { class: 'score-mark' });
      const label = put(g, 'text', { x: s.left + 6, y: s.markY }, bar.name);
      const w = textWidth(label.textContent ?? '', '600 13px "Instrument Sans Variable"');
      put(g, 'rect', { x: s.left + 0.5, y: s.markY - 13.5, width: Math.round(w + 12), height: 19 });
      markEnd = s.left + w + 14;
    }
    if (tempo) for (const m of bar.tempi) {
      const x = Math.max(bar.first && !m.tick ? 0 : xAt(line, m.tick), markEnd + 14);
      const text = m.word ?? `= ${Math.round(m.bpm! * 10) / 10}`;
      if (!m.word) glyph(svg, '\uECA5', x, s.markY, 'score-tempo-note', 22);
      put(svg, 'text', { x: x + (m.word ? 0 : 12), y: s.markY, class: 'score-tempo' }, text);
      markEnd = x + (m.word ? 0 : 12) + textWidth(text, '600 13px "Instrument Sans Variable"');
    }
    if (bar.last && bar.repeat > 2) put(svg, 'text', { x: line.at(-1)!.x + 6, y: s.markY, class: 'score-times', 'text-anchor': 'end' }, `×${bar.repeat}`);
    for (const c of bar.chords) {
      const cx = Math.max(xAt(line, c.tick), chordEnd + 7);
      chordEnd = cx + chordText(svg, c.symbol, cx, s.chordY);
    }
  }

  // ---- where the heads are ----
  const byId = new Map([...svg.querySelectorAll<SVGElement>('.vf-notehead')].map((el) => [el.id, el]));
  for (const { staff, placed } of pending) {
    if (!placed.order.length) continue;
    const ys = placed.note.getYs();
    placed.order.forEach((i, index) => {
      const head = placed.note.noteHeads[index];
      const el = byId.get(`vf-${head.getAttribute('id') as string}`);
      if (!el) return;
      // The engraver calls rests noteheads too; only real ones carry this.
      el.classList.add('score-head');
      heads.push({ ids: placed.item.heads[i].ids, staff: staff.id, bar: placed.bar, tick: placed.item.start, ticks: placed.item.ticks, x: head.getAbsoluteX(), y: ys[index], w: head.getWidth(), el });
    });
  }
  return { svg, heads, points };
}

const clip = (name: string) => (name.length > 16 ? `${name.slice(0, 15)}…` : name);

const pen = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
function textWidth(text: string, font: string): number {
  if (!pen) return text.length * 7;
  pen.font = font;
  return pen.measureText(text).width;
}

const CHORD_ACC: Record<string, string> = { '#': '\uED62', '♯': '\uED62', b: '\uED60', '♭': '\uED60' };

/** Chord symbol in the app's own lettering: large root, small m, raised extensions. Returns its width. */
function chordText(svg: Element, symbol: string, x: number, y: number): number {
  const m = /^([A-G])([#b]*)(.*?)(?:\/([A-G])([#b]*))?$/.exec(symbol);
  const g = put(svg, 'g', { class: 'score-chord' });
  let at = x;
  const add = (text: string, size: number, dy = 0) => {
    if (!text) return;
    put(g, 'text', { x: at, y: y + dy, 'font-size': size }, text);
    at += textWidth(text, `600 ${size}px "Fraunces Variable"`);
  };
  // Accidentals come from the music font: the lettering has none of its own, and a substitute sits badly.
  const signs = (list: string, size: number, dy = 0) => {
    for (const c of list) {
      put(g, 'text', { x: at + 0.5, y: y + dy, class: 'score-glyph', 'font-size': size }, CHORD_ACC[c]);
      at += textWidth(CHORD_ACC[c], `${size}px ${MUSIC}`) + 1;
    }
  };
  if (!m) { add(symbol, 18); return at - x; }
  const [, root, acc, quality, bass, bassAcc] = m;
  add(root, 18); signs(acc, 21);
  const minor = quality.startsWith('m') && !quality.startsWith('maj');
  if (minor) add('m', 16);
  const rest = minor ? quality.slice(1) : quality;
  if (rest) {
    at += 1;
    for (const part of rest.split(/([#b♯♭])(?=\d)/)) { if (part in CHORD_ACC) signs(part, 14, -6); else add(part, 12, -6); }
  }
  if (bass) { add(`/${bass}`, 16); signs(bassAcc, 19); }
  return at - x;
}

/** Horizontal position of a tick inside a bar. */
export function xAt(line: { tick: number; x: number }[], tick: number): number {
  let i = 1;
  while (i < line.length - 1 && line[i].tick <= tick) i++;
  const a = line[i - 1], b = line[i];
  return a.x + ((b.x - a.x) * (tick - a.tick)) / Math.max(1, b.tick - a.tick);
}

/** Tick at a horizontal position, not rounded. */
export function tickAt(line: { tick: number; x: number }[], x: number): number {
  if (x <= line[0].x) return 0;
  let i = 1;
  while (i < line.length - 1 && line[i].x <= x) i++;
  const a = line[i - 1], b = line[i];
  return Math.min(b.tick, a.tick + ((b.tick - a.tick) * (x - a.x)) / Math.max(1, b.x - a.x));
}

/** Staff step at a height, on the written staff (before any octave clef). */
export const stepAt = (staff: ScoreStaff, top: number, y: number) => topStep(staff.clef) - Math.round((y - top) / STEP_H);
export const yOfStep = (staff: ScoreStaff, top: number, step: number) => top + (topStep(staff.clef) - step) * STEP_H;
