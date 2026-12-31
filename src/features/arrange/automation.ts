// What automation can move, and how a value is written and drawn.
import { laneValue } from '../../audio/automation';
import { effectOf } from '../../audio/fx/registry';
import { formatParam, fromUnit } from '../../audio/fx/types';
import type { AutomationLane } from '../../state/daw';
import { stripOf } from '../../state/mixer';
import type { Project } from '../../state/project';
import { dbText, gainToPos, posToGain } from '../band/taper';
import type { Span } from './layout';

export interface Target { id: string; name: string; group: string }
/** The impulse response is made anew for these, which cannot be done smoothly while the song plays. What a compressor listens to is set once. */
const FIXED: Record<string, readonly string[]> = { convolution: ['room', 'length'], compressor: ['highcut'] };

export function targetsOf(p: Project, channel: string): Target[] {
  const s = stripOf(p, channel), out: Target[] = [{ id: 'volume', name: 'Volume', group: 'Channel' }];
  if (channel !== 'master') out.push({ id: 'pan', name: 'Pan', group: 'Channel' });
  for (const x of s.sends) out.push({ id: `send:${x.bus}`, name: `Send to ${p.buses.find((b) => b.id === x.bus)?.name ?? 'bus'}`, group: 'Sends' });
  const seen = new Map<string, number>();
  for (const i of s.inserts) {
    const e = effectOf(i.type);
    if (!e) continue;
    const n = (seen.get(i.type) ?? 0) + 1;
    seen.set(i.type, n);
    for (const d of e.params) if (!d.hidden && !FIXED[i.type]?.includes(d.id)) out.push({ id: `fx:${i.id}:${d.id}`, name: d.name, group: n > 1 ? `${e.name} ${n}` : e.name });
  }
  return out;
}
/** The line shown first: one that is in use, or the volume. */
export const firstTarget = (p: Project, channel: string) => p.automation.find((l) => l.channel === channel && l.points.length > 1)?.target ?? p.automation.find((l) => l.channel === channel)?.target ?? 'volume';

const isLevel = (target: string) => target === 'volume' || target.startsWith('send:');
/** Height of a value in the lane, 0..1 from the bottom. Levels are drawn as a fader moves. */
export const heightOf = (target: string, value: number) => (isLevel(target) ? gainToPos(value) : value);
export const valueAt = (target: string, height: number) => { const h = Math.min(1, Math.max(0, height)); return isLevel(target) ? posToGain(h) : h; };

export function valueText(p: Project, channel: string, target: string, value: number): string {
  if (isLevel(target)) return dbText(value);
  if (target === 'pan') { const v = Math.round(value * 200 - 100); return v ? `${Math.abs(v)} ${v < 0 ? 'left' : 'right'}` : 'Centre'; }
  const [, id, param] = target.split(':'), d = effectOf(stripOf(p, channel).inserts.find((i) => i.id === id)?.type ?? '')?.params.find((x) => x.id === param);
  return d ? formatParam(d, fromUnit(d, value)) : `${Math.round(value * 100)}%`;
}

/** The line as an SVG path over the part in view, in pixels. Straight parts take two points and bent ones as many as are needed. */
export function linePath(l: Pick<AutomationLane, 'points'>, target: string, ppt: number, span: Span, height: number, pad: number): string {
  const y = (v: number) => (pad + (1 - heightOf(target, v)) * (height - 2 * pad)).toFixed(1), x = (t: number) => (t * ppt).toFixed(1);
  if (!l.points.length) return '';
  let d = `M${x(span.start)} ${y(laneValue(l, span.start))}`;
  l.points.forEach((a, i) => {
    if (a.tick >= span.start && a.tick <= span.end) d += `${i && l.points[i - 1].curve === 'hold' ? `H${x(a.tick)}V` : `L${x(a.tick)} `}${y(a.value)}`;
    const b = l.points[i + 1];
    if (!b || a.curve === 'hold' || a.value === b.value || b.tick < span.start || a.tick > span.end || (a.curve === 'linear' && !isLevel(target))) return;
    const from = Math.max(a.tick, span.start), to = Math.min(b.tick, span.end), n = Math.min(200, Math.ceil(((to - from) * ppt) / 5));
    for (let k = 1; k < n; k++) { const t = from + ((to - from) * k) / n; d += `L${x(t)} ${y(laneValue(l, t))}`; }
  });
  const last = l.points[l.points.length - 1];
  return `${d}${last.tick < span.end ? `H${x(span.end)}` : `L${x(span.end)} ${y(laneValue(l, span.end))}`}`;
}
