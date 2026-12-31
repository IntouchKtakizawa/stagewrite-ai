import { useMemo, useRef, useState, type PointerEvent } from 'react';
import { getUi, setUi, useStudio, useUi } from '../../app/studio';
import { shapedSeconds } from '../../audio/clips/buffers';
import { tempoOf } from '../../music/tempo';
import { STEP_TICKS } from '../../music/timing';
import { clipEnd, slipClips, updateClips, withTakes } from '../../state/clips';
import type { Project } from '../../state/project';
import { canHold, crossOverlaps, duplicateRegions, moveRegions, regionsOf } from '../../state/regions';
import { dragEnd, dragStart } from '../../state/takes';
import type { Channel } from '../band/channels';
import type { Grip } from './ClipRow';
import { snapTick, type Grid } from './layout';
import { chooseRegions, chosenRegions } from './dragSelect';
import { landing, sticks } from './snap';
import { audioFile } from './useAudioFiles';
import { useArrange } from './view';

interface Gesture {
  id: string; ids: ReadonlySet<string>; grip: Grip; x: number; y: number; pointer: number; moved: boolean; copy: boolean; slip: boolean;
  /** What a press that goes nowhere does: leave only this one chosen, or let go of it. */
  click: 'only' | 'drop' | null;
}
interface Box { x0: number; y0: number; x1: number; y1: number }
interface Marquee extends Box { pointer: number; cx: number; cy: number; moved: boolean; /** Chosen before, when Shift or Cmd adds to it. */ base: ReadonlySet<string>; was: ReadonlySet<string> }
/** `ids` are copies that were made, which are chosen afterwards. */
type Change = (p: Project) => { project: Project; ids?: string[] };

/** How much sound a clip has after stretching. A file that is not here gives what is used of it. */
export const soundOf = (c: Project['clips'][number]) => { const info = audioFile(c.asset).info; return info ? shapedSeconds(info.seconds, c) : c.offset + (c.loopLength || c.length); };

/**
 * Moving, trimming, slipping and fading regions with the pointer, and choosing them with a rectangle. While the pointer
 * is down the song itself is left alone: the timeline draws a preview, and letting go makes one change that one undo takes back.
 * `still` is set while something else is edited here, such as automation.
 */
