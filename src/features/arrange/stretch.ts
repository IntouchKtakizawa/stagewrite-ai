// Copying, pasting and clearing a stretch of an automation line, for the menus and the keys of the timeline.
import { engine } from '../../audio/engine';
import type { MenuItem } from '../../components/Menu';
import { clearStretch, copyStretch, pasteStretch, type Stretch } from '../../state/automate';
import { laneOf } from '../../state/mixer';
import type { ProjectApi } from '../../state/project';
import { heightOf, valueAt } from './automation';

/** Kept until the page is closed, so that it can go to another control, track or song. */
let copied: Stretch | null = null;
export interface Range { start: number; end: number; /** How the menus call it. */ name: string }
type Api = Pick<ProjectApi, 'current' | 'update'>;

export function copyRange(api: Api, channel: string, target: string, r: Range | null): boolean {
  const l = laneOf(api.current(), channel, target), next = l && r && copyStretch(l, r.start, r.end, (v) => heightOf(target, v));
  if (next) copied = next;
  return !!next;
}
export const clearRange = (api: Api, channel: string, target: string, r: Range | null) => { if (r) api.update((p) => { const l = laneOf(p, channel, target); return l ? clearStretch(p, l.id, r.start, r.end) : p; }); };
export const pasteRange = (api: Api, channel: string, target: string) => { const s = copied, at = engine.tick; if (s) api.update((p) => pasteStretch(p, channel, target, at, s, (h) => valueAt(target, h))); };

export function stretchItems(api: Api, channel: string, target: string, r: Range | null): MenuItem[] {
  const none = !laneOf(api.current(), channel, target)?.points.length, why = none ? 'nothing is drawn yet' : 'set a loop on the timeline first', off = none || !r, name = r?.name ?? 'the loop';
  return [
    { id: 'copy', label: `Copy ${name}`, rule: true, disabled: off, why, run: () => { copyRange(api, channel, target, r); } },
    { id: 'cut', label: `Cut ${name}`, disabled: off, why, run: () => { if (copyRange(api, channel, target, r)) clearRange(api, channel, target, r); } },
    { id: 'paste', label: 'Paste at the playhead', disabled: !copied, why: 'nothing is copied yet', run: () => pasteRange(api, channel, target) },
    { id: 'clear', label: `Clear ${name}`, disabled: off, why, run: () => clearRange(api, channel, target, r) },
  ];
}
