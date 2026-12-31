import { useEffect, useRef } from 'react';
import { drawWave, type Wave } from '../audio/clips/drawWave';

interface Props {
  wave: Wave;
  /** The part in view, as shares of the sound. */
  from?: number;
  to?: number;
  /** A colour, or the name of a token such as `--accent`. The colour of the text when left out. */
  colour?: string;
  split?: boolean;
  gain?: number;
  className?: string;
  /** Draw on top of the wave, in CSS pixels. `token` reads a colour of the theme. */
  over?: (ctx: CanvasRenderingContext2D, width: number, height: number, token: (name: string) => string) => void;
}

/** The waveform of a sound, as large as its box. What it means is for the element around it to say, so it is hidden from screen readers. */
export function Waveform({ wave, from = 0, to = 1, colour, split, gain, className = '', over }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const draw = useRef<() => void>(() => {});
  useEffect(() => {
    const el = ref.current!;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const width = el.clientWidth, height = el.clientHeight, dpr = devicePixelRatio || 1;
      if (!width || !height) return;
      const w = Math.round(width * dpr), h = Math.round(height * dpr);
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
      const ctx = el.getContext('2d');
      if (!ctx) return;
      const style = getComputedStyle(el), token = (name: string) => style.getPropertyValue(name).trim() || style.color;
      ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
      ctx.clearRect(0, 0, width, height);
      drawWave(ctx, wave, { from, to, width, height, split, gain, colour: !colour ? style.color : colour.startsWith('--') ? token(colour) : colour });
      over?.(ctx, width, height, token);
    };
    draw.current = () => { if (!frame) frame = requestAnimationFrame(paint); };
    draw.current();
    return () => cancelAnimationFrame(frame);
  }, [wave, from, to, colour, split, gain, over]);
  useEffect(() => {
    const again = () => draw.current();
    const size = new ResizeObserver(again), theme = new MutationObserver(again);
    size.observe(ref.current!);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    // Moving the window to another screen changes how many pixels there are in one.
    addEventListener('resize', again);
    return () => { size.disconnect(); theme.disconnect(); removeEventListener('resize', again); };
  }, []);
  return <canvas ref={ref} className={`waveform ${className}`} aria-hidden style={{ display: 'block', width: '100%', height: '100%' }} />;
}
