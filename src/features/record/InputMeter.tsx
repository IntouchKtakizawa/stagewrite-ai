import { useEffect, useRef } from 'react';
import { clearClip, inputLevel, useRecording } from '../../app/recording';
import { useStudio } from '../../app/studio';
import { plainName } from '../../audio/record/delays';
import { db } from '../../audio/record/input';
import './record.css';

const FLOOR = -60;
const TOO_LOUD = { device: 'Too loud at the microphone or interface. Turn it down there', gain: 'Too loud because of the gain. Turn the gain down' };

/** Level of an armed track before it is recorded. The red light stays on until it is clicked. */
export function InputMeter({ trackId, name }: { trackId: string; name?: string }) {
  const bar = useRef<HTMLElement>(null), light = useRef<HTMLButtonElement>(null);
  const live = useRecording((s) => s.status === 'ready' || s.status === 'recording');
  useEffect(() => {
    if (!live) return;
    let raf = 0, was: string | null = '';
    const draw = () => {
      const { level, clipped } = inputLevel(trackId), b = light.current;
      if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, Math.max(0, 1 - db(level) / FLOOR))})`;
      if (b && clipped !== was) {
        was = clipped;
        b.toggleAttribute('data-on', !!clipped);
        const about = clipped ? `${TOO_LOUD[clipped]}. Click to clear` : 'Lights up when the input is too loud';
        b.title = about;
        b.setAttribute('aria-label', `${name ? `${name}: ` : ''}${clipped ? about : 'Clear the clip light'}`);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [live, trackId, name]);
  return (
    <span className="in-meter">
      <span className="in-meter-bar" aria-hidden><i ref={bar} /></span>
      <button type="button" ref={light} className="in-clip" aria-label="Clear the clip light" onClick={clearClip} />
    </span>
  );
}

/** The edge of the header of an armed track, in place of the level of its channel. */
export function InputEdge({ trackId }: { trackId: string }) {
  const edge = useRef<HTMLElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => { if (edge.current) edge.current.style.transform = `scaleY(${Math.min(1, Math.max(0, 1 - db(inputLevel(trackId).level) / FLOOR)).toFixed(2)})`; raf = requestAnimationFrame(draw); };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [trackId]);
  return <i className="arr-head-input" ref={edge} aria-hidden />;
}

/** Beside the transport while a track is armed: which device is listening, and how loud it is. */
export function ArmedInput() {
  const { openDialog, project: p } = useStudio();
  const arms = useRecording((s) => s.arms), got = useRecording((s) => s.got), silent = useRecording((s) => s.silent);
  if (!arms.length || !got) return null;
  const device = plainName(got.name) || 'Input';
  return (
    <div className="in-armed" role="group" aria-label="Recording input">
      <button type="button" className="btn in-device" title="Change the input, its level and how it is heard" aria-label={`Recording input: ${device}`} onClick={() => openDialog('recording')}>{silent ? 'Input is silent' : device}</button>
      <span className="in-levels">{arms.map((a) => <InputMeter key={a.id} trackId={a.id} name={p.tracks.find((t) => t.id === a.id)?.name} />)}</span>
    </div>
  );
}
