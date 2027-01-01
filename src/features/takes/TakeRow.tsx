import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type SyntheticEvent } from 'react';
import { useAudition } from '../../app/audition';
import { useStudio } from '../../app/studio';
import type { TempoMap } from '../../music/tempo';
import type { AudioClip } from '../../state/daw';
import { readComp, takeNumber, type Part } from '../../state/takes';
import { audioFile, useAudioFiles, type AudioFile } from '../arrange/useAudioFiles';
import { clipWave } from '../arrange/wave';
import type { Span } from '../arrange/layout';
import { takesIn } from './rows';
import type { Takes } from './useTakes';
import './takes.css';

/** How close to a joint that is there already a swipe sticks to it, in pixels. */
const STICK = 7;

interface TakeProps { clip: AudioClip; name: string; file: AudioFile; tempo: TempoMap; ppt: number; span: Span; parts: readonly Part[]; joints: readonly number[]; takes: Takes }

/** One take: a tap hears it from there, a swipe chooses the part that was swiped. */
function Take({ clip: c, name, file, tempo, ppt, span, parts, joints, takes }: TakeProps) {
  const left = c.start * ppt, end = tempo.after(c.start, c.length), width = Math.max(3, (end - c.start) * ppt);
  const from = Math.max(0, Math.floor(span.start * ppt - left)), to = Math.min(Math.ceil(width), Math.ceil(span.end * ppt - left));
  const path = useMemo(() => (file.peaks && file.info ? clipWave(c, file.peaks, file.info.seconds, tempo, ppt, from, to) : ''), [c, file, ppt, tempo, from, to]);
  const press = useRef<{ x: number; tick: number; pointer: number } | null>(null);
  const [swipe, setSwipe] = useState<Span | null>(null);
  const heard = useAudition((a) => a?.key === `take:${c.id}`);
  const swiping = swipe !== null;
  useEffect(() => {
    if (!swiping) return;
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); press.current = null; setSwipe(null); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [swiping]);

  const stop = (e: SyntheticEvent) => e.stopPropagation();
  const tickAt = (e: PointerEvent) => c.start + (e.clientX - e.currentTarget.getBoundingClientRect().left) / ppt;
  const stick = (tick: number) => {
    const near = [c.start, end, ...joints].reduce((best, j) => (Math.abs(j - tick) < Math.abs(best - tick) ? j : best), Infinity);
    return Math.min(end, Math.max(c.start, Math.abs(near - tick) * ppt <= STICK ? near : tick));
  };
  const onDown = (e: PointerEvent) => { e.stopPropagation(); if (!e.button) press.current = { x: e.clientX, tick: tickAt(e), pointer: e.pointerId }; };
  const onMove = (e: PointerEvent) => {
    const g = press.current;
    if (!g) return;
    e.stopPropagation();
    if (!e.buttons) { press.current = null; setSwipe(null); return; }
    if (!swipe && Math.abs(e.clientX - g.x) < 5) return;
    if (!swipe) e.currentTarget.setPointerCapture(g.pointer);
    const a = stick(g.tick), b = stick(tickAt(e));
    setSwipe({ start: Math.min(a, b), end: Math.max(a, b) });
  };
  const onUp = (e: PointerEvent) => {
    e.stopPropagation();
    const g = press.current;
    press.current = null;
    if (!g) return;
    if (swipe) { setSwipe(null); takes.part(c.id, swipe.start, swipe.end); } else void takes.listen(c.id, g.tick);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault(); e.stopPropagation();
    void takes.listen(c.id);
  };
  const mark = (a: number, b: number, kind: string, key?: string) => <i key={key} className={kind} style={{ left: (a - c.start) * ppt, width: Math.max(1, (b - a) * ppt) }} />;
  return (
    <div role="gridcell" tabIndex={0} className={`take-clip ${file.state === 'missing' ? 'missing' : ''} ${heard ? 'heard' : ''}`} data-take={c.id} style={{ left, width } as CSSProperties} title="Click to listen, drag across a part to use it"
      aria-label={`${name}, ${c.length.toFixed(1)} seconds, ${parts.length ? `used in ${parts.length} ${parts.length === 1 ? 'part' : 'parts'}` : 'not used'}${file.state === 'missing' ? ', file missing' : ''}. Enter listens`}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { press.current = null; setSwipe(null); }} onClick={stop} onDoubleClick={stop} onContextMenu={stop} onKeyDown={onKey}>
      {parts.map((q) => mark(q.start, q.end, 'take-part', `${q.start}`))}
      {path && <svg viewBox={`0 0 ${width} 100`} preserveAspectRatio="none" aria-hidden><path d={path} /></svg>}
      {swipe && mark(swipe.start, swipe.end, 'take-swipe')}
    </div>
  );
}

/** The takes of one number on a track, with what is used of them marked. */
export function TakeRow({ trackId, number, clips, tempo, ppt, span, takes }: { trackId: string; number: number; clips: readonly AudioClip[]; tempo: TempoMap; ppt: number; span: Span; takes: Takes }) {
  const { project: p } = useStudio();
  // While something is dragged on the timeline, the takes show it too.
  const { mine, comps } = useMemo(() => {
    const song = { ...p, clips: clips as AudioClip[] }, all = takesIn(song, trackId, number);
    return { mine: all, comps: new Map(all.map((c) => [c.id, readComp(song, c.takes!)])) };
  }, [p, clips, trackId, number]);
  const seen = mine.filter((c) => c.start < span.end && tempo.after(c.start, c.length) > span.start);
  useAudioFiles(seen.map((c) => c.asset));
  return seen.map((c) => {
    const { parts, lanes } = comps.get(c.id)!, own = takeNumber(lanes, c);
    return <Take key={c.id} clip={c} name={`Take ${number}`} file={audioFile(c.asset)} tempo={tempo} ppt={ppt} span={span} parts={parts.filter((q) => q.take === own && !q.from.mute)} joints={parts.flatMap((q) => [q.start, q.end])} takes={takes} />;
  });
}