export function useClipDrag(channels: readonly Channel[], rowH: number, ppt: number, grid: Grid, edges: readonly number[], still = false) {
  const { api, project: p } = useStudio();
  const clipIds = useUi((s) => s.clipIds), blockIds = useUi((s) => s.blockIds), selected = useMemo(() => new Set([...clipIds, ...blockIds]), [clipIds, blockIds]);
  const { tool, relative, cross, snap: choice } = useArrange();
  const gesture = useRef<Gesture | null>(null), marquee = useRef<Marquee | null>(null);
  /** Taken back halfway: letting go of the pointer afterwards is not a click. */
  const escaped = useRef(false);
  const [change, setChange] = useState<{ run: Change; note: string; at: string } | null>(null), [box, setBox] = useState<Box | null>(null);
  const preview = useMemo(() => (change ? change.run(p).project : p), [change, p]);

  /** Escape comes here too, as a pointer that was cancelled. */
  const cancel = () => {
    if (gesture.current?.moved || marquee.current?.moved) escaped.current = true;
    if (marquee.current?.moved) chooseRegions(p, marquee.current.was);
    gesture.current = null; marquee.current = null; setChange(null); setBox(null);
  };
  const dragging = change !== null || box !== null;

  /** Returns true when the press was on a region and the lanes should leave it alone. */
  const onPointerDown = (e: PointerEvent): boolean => {
    escaped.current = false;
    const t = e.target as HTMLElement, el = t.closest<HTMLElement>('[data-clip], [data-block]');
    if (e.button || still) return !!el;
    const id = el?.dataset.clip ?? el?.dataset.block, grip = (t.closest<HTMLElement>('[data-grip]')?.dataset.grip ?? 'body') as Grip;
    const region = id === undefined ? undefined : regionsOf(p).find((r) => r.id === id), add = (e.shiftKey && !e.altKey) || e.metaKey || e.ctrlKey;
    if (!region || (tool === 'select' && grip !== 'takes')) {
      // A finger scrolls, unless it was asked to choose.
      if ((e.pointerType === 'touch' && tool !== 'select') || t.closest('button')) return false;
      const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, was = chosenRegions();
      marquee.current = { x0: x, y0: y, x1: x, y1: y, pointer: e.pointerId, cx: e.clientX, cy: e.clientY, moved: false, base: add || e.pointerType === 'touch' ? was : new Set(), was };
      // Choosing with a finger adds and takes away, one tap at a time.
      if (region) gesture.current = { id: region.id, ids: new Set(), grip, x: e.clientX, y: e.clientY, pointer: e.pointerId, moved: false, copy: false, slip: false, click: !(add || e.pointerType === 'touch') ? 'only' : selected.has(region.id) ? 'drop' : null };
      if (region && !selected.has(region.id)) { chooseRegions(p, [...(add || e.pointerType === 'touch' ? selected : []), region.id]); setUi({ trackId: region.trackId }); }
      return !!region;
    }
    if (grip === 'takes') return true;
    const had = selected.has(region.id), next = had ? selected : new Set(add ? [...selected, region.id] : [region.id]);
    if (!had) chooseRegions(p, next);
    if (getUi().trackId !== region.trackId) setUi({ trackId: region.trackId });
    gesture.current = { id: region.id, ids: next, grip, x: e.clientX, y: e.clientY, pointer: e.pointerId, moved: false, copy: e.altKey && !e.shiftKey, slip: tool === 'slip' || (e.altKey && e.shiftKey), click: had && add ? 'drop' : next.size > 1 && !add ? 'only' : null };
    return true;
  };

  const drawBox = (e: PointerEvent, m: Marquee) => {
    if (!m.moved) {
      if (Math.hypot(e.clientX - m.cx, e.clientY - m.cy) < 5) return;
      m.moved = true; gesture.current = null;
      (e.currentTarget as Element).setPointerCapture(m.pointer);
    }
    const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    m.x1 = x; m.y1 = y;
    const [left, right] = [Math.min(m.x0, x) / ppt, Math.max(m.x0, x) / ppt], [top, bottom] = [Math.min(m.y0, y) / rowH, Math.max(m.y0, y) / rowH];
    // Rows of takes count as their track, whose own row is the first.
    const row = new Map(channels.map((c, i): [string, number] => [c.id, i]).reverse());
    const hit = regionsOf(p).filter((g) => { const i = row.get(g.trackId); return i !== undefined && i < bottom && i + 1 > top && g.start < right && g.end > left; });
    chooseRegions(p, [...m.base, ...hit.map((g) => g.id)]);
    setBox({ x0: m.x0, y0: m.y0, x1: x, y1: y });
  };

  const onPointerMove = (e: PointerEvent) => {
    if ((gesture.current || marquee.current) && !e.buttons) { cancel(); return; }
    if (marquee.current) { drawBox(e, marquee.current); return; }
    const g = gesture.current;
    if (!g) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      g.moved = true;
      (e.currentTarget as Element).setPointerCapture(g.pointer);
    }
    const all = regionsOf(p), mine = all.filter((x) => g.ids.has(x.id)), region = mine.find((x) => x.id === g.id), c = p.clips.find((x) => x.id === g.id);
    if (!region) { cancel(); return; }
    const free = e.metaKey || e.ctrlKey, tempo = tempoOf(p), d = dx / ppt;
    // Regions stick to the grid, to sections and to the edges of others, but not of their own passage, which moves with them. Holding Cmd or Ctrl lets go of them.
    const own = new Set([...g.ids, ...withTakes(p, g.ids)]), near = free || !sticks(choice) ? [] : [...edges, ...all.filter((x) => !own.has(x.id)).flatMap((x) => [x.start, Math.round(x.end)])];
    const snap = (tick: number) => (free ? Math.max(0, Math.round(tick)) : snapTick(tick, grid, near, Infinity));
    const settle = (q: Project) => ({ project: cross ? crossOverlaps(p, q) : q });
    // What is done to the edge of one is done to all that are chosen.
    const each = (x: Project, fn: (x: Project, id: string) => Project) => [...g.ids].filter((id) => x.clips.some((y) => y.id === id)).reduce(fn, x), was = (id: string) => p.clips.find((x) => x.id === id)!;
    const secs = (s: number) => `${s.toFixed(2)} s`;
    if (g.grip === 'body' && g.slip) {
      if (!c) return;
      // The same way as the pointer: to the right, the sound comes later.
      const by = Math.sign(d) * tempo.between(c.start, c.start + Math.abs(d));
      setChange({ run: (x) => ({ project: slipClips(x, g.ids, by, soundOf) }), note: `Sound ${by < 0 ? 'earlier' : 'later'} by ${secs(Math.abs(slipClips(p, g.ids, by, soundOf).clips.find((x) => x.id === c.id)!.offset - c.offset))}`, at: g.id });
    } else if (g.grip === 'body') {
      const at = free ? Math.max(0, region.kind === 'block' ? Math.round((region.start + d) / STEP_TICKS) * STEP_TICKS : Math.round(region.start + d)) : landing(region.start, d, grid, near, relative);
      const by = at - region.start, rows = Math.round(dy / rowH), to = new Map<string, string>();
      // All go to another track, or none does.
      if (rows) for (const r of mine) { const target = channels[channels.findIndex((x) => x.id === r.trackId) + rows]; if (target && canHold(p.tracks.find((t) => t.id === target.id), r.kind)) to.set(r.trackId, target.id); else { to.clear(); break; } }
      const run: Change = g.copy ? (x) => { if (!by && !to.size) return { project: x }; const made = duplicateRegions(x, g.ids, by, to); return { ...settle(made.project), ids: made.ids }; } : (x) => settle(moveRegions(x, g.ids, by, to));
      setChange({ run, note: '', at: g.id });
    } else if (!c) return;
    else if (g.grip === 'start') { const by = snap(c.start + d) - c.start; setChange({ run: (x) => settle(each(x, (y, id) => dragStart(y, id, was(id).start + by))), note: '', at: g.id }); }
    else if (g.grip === 'end') { const end = clipEnd(p, c), by = snap(end + d) - end; setChange({ run: (x) => settle(each(x, (y, id) => dragEnd(y, id, clipEnd(p, was(id)) + by, soundOf(was(id))))), note: '', at: g.id }); }
    else if (g.grip === 'fadeIn') { const s = Math.min(Math.max(0, tempo.between(c.start, Math.max(c.start, tempo.after(c.start, c.fadeIn) + d))), c.length - c.fadeOut); setChange({ run: (x) => ({ project: each(x, (y, id) => updateClips(y, [id], { fadeIn: Math.min(s, was(id).length - was(id).fadeOut) })) }), note: `Fade in ${secs(s)}`, at: g.id }); }
    else { const end = clipEnd(p, c), s = Math.min(Math.max(0, tempo.between(Math.min(end, tempo.after(c.start, c.length - c.fadeOut) + d), end)), c.length - c.fadeIn); setChange({ run: (x) => ({ project: each(x, (y, id) => updateClips(y, [id], { fadeOut: Math.min(s, was(id).length - was(id).fadeIn) })) }), note: `Fade out ${secs(s)}`, at: g.id }); }
  };

  const onPointerUp = () => {
    const g = gesture.current, m = marquee.current;
    if (g && !g.moved && g.click) chooseRegions(p, g.click === 'only' ? [g.id] : [...selected].filter((id) => id !== g.id));
    if (g?.moved && change) {
      const done = change.run(p);
      api.update((prev) => (prev === p ? done : change.run(prev)).project);
      if (done.ids?.length) chooseRegions(done.project, done.ids);
      const track = [...done.project.clips, ...done.project.blocks].find((x) => x.id === (done.ids?.length ? done.ids[0] : g.id))?.trackId;
      if (track) setUi({ trackId: track });
    }
    gesture.current = null; marquee.current = null;
    setChange(null); setBox(null);
    return !!g?.moved || !!m?.moved || escaped.current;
  };
  return { clips: preview.clips, blocks: preview.blocks, box, note: change?.note ?? '', noteAt: change?.at ?? null, dragging, onPointerDown, onPointerMove, onPointerUp, cancel };
}
