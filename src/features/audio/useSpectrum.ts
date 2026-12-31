import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analyse } from '../../audio/analysis/run';
import { rowOf } from '../../audio/analysis/spectrum';
import type { View } from '../sampler/WaveView';

const ROWS = 256, COLUMNS = 900;
/** Marks on the scale, in Hz. */
const MARKS = [[100, '100'], [300, '300'], [1000, '1k'], [3000, '3k'], [10000, '10k']] as const;
interface Picture { of: AudioBuffer; from: number; to: number; cells: Uint8Array<ArrayBuffer>; columns: number; image: HTMLCanvasElement | null; ink: string }

/** What a sound is made of, for the part in view. It is worked out beside the page and drawn again closer when one zooms in. */
export function useSpectrum(sound: AudioBuffer | null, on: boolean) {
  const [picture, setPicture] = useState<Picture | null>(null), [failed, setFailed] = useState(false), wanted = useRef(''), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimeout(timer.current); }; }, []);
  const ask = useCallback((view: View) => {
    if (!sound) return;
    const name = `${view.from}:${view.to}`;
    if (wanted.current === name) return;
    wanted.current = name;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const from = Math.floor(view.from * sound.length), to = Math.max(from + 1, Math.ceil(view.to * sound.length));
      analyse(sound, { kind: 'spectrum', from, to, columns: COLUMNS, rows: ROWS }).then((s) => {
        if (alive.current && wanted.current === name) { setPicture({ of: sound, from: view.from, to: view.to, cells: s.cells, columns: s.columns, image: null, ink: '' }); setFailed(false); }
      }, () => { if (alive.current) setFailed(true); });
    }, 80);
  }, [sound]);
  // Another sound has to be looked at anew, even in the same place.
  useEffect(() => { wanted.current = ''; }, [sound]);
  const shown = picture && picture.of === sound ? picture : null;
  const draw = useMemo(() => (on ? (view: View, ctx: CanvasRenderingContext2D, w: number, h: number, token: (n: string) => string) => {
    ask(view);
    ctx.fillStyle = token('--paper'); ctx.fillRect(0, 0, w, h);
    if (shown) {
      const x = (s: number) => ((s - view.from) / (view.to - view.from)) * w;
      ctx.drawImage(paintCells(shown, token('--text')), x(shown.from), 0, x(shown.to) - x(shown.from), h);
    }
    ctx.font = `10px ${token('--font-mono') || 'monospace'}`; ctx.textBaseline = 'middle';
    // Clear of the grips at the end of the sound.
    for (const [hz, label] of MARKS) {
      const y = h - (rowOf(hz, ROWS) / ROWS) * h, wide = ctx.measureText(label).width;
      ctx.fillStyle = token('--paper'); ctx.fillRect(w - wide - 47, y - 7, wide + 6, 14);
      ctx.fillStyle = token('--text'); ctx.fillText(label, w - wide - 44, y);
    }
  } : null), [on, ask, shown]);
  return { draw, working: on && !!sound && !shown && !failed, failed: on && failed };
}

/** The levels as ink on paper, in the colours of the theme. */
function paintCells(p: Picture, ink: string): HTMLCanvasElement {
  if (p.image && p.ink === ink) return p.image;
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
  canvas.width = 1; canvas.height = 1;
  ctx.fillStyle = ink; ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  canvas.width = p.columns; canvas.height = ROWS;
  const data = ctx.createImageData(p.columns, ROWS);
  for (let c = 0; c < p.columns; c++) for (let row = 0; row < ROWS; row++) {
    const at = ((ROWS - 1 - row) * p.columns + c) * 4;
    data.data[at] = r; data.data[at + 1] = g; data.data[at + 2] = b; data.data[at + 3] = p.cells[c * ROWS + row] ** 1.6 / 255 ** 0.6;
  }
  ctx.putImageData(data, 0, 0);
  p.image = canvas; p.ink = ink;
  return canvas;
}
