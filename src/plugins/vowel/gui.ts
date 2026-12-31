// The plugin's own window: a pad with the vowels from left to right and the size of the throat upwards.
import type { WamNode } from '@webaudiomodules/api';
import { VOWEL_PARAMS, VOWELS } from './params';

const W = 300, H = 120, NS = 'http://www.w3.org/2000/svg';
const make = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>, parent: Element) => { const el = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v)); parent.append(el); return el; };
const range = (id: string) => VOWEL_PARAMS.find((d) => d.id === id)!;

export function createPad(node: WamNode): { element: HTMLElement; close: () => void } {
  const vowel = range('vowel'), size = range('size'), pad = document.createElement('div'), now = { vowel: vowel.def, size: size.def };
  pad.tabIndex = 0;
  pad.setAttribute('role', 'slider');
  pad.setAttribute('aria-label', 'Vowel. Up and down change the size of the throat');
  pad.setAttribute('aria-valuemin', String(vowel.min)); pad.setAttribute('aria-valuemax', String(vowel.max));
  pad.dataset.ownsArrows = '';
  pad.style.cssText = 'touch-action:none;cursor:crosshair;border-radius:6px;user-select:none;-webkit-user-select:none';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('aria-hidden', 'true'); svg.style.cssText = 'display:block;width:100%';
  pad.append(svg);
  make('rect', { x: 0.5, y: 0.5, width: W - 1, height: H - 1, rx: 6, fill: 'none', stroke: 'currentColor', 'stroke-opacity': 0.45 }, svg);
  const x = (v: number) => 24 + ((v - vowel.min) / (vowel.max - vowel.min)) * (W - 48), y = (v: number) => H - 12 - ((v - size.min) / (size.max - size.min)) * (H - 24);
  VOWELS.forEach((name, i) => {
    make('line', { x1: x(i), x2: x(i), y1: 26, y2: H - 8, stroke: 'currentColor', 'stroke-opacity': 0.18 }, svg);
    make('text', { x: x(i), y: 19, 'text-anchor': 'middle', fill: 'currentColor', 'font-size': 13, 'font-weight': 600 }, svg).textContent = name;
  });
  const dot = make('circle', { r: 7, fill: 'currentColor' }, svg);
  const draw = () => {
    dot.setAttribute('cx', String(x(now.vowel))); dot.setAttribute('cy', String(y(now.size)));
    pad.setAttribute('aria-valuenow', now.vowel.toFixed(2)); pad.setAttribute('aria-valuetext', `${VOWELS[Math.round(now.vowel)]}, throat ${Math.round(now.size)}%`);
  };
  const set = (v: number, s: number) => {
    now.vowel = Math.min(vowel.max, Math.max(vowel.min, v)); now.size = Math.min(size.max, Math.max(size.min, s));
    draw();
    void node.setParameterValues({ vowel: { id: 'vowel', value: now.vowel, normalized: false }, size: { id: 'size', value: now.size, normalized: false } });
  };
  let held = false;
  const follow = (e: PointerEvent) => {
    const r = pad.getBoundingClientRect(), px = ((e.clientX - r.left) / r.width) * W, py = ((e.clientY - r.top) / r.height) * H;
    set(vowel.min + ((px - 24) / (W - 48)) * (vowel.max - vowel.min), size.min + ((H - 12 - py) / (H - 24)) * (size.max - size.min));
  };
  pad.addEventListener('pointerdown', (e) => { if (e.button) return; held = true; pad.setPointerCapture(e.pointerId); follow(e); });
  pad.addEventListener('pointermove', (e) => { if (held) follow(e); });
  for (const end of ['pointerup', 'pointercancel']) pad.addEventListener(end, () => { held = false; });
  pad.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }[e.key];
    if (step) { e.preventDefault(); set(now.vowel + step[0], now.size + step[1]); }
  });
  // Knobs, automation and undo change the values too, so the pad looks at them while it is open.
  const look = async () => {
    const v = await node.getParameterValues(false, 'vowel', 'size');
    if (held || !v.vowel || !v.size || (v.vowel.value === now.vowel && v.size.value === now.size)) return;
    now.vowel = v.vowel.value; now.size = v.size.value; draw();
  };
  draw(); void look();
  const timer = setInterval(() => void look(), 100);
  return { element: pad, close: () => clearInterval(timer) };
}
