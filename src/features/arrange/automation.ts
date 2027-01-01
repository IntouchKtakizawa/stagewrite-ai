// What automation can move, and how a value is written and drawn.
import { laneValue } from '../../audio/automation';
import { effectOf } from '../../audio/fx/registry';
import { formatParam, fromUnit } from '../../audio/fx/types';
import { movable } from '../../audio/instruments';
import { BLEND, SWITCH, type AutomationLane } from '../../state/daw';
import { hasStrip, stripOf } from '../../state/mixer';
import type { Project } from '../../state/project';
import { dbText, gainToPos, posToGain } from '../band/taper';
import type { Span } from './layout';

export interface Target { id: string; name: string; group: string }
/** The impulse response is made anew for these, which cannot be done smoothly while the song plays. What a compressor listens to is set once. */
const FIXED: Record<string, readonly string[]> = { convolution: ['room', 'length'], compressor: ['highcut'] };

/** An effect with a mix of its own is not offered a second one. */
export const blends = (type: string) => { const e = effectOf(type); return !!e && !e.params.some((d) => d.id === 'mix'); };

export function targetsOf(p: Project, channel: string): Target[] {
  const s = stripOf(p, channel), out: Target[] = [{ id: 'volume', name: 'Volume', group: 'Channel' }];
  if (channel !== 'master') out.push({ id: 'pan', name: 'Pan', group: 'Channel' });
  // A folder has the same button, and it mutes what is inside.
  if (channel !== 'master' && hasStrip(p, channel)) out.push({ id: 'mute', name: 'Mute', group: 'Channel' });
  // Groups of an instrument have knobs of the same name, so the name says which one it is.
  const patch = p.tracks.find((t) => t.id === channel)?.patch, knobs = movable(patch);
  for (const d of knobs) out.push({ id: `inst:${d.id}`, name: knobs.some((x) => x !== d && x.name === d.name) ? `${d.group}, ${d.name}` : d.name, group: `Instrument: ${patch!.name}` });
  for (const x of s.sends) out.push({ id: `send:${x.bus}`, name: `Send to ${p.buses.find((b) => b.id === x.bus)?.name ?? 'bus'}`, group: 'Sends' });
  const seen = new Map<string, number>();
  for (const i of s.inserts) {
    const e = effectOf(i.type);
    if (!e) continue;
    const n = (seen.get(i.type) ?? 0) + 1;
    seen.set(i.type, n);
    const group = n > 1 ? `${e.name} ${n}` : e.name;
    out.push({ id: `fx:${i.id}:${SWITCH}`, name: 'On', group });
    if (blends(i.type)) out.push({ id: `fx:${i.id}:${BLEND}`, name: 'Blend', group });
    for (const d of e.params) if (!d.hidden && !FIXED[i.type]?.includes(d.id)) out.push({ id: `fx:${i.id}:${d.id}`, name: d.name, group });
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
  if (target === 'mute') return value >= 0.5 ? 'Muted' : 'Not muted';
  if (target.startsWith('inst:')) { const d = movable(p.tracks.find((t) => t.id === channel)?.patch).find((x) => x.id === target.slice(5)); return d ? formatParam(d, fromUnit(d, value)) : 'Not in this instrument'; }
  const [, id, param] = target.split(':');
  if (param === BLEND) return `${Math.round(value * 100)}%`;
  if (param === SWITCH) return value >= 0.5 ? 'On' : 'Bypassed';
  const d = effectOf(stripOf(p, channel).inserts.find((i) => i.id === id)?.type ?? '')?.params.find((x) => x.id === param);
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
