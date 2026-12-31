import { useEffect, useRef, type PointerEvent } from 'react';
import { engine } from '../../audio/engine';
import type { FxNode } from '../../audio/fx/host';
import { knowsNoise, NOISE_HZ, NOISE_KEYS } from '../../audio/fx/kernels/denoise';
import { formatParam, type EffectBase, type Params } from '../../audio/fx/types';
import type { Insert } from '../../state/daw';
import { F_HIGH, F_LOW, hzToX, pitchOf, xToHz, type EqShape, type Handle } from './curves';

/**
 * Runs `draw` on every frame while the song plays and for a moment after it, and then sleeps. `node`
 * is looked up each time, because a change to the channel can replace the effect behind the panel.
 */
function useFrames(channel: string, insert: string, draw: (node: FxNode | undefined, time: number) => void) {
  const latest = useRef(draw);
  useEffect(() => { latest.current = draw; });
  useEffect(() => {
    let raf = 0, last = 0;
    const frame = (time: number) => {
      latest.current(engine.effectNode(channel, insert), time);
      if (engine.playing) last = time;
      raf = engine.playing || time - last < 1500 ? requestAnimationFrame(frame) : 0;
    };
    const wake = () => { last = performance.now(); if (!raf) raf = requestAnimationFrame(frame); };
    wake();
    const off = engine.subscribe(() => { if (engine.playing) wake(); });
    return () => { off(); cancelAnimationFrame(raf); };
  }, [channel, insert]);
}

/** The value an effect reports, read every frame. Follows the effect when it is replaced. */
function useMeterValue(channel: string, insert: Insert, show: (value: number, time: number) => void) {
  const seen = useRef<{ node?: FxNode; off?: () => void; value: number }>({ value: 0 });
  useFrames(channel, insert.id, (node, time) => {
    const s = seen.current;
    if (node !== s.node) { s.off?.(); s.node = node; s.value = 0; s.off = node?.watch((v) => { s.value = v; }); }
    show(engine.playing ? s.value : 0, time);
  });
  useEffect(() => { const s = seen.current; return () => { s.off?.(); s.off = undefined; s.node = undefined; }; }, []);
}

// ---------- equaliser ----------

interface Tap { node: AnalyserNode; bins: Float32Array<ArrayBuffer>; from?: FxNode }
/** Take the analyser off the effect. The channel may have done so already, and then the browser throws. */
function release(tap: Tap) {
  try { tap.from?.output.disconnect(tap.node); } catch { /* it was taken off already */ }
  tap.from = undefined;
}

const W = 264, H = 132;
const LINES = [50, 100, 200, 500, 1000, 2000, 5000, 10000];
const short = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : String(hz));

