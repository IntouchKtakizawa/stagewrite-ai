// Drawing. Each function paints one canvas from the view and the model, and only what is in view.
import { inScale, type NoteEvent } from '../../music/notes';
import type { ModeId } from '../../music/theory';
import type { TimeSignature } from '../../music/timing';
import { hasTouch } from '../../state/performance';
import type { GridSteps, NoteIndex, View } from './geometry';
import { gridSteps, labelStep, lowerBound, pitchToY, rangeOf, tickToX, xToTick, yToPitch } from './geometry';
import { pitchName } from './names';

export const RULER_H = 22;

export interface Theme {
  dark: boolean;
  paper: string; surface: string; surface2: string; text: string; muted: string; accent: string; accentInk: string; accentSoft: string; tonic: string;
  line: string; lineStrong: string; gridLine: string; gridBeat: string; gridBar: string; rowBlack: string;
  tracks: string[];
}

const TRACKS = 8;

export function readTheme(): Theme {
  const s = getComputedStyle(document.documentElement);
  const v = (name: string) => s.getPropertyValue(`--${name}`).trim();
  return {
    dark: document.documentElement.dataset.theme === 'dark',
    paper: v('paper'), surface: v('surface'), surface2: v('surface-2'), text: v('text'), muted: v('muted'), accent: v('accent'), accentInk: v('accent-ink'), accentSoft: v('accent-soft'), tonic: v('fn-tonic'),
    line: v('line'), lineStrong: v('line-strong'), gridLine: v('grid-line'), gridBeat: v('grid-beat'), gridBar: v('grid-bar'), rowBlack: v('row-black'),
    tracks: Array.from({ length: TRACKS }, (_, i) => v(`track-${i}`)),
  };
}

