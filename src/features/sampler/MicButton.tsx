import { useEffect, useRef, useState } from 'react';
import { useStudio } from '../../app/studio';
import { IconStop } from '../../components/Icons';
import { IconRecord } from '../pianoroll/icons';
import { ConfirmDialog, type Question } from '../projects/NameDialog';
import { finishMic, micLevel, micSeconds, startMic, useMic, type MicTake } from './mic';

interface Props {
  /** Tells this button from the others. */
  owner: string;
  /** What it says while nothing records. */
  label: string;
  title?: string;
  /** Asked before recording when there is something it would take the place of. */
  replaces?: { title: string; text: string } | null;
  /** Called once the sound is stored, also when the button has gone by then. */
  onTake: (t: MicTake) => void;
}

/** Records the microphone into one sound: press to start, press to stop. */
export function MicButton({ owner, label, title, replaces, onTake }: Props) {
  const { toast } = useStudio(), mic = useMic(), mine = mic.owner === owner, live = mine && mic.status === 'recording';
  const [question, setQuestion] = useState<Question | null>(null), bar = useRef<HTMLElement>(null), clock = useRef<HTMLSpanElement>(null);
  // Without its button nobody could stop it.
  useEffect(() => () => { if (mine) void finishMic(); }, [mine]);
  useEffect(() => {
    if (!live) return;
    let raf = 0;
    const draw = () => {
      if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, Math.max(0, 1 + (20 * Math.log10(Math.max(1e-6, micLevel()))) / 60))})`;
      if (clock.current) clock.current.textContent = `${micSeconds().toFixed(1)} s`;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [live]);
  const start = () => { void startMic(owner, (t) => { onTake(t); if (t.note) toast(t.note, undefined, true); }, (why) => toast(why, undefined, true)); };
  const press = () => {
    if (mine) void finishMic();
    else if (replaces) setQuestion({ ...replaces, action: 'Record', run: start });
    else start();
  };
  return (
    <div className="sm-mic">
      <button type="button" className={`btn ${live ? 'on' : ''}`} title={title} disabled={mine ? mic.status === 'saving' : mic.status !== 'off'} onClick={press}>
        {mine ? <IconStop size={15} /> : <IconRecord />}{!mine ? label : mic.status === 'opening' ? 'Waiting for the microphone. Cancel' : mic.status === 'saving' ? 'Saving…' : 'Stop recording'}
      </button>
      {live && <><span className="sm-mic-level" aria-hidden><i ref={bar} /></span><span className="mono" ref={clock} aria-hidden>0.0 s</span></>}
      <span className="sr-only" role="status">{live ? 'The microphone is recording' : ''}</span>
      <ConfirmDialog question={question} onClose={() => setQuestion(null)} />
    </div>
  );
}
