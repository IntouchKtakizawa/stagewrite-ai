import { useEffect, useRef } from 'react';
import { getRecording, isArmed, peaksOf, useRecording } from '../../app/recording';
import { getUi } from '../../app/studio';
import { engine } from '../../audio/engine';

/** The recording while it is being made: it grows with the playhead, and starts again with every round of the loop. */
export function LiveClip({ trackId, ppt }: { trackId: string; ppt: number }) {
  const on = useRecording((s) => s.status === 'recording' && isArmed(s, trackId));
  const box = useRef<HTMLDivElement>(null), path = useRef<SVGPathElement>(null);
  useEffect(() => {
    if (!on) return;
    let raf = 0, last = 0;
    // Punched in, only what falls inside the region is kept, so nothing else is drawn as recorded.
    const punch = getRecording().punch ? getUi().loopRegion : null;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 50 || !box.current || !path.current) return;
      last = now;
      const livePeaks = peaksOf(trackId), legs = engine.journey, leg = legs[legs.length - 1], tick = engine.tick;
      if (!leg || !engine.playing || tick <= leg.tick) { box.current.style.width = '0'; return; }
      // A recording that began in the playing song does not begin where the song did.
      const began = livePeaks[0] && livePeaks[0].time > leg.time + 0.1 ? leg.tempo.after(leg.tick, livePeaks[0].time - leg.time) : leg.tick;
      const from = Math.max(began, punch?.start ?? 0), width = Math.max(0, Math.min(tick, punch?.end ?? Infinity) - from) * ppt;
      box.current.style.transform = `translateX(${from * ppt}px)`;
      box.current.style.width = `${width}px`;
      // One column a pixel is all that can be seen, however long the recording gets.
      const columns = new Map<number, number>();
      for (let i = livePeaks.length - 1; i >= 0 && livePeaks[i].time >= leg.time; i--) {
        const x = Math.floor((leg.tempo.after(leg.tick, livePeaks[i].time - leg.time) - from) * ppt);
        if (x >= 0 && x <= width) columns.set(x, Math.max(columns.get(x) ?? 0, livePeaks[i].peak));
      }
      let d = '';
      for (const [x, v] of columns) { const h = Math.max(0.6, Math.min(48, v * 48)); d += `M${x} ${50 - h}V${50 + h}`; }
      path.current.setAttribute('d', d);
      path.current.ownerSVGElement!.setAttribute('viewBox', `0 0 ${Math.max(1, width)} 100`);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [on, ppt, trackId]);
  if (!on) return null;
  return <div className="arr-live" ref={box} role="img" aria-label="Recording"><svg preserveAspectRatio="none" aria-hidden><path ref={path} /></svg></div>;
}