export const rgb = (hex: string) => {
  const h = hex.replace('#', '');
  const f = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16));
};
const mix = (a: number[], b: number[], k: number) => a.map((x, i) => Math.round(x * k + b[i] * (1 - k)));
const luminance = (c: number[]) => c.map((x) => { const v = x / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a: number[], b: number[]) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const LEVELS = 8;
export interface Shade { fill: string; ink: string }

const READABLE = 4.5;

/**
 * Louder notes are more solid. The label takes whichever of the two inks is easier to read on each shade.
 * A middling shade can be too close to both, so it moves away from its ink until the label is readable.
 */
export function shades(colour: string, t: Pick<Theme, 'paper' | 'text'>): Shade[] {
  const c = rgb(colour), paper = rgb(t.paper), text = rgb(t.text);
  return Array.from({ length: LEVELS }, (_, i) => {
    let m = mix(c, paper, 0.42 + (0.58 * i) / (LEVELS - 1));
    const onPaper = contrast(m, paper) > contrast(m, text);
    const ink = onPaper ? paper : text, away = onPaper ? text : paper;
    for (let k = 0; k < 20 && contrast(m, ink) < READABLE; k++) m = mix(m, away, 0.96);
    return { fill: `rgb(${m.join(' ')})`, ink: onPaper ? t.paper : t.text };
  });
}
const level = (vel: number) => Math.min(LEVELS - 1, Math.floor((vel * LEVELS) / 128));

let shadeKey = '';
let shadeCache: Shade[] = [];
const shadesFor = (colour: string, t: Theme) => {
  const key = colour + t.paper;
  if (key !== shadeKey) { shadeKey = key; shadeCache = shades(colour, t); }
  return shadeCache;
};

export interface Scene {
  view: View;
  theme: Theme;
  notes: NoteIndex;
  selected: ReadonlySet<string>;
  ghosts: { index: NoteIndex; colour: string }[];
  colour: string;
  ts: TimeSignature;
  bar: number; beat: number; grid: number;
  /** End of the section, and of the area that can be drawn in. */
  length: number; content: number;
  scale: { tonic: number; mode: ModeId } | null;
  flats: boolean;
  chords: { start: number; length: number; label: string }[];
  firstBar: number;
  loop: { start: number; end: number } | null;
  marquee: { x0: number; y0: number; x1: number; y1: number } | null;
  /** Pitches lit on the keyboard. */
  lit: ReadonlySet<number>;
  hover: number | null;
}

const BLACK = new Set([1, 3, 6, 8, 10]);
export const isBlack = (pitch: number) => BLACK.has(pitch % 12);

/** Vertical lines, faint to strong. Lines restart at every bar, so odd metres stay true. */
function verticals(ctx: CanvasRenderingContext2D, s: Scene, h: number, steps: GridSteps) {
  const { view: v, bar, beat, theme: t, content } = s;
  const from = Math.max(0, Math.floor(xToTick(v, 0) / bar)), to = Math.ceil(Math.min(content, xToTick(v, v.w)) / bar);
  const lines = (step: number, colour: string, skip: number) => {
    ctx.fillStyle = colour;
    for (let b = from; b < to; b++) for (let k = step; k < bar; k += step) if (!skip || k % skip) ctx.fillRect(Math.round(tickToX(v, b * bar + k)), 0, 1, h);
  };
  if (steps.sub) lines(steps.sub, t.gridLine, steps.beat ? beat : 0);
  if (steps.beat) lines(beat, t.gridBeat, 0);
  ctx.fillStyle = t.gridBar;
  for (let b = Math.ceil(from / steps.bars) * steps.bars; b <= to; b += steps.bars) ctx.fillRect(Math.round(tickToX(v, b * bar)), 0, 1, h);
}

/** Everything past the end of the section: visible, but clearly outside. */
function pastEnd(ctx: CanvasRenderingContext2D, s: Scene, h: number) {
  const x = Math.round(tickToX(s.view, s.length));
  if (x >= s.view.w) return;
  ctx.globalAlpha = 0.62;
  ctx.fillStyle = s.theme.surface2;
  ctx.fillRect(x, 0, s.view.w - x, h);
  ctx.globalAlpha = 1;
  ctx.fillStyle = s.theme.muted;
  ctx.fillRect(x, 0, 2, h);
}

export function paintGrid(ctx: CanvasRenderingContext2D, s: Scene) {
  const { view: v, theme: t } = s;
  ctx.fillStyle = t.paper;
  ctx.fillRect(0, 0, v.w, v.h);
  const top = yToPitch(v, 0), bottom = yToPitch(v, v.h);
  for (let p = top; p >= bottom; p--) {
    const y = Math.round(pitchToY(v, p)), next = Math.round(pitchToY(v, p - 1));
    if (s.scale ? !inScale(p, s.scale.tonic, s.scale.mode) : isBlack(p)) {
      ctx.fillStyle = t.rowBlack;
      ctx.fillRect(0, y, v.w, next - y);
      // Rows outside the scale are a step darker than plain black-key rows.
      if (s.scale) ctx.fillRect(0, y, v.w, next - y);
    } else if (s.scale && p % 12 === s.scale.tonic) {
      ctx.fillStyle = t.tonic;
      ctx.globalAlpha = 0.1;
      ctx.fillRect(0, y, v.w, next - y);
      ctx.globalAlpha = 1;
    }
    if (p % 12 === 0 || v.row >= 11) {
      ctx.fillStyle = p % 12 === 0 ? t.gridBeat : t.gridLine;
      ctx.fillRect(0, next - 1, v.w, 1);
    }
  }
  verticals(ctx, s, v.h, gridSteps(v.ppt, s.grid, s.beat, s.bar));

  const t0 = xToTick(v, 0), t1 = xToTick(v, v.w);
  for (const g of s.ghosts) {
    ctx.fillStyle = g.colour;
    ctx.globalAlpha = t.dark ? 0.3 : 0.26;
    ctx.beginPath();
    const [a, b] = rangeOf(g.index, t0, t1);
    for (let i = a; i < b; i++) {
      const n = g.index.notes[i];
      if (n.pitch > top || n.pitch < bottom || n.start + n.dur < t0) continue;
      const x = tickToX(v, n.start), y = Math.round(pitchToY(v, n.pitch));
      ctx.rect(x, y + 1, Math.max(2, n.dur * v.ppt - 1), Math.max(2, v.row - 2));
    }
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // Notes are gathered by shade, so 5,000 of them need nine fills instead of 5,000.
  const { notes } = s.notes;
  const [a, b] = rangeOf(s.notes, t0, t1);
  const tone = shadesFor(s.colour, t);
  const bins: NoteEvent[][] = Array.from({ length: LEVELS + 1 }, () => []);
  for (let i = a; i < b; i++) {
    const n = notes[i];
    if (n.pitch > top || n.pitch < bottom || n.start + n.dur < t0) continue;
    bins[s.selected.has(n.id) ? LEVELS : level(n.vel)].push(n);
  }
  const round = v.row >= 10 && b - a < 1500;
  const noteH = Math.max(3, Math.round(v.row) - (v.row >= 10 ? 2 : 1));
  const label = v.row >= 13;
  if (label) { ctx.font = '500 10.5px "Instrument Sans Variable", sans-serif'; ctx.textBaseline = 'middle'; }
  bins.forEach((bin, i) => {
    if (!bin.length) return;
    const shade = i === LEVELS ? { fill: t.accent, ink: t.accentInk } : tone[i];
    ctx.fillStyle = shade.fill;
    ctx.beginPath();
    for (const n of bin) {
      const x = tickToX(v, n.start), y = Math.round(pitchToY(v, n.pitch)), w = Math.max(3, n.dur * v.ppt - 1);
      if (round && w > 5) ctx.roundRect(x + 0.5, y, w, noteH, 2); else ctx.rect(x + 0.5, y, w, noteH);
    }
    ctx.fill();
    const own = noteH >= 5 ? bin.filter(hasTouch) : [];
    if (!own.length && !label) return;
    ctx.fillStyle = shade.ink;
    // A notch in the upper right corner of a note that says itself how it is played.
    if (own.length) {
      const size = Math.min(6, noteH - 2);
      ctx.beginPath();
      for (const n of own) {
        const w = Math.max(3, n.dur * v.ppt - 1), right = tickToX(v, n.start) + 0.5 + w - 1, y = Math.round(pitchToY(v, n.pitch)) + 1;
        if (w < size + 3) continue;
        ctx.moveTo(right - size, y); ctx.lineTo(right, y); ctx.lineTo(right, y + size); ctx.closePath();
      }
      ctx.fill();
    }
    if (!label) return;
    for (const n of bin) {
      const x = tickToX(v, n.start), w = n.dur * v.ppt;
      // Keep the name of a long note readable when its start has scrolled away.
      const at = Math.max(x, 0) + 5;
      if (x + w - at > 22) ctx.fillText(pitchName(n.pitch, s.flats), at, Math.round(pitchToY(v, n.pitch)) + noteH / 2 + 0.5);
    }
  });
  pastEnd(ctx, s, v.h);

  if (s.marquee) {
    const { x0, y0, x1, y1 } = s.marquee;
    const x = Math.min(x0, x1), y = Math.min(y0, y1), w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
    ctx.fillStyle = t.accentSoft;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = t.accent;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
  }
}

export function paintRuler(ctx: CanvasRenderingContext2D, s: Scene, w: number, h: number) {
  const { view: v, theme: t, bar, beat } = s;
  ctx.fillStyle = t.surface;
  ctx.fillRect(0, 0, w, h);
  if (s.loop) {
    const x0 = tickToX(v, s.loop.start), x1 = tickToX(v, s.loop.end);
    ctx.fillStyle = t.accentSoft;
    ctx.fillRect(x0, 0, x1 - x0, RULER_H);
    ctx.fillStyle = t.accent;
    ctx.fillRect(x0, 0, x1 - x0, 3);
  }
  const step = labelStep(v.ppt, bar);
  const from = Math.max(0, Math.floor(xToTick(v, 0) / bar)), to = Math.ceil(Math.min(s.content, xToTick(v, w)) / bar);
  ctx.font = '400 11px "DM Mono", monospace';
  ctx.textBaseline = 'alphabetic';
  for (let b = Math.floor(from / step) * step; b < to; b++) {
    const x = Math.round(tickToX(v, b * bar));
    if (b % step === 0) {
      ctx.fillStyle = t.lineStrong;
      ctx.fillRect(x, 5, 1, RULER_H - 5);
      ctx.fillStyle = b * bar >= s.length ? t.muted : t.text;
      ctx.fillText(String(b + s.firstBar), x + 4, 14);
    } else if (bar * v.ppt >= 6) { ctx.fillStyle = t.line; ctx.fillRect(x, 13, 1, RULER_H - 13); }
    if (beat * v.ppt >= 8) { ctx.fillStyle = t.lineStrong; for (let k = beat; k < bar; k += beat) ctx.fillRect(Math.round(tickToX(v, b * bar + k)), 17, 1, RULER_H - 17); }
  }
  ctx.fillStyle = t.line;
  ctx.fillRect(0, RULER_H - 1, w, 1);
  if (h > RULER_H) {
    ctx.fillStyle = t.paper;
    ctx.fillRect(0, RULER_H, w, h - RULER_H);
    ctx.font = '600 12.5px "Fraunces Variable", Georgia, serif';
    ctx.textBaseline = 'middle';
    for (const c of s.chords) {
      const x = tickToX(v, c.start), cw = c.length * v.ppt;
      if (x > w || x + cw < 0) continue;
      ctx.fillStyle = t.lineStrong;
      ctx.fillRect(Math.round(x), RULER_H, 1, h - RULER_H);
      if (cw < 14) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, RULER_H, cw - 2, h - RULER_H);
      ctx.clip();
      ctx.fillStyle = t.text;
      ctx.fillText(c.label, Math.max(x, 0) + 5, RULER_H + (h - RULER_H) / 2);
      ctx.restore();
    }
    pastEnd(ctx, s, h);
    ctx.fillStyle = t.lineStrong;
    ctx.fillRect(0, h - 1, w, 1);
  }
}

export function paintKeys(ctx: CanvasRenderingContext2D, s: Scene, w: number) {
  const { view: v, theme: t } = s;
  // The keys are real key colours in both themes: light naturals, dark accidentals.
  const natural = t.dark ? t.text : t.paper, sharp = t.dark ? t.paper : t.text;
  ctx.fillStyle = natural;
  ctx.fillRect(0, 0, w, v.h);
  const top = yToPitch(v, 0), bottom = yToPitch(v, v.h);
  const long = Math.round(w * 0.6);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  for (let p = top; p >= bottom; p--) {
    const y = Math.round(pitchToY(v, p)), h = Math.round(pitchToY(v, p - 1)) - y;
    const black = isBlack(p), lit = s.lit.has(p);
    if (lit) { ctx.fillStyle = t.accent; ctx.fillRect(0, y, black ? long : w, h); }
    else if (black) { ctx.fillStyle = sharp; ctx.fillRect(0, y, long, Math.max(1, h - 1)); }
    // Naturals meet in the middle of the accidental between them, and directly at B/C and E/F.
    ctx.fillStyle = sharp;
    ctx.globalAlpha = 0.28;
    if (black) ctx.fillRect(long, y + Math.floor(h / 2), w - long, 1);
    else if (p % 12 === 0 || p % 12 === 5) ctx.fillRect(0, y + h - 1, w, 1);
    ctx.globalAlpha = 1;
    const named = p % 12 === 0 || p === s.hover;
    if (named && (v.row >= 8 || p % 12 === 0)) {
      ctx.font = `500 ${Math.min(11, Math.max(9, v.row - 2))}px "Instrument Sans Variable", sans-serif`;
      if (p === s.hover && !lit) { ctx.fillStyle = t.accent; ctx.globalAlpha = black ? 1 : 0.22; ctx.fillRect(0, y, black ? long : w, h - 1); ctx.globalAlpha = 1; }
      ctx.fillStyle = lit || (black && p === s.hover) ? t.accentInk : sharp;
      ctx.fillText(pitchName(p, s.flats), black ? long - 3 : w - 4, y + h / 2 + 0.5);
    }
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = t.lineStrong;
  ctx.fillRect(w - 1, 0, 1, v.h);
}

const VEL_TOP = 12;
export const velToY = (vel: number, h: number) => VEL_TOP + (1 - vel / 127) * (h - VEL_TOP - 2);
export const yToVel = (y: number, h: number) => (1 - (y - VEL_TOP) / Math.max(1, h - VEL_TOP - 2)) * 127;

export function paintVelocity(ctx: CanvasRenderingContext2D, s: Scene, h: number, ramp: { x0: number; y0: number; x1: number; y1: number } | null) {
  const { view: v, theme: t } = s;
  ctx.fillStyle = t.paper;
  ctx.fillRect(0, 0, v.w, h);
  ctx.fillStyle = t.gridBeat;
  for (const vel of [127, 64]) ctx.fillRect(0, Math.round(velToY(vel, h)), v.w, 1);
  verticals(ctx, s, h, { ...gridSteps(v.ppt, s.grid, s.beat, s.bar), sub: 0 });
  const { notes } = s.notes;
  const a = lowerBound(notes, xToTick(v, -8)), b = lowerBound(notes, xToTick(v, v.w + 8));
  const tone = shadesFor(s.colour, t);
  // Selected stems go last so they are never hidden behind the rest of a chord.
  for (const selected of [false, true]) {
    ctx.fillStyle = selected ? t.accent : tone[LEVELS - 1].fill;
    ctx.globalAlpha = !selected && s.selected.size ? 0.55 : 1;
    ctx.beginPath();
    for (let i = a; i < b; i++) {
      const n = notes[i];
      if (s.selected.has(n.id) !== selected) continue;
      const x = Math.round(tickToX(v, n.start)), y = Math.round(velToY(n.vel, h));
      ctx.rect(x, y, 2, h - y);
      ctx.rect(x, y - 2, 7, 4);
    }
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  // Values, where there is room to read them.
  ctx.font = '400 10px "DM Mono", monospace';
  ctx.textBaseline = 'alphabetic';
  let last = -99;
  for (let i = a; i < b; i++) {
    const n = notes[i];
    if (s.selected.size && !s.selected.has(n.id)) continue;
    const x = Math.round(tickToX(v, n.start));
    if (x - last < 24) continue;
    last = x;
    ctx.fillStyle = t.text;
    ctx.fillText(String(n.vel), x, Math.round(velToY(n.vel, h)) - 4);
  }
  pastEnd(ctx, s, h);
  if (ramp) {
    ctx.strokeStyle = t.accent;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(ramp.x0, ramp.y0);
    ctx.lineTo(ramp.x1, ramp.y1);
    ctx.stroke();
  }
}
