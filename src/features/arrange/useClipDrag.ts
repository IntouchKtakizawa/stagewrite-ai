import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { setUi, useStudio, useUi } from '../../app/studio';
import { shapedSeconds } from '../../audio/clips/buffers';
import { tempoOf } from '../../music/tempo';
import { clipEnd, duplicateClips, moveClips, updateClips } from '../../state/clips';
import type { Project } from '../../state/project';
import { dragEnd, dragStart } from '../../state/takes';
import type { Channel } from '../band/channels';
import type { Grip } from './ClipRow';
import { snapTick, type Grid } from './layout';
import { audioFile } from './useAudioFiles';

interface Gesture { id: string; ids: string[]; grip: Grip; x: number; y: number; pointer: number; moved: boolean; copy: boolean; only: boolean }
type Change = (p: Project) => Project;

/**
 * Moving, trimming and fading clips with the pointer. While the pointer is down the song itself is left
 * alone: the timeline draws a preview, and letting go makes one change that one undo takes back.
 */
export function useClipDrag(channels: readonly Channel[], rowH: number, ppt: number, grid: Grid, edges: readonly number[]) {
  const { api, project: p } = useStudio();
  const selected = useUi((s) => s.clipIds);
  const gesture = useRef<Gesture | null>(null);
  const [change, setChange] = useState<{ run: Change } | null>(null);
  const preview = useMemo(() => (change ? change.run(p) : p), [change, p]);

  const cancel = () => { gesture.current = null; setChange(null); };
  const dragging = change !== null;
  useEffect(() => {
    if (!dragging) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [dragging]);

  /** Returns true when the press was on a clip and the lanes should leave it alone. */
  const onPointerDown = (e: PointerEvent): boolean => {
    const t = e.target as HTMLElement, el = t.closest<HTMLElement>('[data-clip]');
    if (!el || e.button) return false;
    const id = el.dataset.clip!, clip = p.clips.find((c) => c.id === id), grip = (t.closest<HTMLElement>('[data-grip]')?.dataset.grip ?? 'body') as Grip;
    if (!clip || grip === 'takes') return !!clip;
    const add = e.shiftKey || e.metaKey || e.ctrlKey;
    const next = add ? new Set(selected) : selected.has(id) ? selected : new Set([id]);
    if (add) { if (next.has(id)) (next as Set<string>).delete(id); else (next as Set<string>).add(id); }
    setUi({ trackId: clip.trackId, clipIds: next });
    if (!next.has(id)) return true;
    gesture.current = { id, ids: grip === 'body' ? [...next] : [id], grip, x: e.clientX, y: e.clientY, pointer: e.pointerId, moved: false, copy: e.altKey, only: !add && next.size > 1 };
    return true;
  };

  const onPointerMove = (e: PointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    if (!e.buttons) { cancel(); return; }
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      g.moved = true;
      (e.currentTarget as Element).setPointerCapture(g.pointer);
    }
    const c = p.clips.find((x) => x.id === g.id);
    if (!c) { cancel(); return; }
    const free = e.metaKey || e.ctrlKey, tempo = tempoOf(p);
    // Clips stick to the grid, to sections and to each other's edges. Holding Cmd or Ctrl lets go of them.
    const near = free ? [] : [...edges, ...p.clips.filter((x) => !g.ids.includes(x.id)).flatMap((x) => [x.start, Math.round(clipEnd(p, x))])];
    const snap = (tick: number) => (free ? Math.max(0, Math.round(tick)) : snapTick(tick, grid, near, Infinity));
    const d = dx / ppt;
    let run: Change;
    if (g.grip === 'body') {
      const by = snap(c.start + d) - c.start;
      const rows = Math.round(dy / rowH), from = channels.findIndex((x) => x.id === c.trackId), target = channels[from + rows];
      const sameTrack = g.ids.every((id) => p.clips.find((x) => x.id === id)?.trackId === c.trackId);
      const to = rows && sameTrack && target?.kind === 'audio' ? target.id : undefined;
      // A copy of a take goes alone, so there it is the copy that moves and the takes that stay.
      const alone = p.clips.some((x) => x.takes && g.ids.includes(x.id));
      run = (x) => { const r = g.copy ? duplicateClips(x, g.ids, 0) : null; return moveClips(r?.project ?? x, r && alone ? r.ids : g.ids, by, to); };
    } else if (g.grip === 'start') { const at = snap(c.start + d); run = (x) => dragStart(x, g.id, at); }
    else if (g.grip === 'end') {
      const at = snap(clipEnd(p, c) + d), info = audioFile(c.asset).info, max = info ? shapedSeconds(info.seconds, c) : c.offset + c.length;
      run = (x) => dragEnd(x, g.id, at, max);
    } else if (g.grip === 'fadeIn') { const s = Math.max(0, tempo.between(c.start, tempo.after(c.start, c.fadeIn) + d)); run = (x) => updateClips(x, [g.id], { fadeIn: Math.min(s, c.length - c.fadeOut) }); }
    else { const s = Math.max(0, tempo.between(tempo.after(c.start, c.length - c.fadeOut) + d, clipEnd(p, c))); run = (x) => updateClips(x, [g.id], { fadeOut: Math.min(s, c.length - c.fadeIn) }); }
    setChange({ run });
  };

  const onPointerUp = () => {
    const g = gesture.current;
    // A click without a drag on one of several selected clips chooses that one.
    if (g && !g.moved && g.only) setUi({ clipIds: new Set([g.id]) });
    if (g?.moved && change) { api.update(change.run); const track = change.run(p).clips.find((c) => c.id === g.id)?.trackId; if (track) setUi({ trackId: track }); }
    gesture.current = null;
    setChange(null);
    return !!g?.moved;
  };
  return { clips: preview.clips, dragging, onPointerDown, onPointerMove, onPointerUp, cancel };
}
