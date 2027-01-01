import { useCallback, useEffect, useRef, useState } from 'react';
import { Tuner, TUNING_PRESETS, type PitchReading } from '../audio/tuner';
import { engine } from '../audio/engine';
import { getRecording } from '../app/recording';
import { useStudio } from '../app/studio';
import { noteName } from '../music/theory';
import { prettySymbol } from '../components/ui';
import { IconMic, IconStop } from '../components/Icons';
import './tune.css';

type Status = 'off' | 'asking' | 'on';
/** Cents within which a string counts as in tune, and how long it has to stay there. */
const CLOSE = 5;
const HOLD_MS = 600;
const QUIET_MS = 1200;

function explain(e: unknown): string {
  const name = (e as Error)?.name;
  if (!navigator.mediaDevices) return 'This browser cannot use the microphone here. Open StageWrite over https in a current browser.';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Microphone access is blocked. Allow it for this site in your browser settings, then start the tuner again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found. Connect one, then start the tuner again.';
  if (name === 'NotReadableError') return 'Another app is using the microphone. Close it, then start the tuner again.';
  return 'The tuner could not start. Try again.';
}

export function TuneView({ flats }: { flats: boolean }) {
  const { openDialog } = useStudio();
  const tuner = useRef<Tuner | null>(null);
  const [status, setStatus] = useState<Status>('off');
  const [error, setError] = useState('');
  const [input, setInput] = useState('');
  const [reading, setReading] = useState<PitchReading | null>(null);
  /** The last note is kept on show after the string has died away, but dimmed. */
  const [quiet, setQuiet] = useState(false);
  const [level, setLevel] = useState(0);
  const [preset, setPreset] = useState('guitar');
  const [done, setDone] = useState<ReadonlySet<number>>(new Set());
  const [announce, setAnnounce] = useState('');
  const held = useRef<{ midi: number; since: number } | null>(null);
  const heardAt = useRef(0);
  /** For the listener, which outlives a change of tuning. */
  const strings = useRef(TUNING_PRESETS[preset].notes);
  useEffect(() => { strings.current = TUNING_PRESETS[preset].notes; }, [preset]);
  /** Until then the microphone may be hearing our own reference sound, which proves nothing about the string. */
  const soundingUntil = useRef(0);

  const stop = useCallback(() => { tuner.current?.stop(); tuner.current = null; setStatus('off'); setReading(null); setLevel(0); }, []);

  // The microphone is only open while the tuner is being looked at.
  useEffect(() => {
    const hide = () => { if (document.hidden && tuner.current) stop(); };
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); tuner.current?.stop(); tuner.current = null; };
  }, [stop]);

  const onReading = (r: PitchReading | null, l: number) => {
    const now = performance.now();
    setLevel(l);
    if (!r) { if (now - heardAt.current > QUIET_MS) setQuiet(true); held.current = null; return; }
    heardAt.current = now;
    setQuiet(false);
    setReading(r);
    // A string a whole semitone out is close to a note, but not to its own.
    const wanted = !strings.current.length || strings.current.includes(r.midi);
    if (!wanted || Math.abs(r.cents) >= CLOSE || now < soundingUntil.current) held.current = null;
    else if (held.current?.midi !== r.midi) held.current = { midi: r.midi, since: now };
    else if (now - held.current.since > HOLD_MS) {
      setDone((d) => (d.has(r.midi) ? d : new Set(d).add(r.midi)));
      setAnnounce(`${noteName(r.midi, flats)} is in tune`);
    }
  };

  const start = async () => {
    setError('');
    setStatus('asking');
    engine.stop();
    const t = new Tuner();
    tuner.current = t;
    try {
      const on = await t.start(onReading, () => { stop(); setError('The microphone was disconnected.'); }, getRecording().device);
      if (on) { setStatus('on'); setQuiet(true); setInput(t.input); }
    } catch (e) {
      if (tuner.current !== t) return;
      tuner.current = null;
      setStatus('off');
      setError(explain(e));
    }
  };

  const playReference = (n: number) => {
    const inst = preset === 'bass' ? 'bass' : preset === 'ukulele' ? 'ukulele' : 'guitar-clean';
    const ctx = engine.ensure();
    void engine.preload(inst).then(({ failed }) => {
      soundingUntil.current = performance.now() + 2600;
      engine.playNote(inst, n, ctx.currentTime + 0.02, 2.2, 0.8, 'preview');
      if (failed) setError('The reference sound could not be downloaded. Check your connection.');
    });
  };

  const { notes } = TUNING_PRESETS[preset];
  const at = reading ? reading.midi + reading.cents / 100 : null;
  const target = at !== null && notes.length ? notes.reduce((best, n) => (Math.abs(n - at) < Math.abs(best - at) ? n : best)) : null;
  const cents = at === null ? 0 : (at - (target ?? reading!.midi)) * 100;
  const off = Math.max(-50, Math.min(50, cents));
  const inTune = reading !== null && Math.abs(cents) < CLOSE;
  const shown = target ?? reading?.midi ?? null;
  const advice = reading ? (inTune ? 'In tune' : cents > 0 ? 'Sharp: tune down' : 'Flat: tune up') : status === 'on' ? 'Play one string' : status === 'asking' ? 'Waiting for the microphone' : 'The tuner is off';

  return (
    <div className="view tune">
      <header className="tune-head">
        <div><h1>Tuner</h1><p className="muted">Sound from the microphone is measured on this device and never recorded or sent.</p></div>
        <select className="select" value={preset} onChange={(e) => { setPreset(e.target.value); setDone(new Set()); }} aria-label="Tuning">
          {Object.entries(TUNING_PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </header>
      <p className="sr-only" role="status">{announce}</p>

      <section className="tune-dial" aria-label="Pitch" data-in={inTune && !quiet} data-quiet={!reading || quiet}>
        <div className="tune-note">{shown === null ? <span aria-hidden>–</span> : <>{prettySymbol(noteName(shown, flats))}<sub>{Math.floor(shown / 12) - 1}</sub></>}</div>
        <div className="tune-scale" aria-hidden>
          {Array.from({ length: 21 }, (_, i) => <i key={i} data-major={i % 5 === 0} />)}
          <b style={{ left: `${50 + off}%` }} hidden={!reading} />
        </div>
        <div className="tune-ends" aria-hidden><span>-50</span><span>0</span><span>+50</span></div>
        <div className="tune-read">
          <span className="tune-advice">{advice}</span>
          <span className="mono">{reading ? `${cents > 0 ? '+' : ''}${cents.toFixed(0)} cents` : ''}</span>
          <span className="mono">{reading ? `${reading.freq.toFixed(1)} Hz` : ''}</span>
        </div>
        <div className="tune-level"><span>Input</span><div aria-hidden><i style={{ transform: `scaleX(${Math.min(1, level * 6)})` }} /></div></div>
      </section>

      <div className="tune-start">
        {status === 'off'
          ? <button type="button" className="btn primary" onClick={() => { void start(); }}><IconMic size={18} />Start tuner</button>
          : <button type="button" className="btn" onClick={stop}><IconStop size={18} />{status === 'asking' ? 'Cancel' : 'Stop tuner'}</button>}
        {error && <p role="alert">{error}</p>}
        {status === 'on' && input && <p className="muted">Listening to {input}. <button type="button" className="btn ghost" onClick={() => { stop(); openDialog('recording'); }}>Choose another input</button></p>}
      </div>

      {notes.length > 0 && (
        <section className="tune-strings" aria-labelledby="tune-strings">
          <h2 id="tune-strings">Strings</h2>
          <p className="muted">Press a string to hear how it should sound. It is ticked once you have held it in tune.</p>
          <div>
            {notes.map((n, i) => (
              <button key={i} type="button" className={`tune-string ${target === n && !quiet ? 'target' : ''}`} aria-label={`Play ${noteName(n, flats)}${Math.floor(n / 12) - 1}${done.has(n) ? ', in tune' : ''}`} onClick={() => playReference(n)}>
                {prettySymbol(noteName(n, flats))}<small>{done.has(n) ? '✓' : Math.floor(n / 12) - 1}</small>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