/** The response of an equaliser over a live spectrum of what comes out of it. Each point can be dragged; the wheel changes its width. */
export function EqDisplay({ insert, channel, params: p, shape, selected, onSelect, onPreview, onCommit, held }: {
  insert: Insert; channel: string; params: Params; shape: EqShape; selected?: number; onSelect?: (i: number) => void;
  onPreview: (patch: Record<string, number>) => void; onCommit: (patch: Record<string, number>, key?: string) => void; held: (param: string) => boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null), svg = useRef<SVGSVGElement>(null);
  const drag = useRef<{ i: number; patch: Record<string, number> | null } | null>(null);
  const rate = engine.ctx?.sampleRate ?? 48000, handles = shape.handles(p);
  const y = (db: number) => H / 2 - (db / shape.range) * (H / 2);
  const analyser = useRef<Tap | null>(null);

  useFrames(channel, insert.id, (fx) => {
    const c = canvas.current, ctx = engine.ctx;
    if (!c || !ctx) return;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    if (!fx) return;
    if (analyser.current?.node.context !== ctx) { const node = ctx.createAnalyser(); node.fftSize = 4096; node.smoothingTimeConstant = 0.82; analyser.current = { node, bins: new Float32Array(node.frequencyBinCount) }; }
    const a = analyser.current;
    if (a.from !== fx) { release(a); a.from = fx; }
    // Reordering the channel takes everything off the output, so this is said again. Twice is once.
    fx.output.connect(a.node);
    if (!engine.playing) return;
    a.node.getFloatFrequencyData(a.bins);
    const step = ctx.sampleRate / a.node.fftSize, w = c.width, h = c.height;
    g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w; x += 2) {
      const from = Math.floor(xToHz(x / w) / step), to = Math.max(from + 1, Math.ceil(xToHz((x + 2) / w) / step));
      let top = -140;
      for (let k = from; k < to && k < a.bins.length; k++) top = Math.max(top, a.bins[k]);
      // Tilted by 3 dB an octave, so music that sounds even looks even.
      const db = top + 3 * Math.log2(xToHz(x / w) / 1000);
      g.lineTo(x, h - Math.min(1, Math.max(0, (db + 90) / 84)) * h);
    }
    g.lineTo(w, h); g.closePath();
    g.fillStyle = getComputedStyle(c).color; g.fill();
  });
  useEffect(() => () => { if (analyser.current) release(analyser.current); analyser.current = null; }, []);

  const trace = (f: (hz: number) => number) => Array.from({ length: W / 2 + 1 }, (_, k) => { const x = k * 2; return `${k ? 'L' : 'M'}${x} ${y(f(Math.min(rate / 2 - 1, xToHz(x / W)))).toFixed(1)}`; }).join('');
  const path = trace((hz) => shape.response(p, hz, rate));
  const live = useRef<SVGPathElement>(null), drawn = useRef(NaN);
  // Only drawn again when a band has moved. The still curve lies under it while nothing does.
  useMeterValue(channel, insert, (v) => { if (shape.now && v !== drawn.current) { drawn.current = v; live.current?.setAttribute('d', v ? trace((hz) => shape.now!(p, v, hz, rate)) : ''); } });
  const furthest = shape.reach ? trace((hz) => shape.reach!(p, hz, rate)) : '';
  useEffect(() => { drawn.current = NaN; }, [path, furthest]);
  const isOn = (h: Handle) => !h.on || p[h.on] >= 0.5;
  const change = (e: PointerEvent, h: Handle): Record<string, number> => {
    const r = svg.current!.getBoundingClientRect(), patch: Record<string, number> = {};
    if (typeof h.hz === 'string' && !held(h.hz)) patch[h.hz] = Number(xToHz((e.clientX - r.left) / r.width).toPrecision(3));
    if (h.gain && !held(h.gain)) patch[h.gain] = Math.round((0.5 - (e.clientY - r.top) / r.height) * 2 * shape.range * 10) / 10;
    // Taking hold of a band that is off turns it on.
    if (h.on && !isOn(h) && !held(h.on)) patch[h.on] = 1;
    return patch;
  };
  const up = () => { const d = drag.current; drag.current = null; if (d?.patch) onCommit(d.patch); };
  // React listens to the wheel passively; this has to keep the panel from scrolling.
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  useEffect(() => { wheel.current = (e) => { const i = Number((e.target as Element).closest('[data-handle]')?.getAttribute('data-handle') ?? NaN), h = handles[i]; if (!h?.q || held(h.q)) return; e.preventDefault(); onCommit({ [h.q]: Number((p[h.q] * 2 ** (-e.deltaY / 400)).toPrecision(3)) }, `eq-${h.q}`); }; });
  useEffect(() => { const el = svg.current!, on = (e: WheelEvent) => wheel.current(e); el.addEventListener('wheel', on, { passive: false }); return () => el.removeEventListener('wheel', on); }, []);

  return (
    <div className="fx-screen eq-screen">
      <canvas ref={canvas} width={W * 2} height={H * 2} aria-hidden />
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Response of the equaliser. The controls below move the same points.">
        {LINES.map((hz) => <g key={hz}><path className="grid" d={`M${hzToX(hz) * W} 0V${H}`} />{[100, 1000, 10000].includes(hz) && <text x={hzToX(hz) * W + 2} y={H - 3}>{short(hz)}</text>}</g>)}
        {[-12, 0, 12].map((db) => <g key={db}><path className={db ? 'grid' : 'zero'} d={`M0 ${y(db)}H${W}`} />{db !== 0 && <text x={2} y={y(db) - 2}>{db > 0 ? `+${db}` : db}</text>}</g>)}
        <path className="curve-fill" d={`${path}L${W} ${H / 2}L0 ${H / 2}Z`} />
        {furthest && <path className="reach" d={furthest} />}
        <path className={`curve ${shape.now ? 'still' : ''}`} d={path} />
        {shape.now && <path className="curve" ref={live} />}
        {handles.map((h, i) => {
          const cx = Math.min(W - 6, Math.max(6, hzToX(Math.min(F_HIGH, Math.max(F_LOW, typeof h.hz === 'number' ? h.hz : p[h.hz]))) * W)), cy = h.gain ? Math.min(H - 8, Math.max(8, y(p[h.gain]))) : H / 2;
          return (
            <g key={h.label} data-handle={i} className={`handle ${isOn(h) ? '' : 'off'} ${selected === i ? 'selected' : ''}`} transform={`translate(${cx} ${cy})`}
              onPointerDown={(e) => { if (e.button) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { i, patch: null }; onSelect?.(i); }}
              onPointerMove={(e) => { const d = drag.current; if (!d || d.i !== i) return; d.patch = change(e, h); onPreview(d.patch); }}
              onPointerUp={up} onPointerCancel={() => { drag.current = null; onPreview({}); }}
              onDoubleClick={() => { if (h.on) onCommit({ [h.on]: isOn(h) ? 0 : 1 }); else if (h.gain) onCommit({ [h.gain]: 0 }); }}>
              <circle className="hit" r={13} /><circle r={7} /><text textAnchor="middle" dy={h.label.length > 2 ? 2 : 3} className={h.label.length > 2 ? 'long' : undefined}>{h.label}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ---------- dynamics ----------

const SIDE = 120, FLOOR = -60;
/** What goes in, across, against what comes out, upwards. The bar beside it shows how much is being taken off now. */
export function LevelDisplay({ effect, insert, channel, params: p, curve }: { effect: EffectBase; insert: Insert; channel: string; params: Params; curve: (p: Params, db: number) => number }) {
  const threshold = p.threshold ?? p.ceiling - p.gain;
  const at = (db: number) => (1 - db / FLOOR) * SIDE;
  const path = Array.from({ length: 61 }, (_, k) => { const db = FLOOR + k; return `${k ? 'L' : 'M'}${at(db).toFixed(1)} ${(SIDE - at(Math.max(FLOOR, curve(p, db)))).toFixed(1)}`; }).join('');
  return (
    <div className="fx-screen comp-screen">
      <svg viewBox={`0 0 ${SIDE} ${SIDE}`} role="img" aria-label={effect.id === 'compressor' ? `Curve of the compressor: above ${formatParam(effect.params[0], p.threshold)} the level rises ${p.ratio.toFixed(1)} times more slowly` : `Level that comes out for each level that goes in. The ${effect.name.toLowerCase()} works ${effect.id === 'limiter' ? 'above' : 'below'} ${threshold.toFixed(1)} dB`}>
        {[-48, -36, -24, -12].map((db) => <path key={db} className="grid" d={`M${at(db)} 0V${SIDE}M0 ${SIDE - at(db)}H${SIDE}`} />)}
        <path className="same" d={`M0 ${SIDE}L${SIDE} 0`} />
        <path className="threshold" d={`M${at(Math.max(FLOOR, Math.min(0, threshold)))} 0V${SIDE}`} />
        <path className="curve" d={path} />
      </svg>
      <FxMeter effect={effect} insert={insert} channel={channel} />
    </div>
  );
}

/** The reading of an effect as a bar that falls from the top for reductions and rises for everything else. */
export function FxMeter({ effect, insert, channel }: { effect: EffectBase; insert: Insert; channel: string }) {
  const m = effect.meter!, bar = useRef<HTMLDivElement>(null), text = useRef<HTMLOutputElement>(null), held = useRef({ value: 0, wrote: 0, shown: 0 });
  useMeterValue(channel, insert, (v, time) => {
    const h = held.current;
    h.value = Math.abs(v) >= Math.abs(h.value) ? v : h.value + (v - h.value) * 0.15;
    bar.current?.style.setProperty('--at', Math.min(1, Math.max(0, (h.value - m.min) / (m.max - m.min))).toFixed(3));
    // Numbers that change on every frame cannot be read.
    if (time - h.wrote > 120 && text.current) { h.wrote = time; text.current.textContent = `${h.value.toFixed(1)}${m.unit && ` ${m.unit}`}`; }
  });
  return <div className="fx-meter"><span>{m.name}</span><div ref={bar} className="fx-meter-bar" aria-hidden><i /></div><output ref={text} aria-label={m.name}>{`0.0${m.unit && ` ${m.unit}`}`}</output></div>;
}

// ---------- noise ----------

/** The noise that was learned, louder upwards. Drawn 3 dB steeper for each octave, like the spectrum of the equaliser. */
export function NoiseDisplay({ params: p }: { params: Params }) {
  const known = knowsNoise(p), high = 60;
  const y = (i: number) => high - Math.min(1, Math.max(0, (p[NOISE_KEYS[i]] + 3 * Math.log2(NOISE_HZ[i] / 1000) + 140) / 90)) * (high - 4);
  const path = NOISE_HZ.map((hz, i) => `${i ? 'L' : 'M'}${(hzToX(hz) * W).toFixed(1)} ${y(i).toFixed(1)}`).join('');
  return (
    <div className="fx-screen noise-screen">
      <svg viewBox={`0 0 ${W} ${high}`} role="img" aria-label={known ? 'The noise that was learned, from low to high' : 'No noise has been learned yet'}>
        {[100, 1000, 10000].map((hz) => <g key={hz}><path className="grid" d={`M${hzToX(hz) * W} 0V${high}`} /><text x={hzToX(hz) * W + 2} y={8}>{short(hz)}</text></g>)}
        {known ? <path className="curve" d={path} /> : <text className="none" x={W / 2} y={high / 2 + 4} textAnchor="middle">No noise learned yet, so nothing is changed</text>}
      </svg>
    </div>
  );
}

// ---------- pitch ----------

const TRAIL = 160;
/** The note being sung and how it moves, for the pitch correction. */
export function PitchDisplay({ insert, channel }: { insert: Insert; channel: string }) {
  const note = useRef<HTMLElement>(null), cents = useRef<HTMLElement>(null), line = useRef<SVGPathElement>(null), needle = useRef<HTMLElement>(null);
  const trail = useRef<(number | null)[]>([]), wrote = useRef(0);
  useMeterValue(channel, insert, (v, time) => {
    const found = pitchOf(v), list = trail.current;
    if (engine.playing) { list.push(found && found.cents); if (list.length > TRAIL) list.shift(); }
    let pen = false;
    line.current?.setAttribute('d', list.map((c, i) => { if (c === null) { pen = false; return ''; } const at = `${pen ? 'L' : 'M'}${i * (W / TRAIL)} ${30 - c * 0.5}`; pen = true; return at; }).join(''));
    needle.current?.style.setProperty('--at', String((found?.cents ?? 0) / 50));
    if (time - wrote.current < 80) return;
    wrote.current = time;
    if (note.current) note.current.textContent = found?.name ?? '–';
    if (cents.current) cents.current.textContent = found ? `${found.cents > 0 ? '+' : ''}${found.cents} cents` : 'No pitch';
  });
  return (
    <div className="fx-screen pitch-screen">
      <strong ref={note}>–</strong><span ref={cents}>No pitch</span><i ref={needle} aria-hidden />
      <svg viewBox={`0 0 ${W} 60`} preserveAspectRatio="none" aria-hidden><path className="zero" d={`M0 30H${W}`} /><path className="curve" ref={line} /></svg>
    </div>
  );
}
