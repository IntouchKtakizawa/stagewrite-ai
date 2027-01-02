import { useEffect, useRef } from 'react';
import { keyNow } from '../../app/commands';
import { useLayout } from '../../app/layout';
import { arm, finishRecording, isArmed, peaksOf, startRecording, useRecording } from '../../app/recording';
import { useStudio } from '../../app/studio';
import { IconRecord, IconStop } from '../../components/Icons';
import { engine } from '../../audio/engine';
import type { Track } from '../../state/project';
import { useClipActions } from '../arrange/useClipActions';
import { InputMeter } from '../record/InputMeter';
import { VocalPresetButton } from '../mixer/VocalPresets';

/** The most lines a take is drawn with, however long it gets. */
const COLUMNS = 240;

/** A take while it is being made: how long it is, and all of it so far. */
function Take({ trackId }: { trackId: string }) {
  const time = useRef<HTMLSpanElement>(null), path = useRef<SVGPathElement>(null);
  useEffect(() => {
    let raf = 0, last = 0;
    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      if (now - last < 100) return;
      last = now;
      // A round of the loop is a take of its own, and so is what comes after a jump.
      const leg = engine.journey.at(-1), all = peaksOf(trackId), peaks = leg ? all.filter((x) => x.time >= leg.time) : all;
      if (!peaks.length) return;
      const s = peaks[peaks.length - 1].time - peaks[0].time, group = Math.ceil(peaks.length / COLUMNS);
      if (time.current) time.current.textContent = `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
      let d = '';
      for (let i = 0; i < peaks.length; i += group) { const h = Math.max(0.6, Math.min(48, Math.max(...peaks.slice(i, i + group).map((x) => x.peak)) * 48)); d += `M${i / group + 0.5} ${50 - h}V${50 + h}`; }
      path.current?.setAttribute('d', d);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [trackId]);
  return <><span ref={time} className="rec-time mono">0:00</span><svg className="rec-wave" viewBox={`0 0 ${COLUMNS} 100`} preserveAspectRatio="none" aria-hidden><path ref={path} /></svg></>;
}

/** What the audio editor shows for a track that waits for its first recording, and while one is made. */
export function RecordHere({ track }: { track: Track }) {
  const { openDialog } = useStudio(), actions = useClipActions(), phone = useLayout() === 'phone', key = !phone && keyNow('play.record', 'R');
  const status = useRecording((s) => s.status), armed = useRecording((s) => isArmed(s, track.id)), other = useRecording((s) => s.arms.length > 0) && !armed;
  const taking = armed && status === 'recording', busy = status === 'opening' || status === 'saving';
  const record = async () => { if (taking) await finishRecording(); else if (!other || await arm(track.id)) await startRecording(); };
  return (
    <div className="sm-start rec-here">
      <h2>{taking ? `Recording on ${track.name}` : `Ready to record on ${track.name}`}</h2>
      {taking ? <Take trackId={track.id} /> : <p>Press Record{key && ` or ${key}`} and begin. Your browser may ask to use the microphone first.</p>}
      <button type="button" className={`btn rec-go ${taking ? 'on' : ''}`} disabled={busy} onClick={() => { void record(); }}>{taking ? <IconStop size={18} /> : <IconRecord size={18} />}{taking ? 'Stop' : 'Record'}</button>
      {armed && <InputMeter trackId={track.id} name={track.name} />}
      {!taking && <div className="sm-row">
        <VocalPresetButton channel={track.id} />
        <button type="button" className="btn" onClick={() => openDialog('recording')}>Choose the input…</button>
        <button type="button" className="btn" onClick={actions.pick}>Import audio…</button>
      </div>}
    </div>
  );
}
