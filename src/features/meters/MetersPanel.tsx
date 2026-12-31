import { useEffect, useMemo, useRef, useState } from 'react';
import { layoutSong } from '../../audio/arrange';
import { engine } from '../../audio/engine';
import { SPECTRUM_BINS } from '../../audio/metering/tap';
import { useStudio } from '../../app/studio';
import { Seg, Switch } from '../../components/ui';
import { positionAt } from '../../music/metre';
import { channelName } from '../../state/mixer';
import { clearClip, noteChannels, useClips } from '../band/meters';
import { gainToDb } from '../band/taper';
import { analyse, cancelAnalysis, sameSound, useAnalysis } from '../mixer/analysis';
import { onPairs, restartLoudness, useLive, useMeasuring } from './live';
import { dropReference, enterReference, getReference, hearReference, leaveReference, loadReference, moveReference, referencePlace, setMatch, songMeasures, trims, useReference } from './reference';
import { AXIS, BOTTOM, spectrumLine, xOf } from './spectrum';
import './meters.css';

const minus = (s: string) => s.replace('-', '−');
const number = (v: number, digits = 1) => (Number.isFinite(v) ? minus(v.toFixed(digits)) : '–');
const FLOOR = -40;
const place = (v: number) => `${Math.min(1, Math.max(0, 1 - v / FLOOR)) * 100}%`;
const KEY = 'sw5:loudness-target';
const TARGETS = [{ value: -14, label: '−14, streaming' }, { value: -16, label: '−16, podcasts' }, { value: -23, label: '−23, television' }];
const readTarget = () => { try { const v = Number(localStorage.getItem(KEY)); return TARGETS.some((t) => t.value === v) ? v : -14; } catch { return -14; } };

/** Everything there is to read about the finished song while it plays. */
export function MetersPanel() {
  useMeasuring();
  const { failed } = useLive(), { id } = useStudio().project;
  return (
    <aside className="meters" aria-label="Meters">
      {failed ? <p className="mt-bad" role="alert">This browser cannot measure sound while it plays. The Mastering page measures the whole song.</p> : <><Loudness /><Sides /><Spectrum /></>}
      <Overs />
      <ReferenceTrack key={id} />
    </aside>
  );
}

function Loudness() {
  const m = useLive(), { project: p } = useStudio(), [target, setTarget] = useState(readTarget), over = m.integrated - target;
  const choose = (v: number) => { setTarget(v); try { localStorage.setItem(KEY, `${v}`); } catch { /* kept until the page closes */ } };
  const rows = [['Now', 'The last 0.4 seconds', m.momentary], ['3 seconds', 'The last three seconds', m.shortTerm], ['Since Play', 'Everything since the song was started, without its pauses', m.integrated]] as const;
  return (
    <section aria-labelledby="mt-loud">
      <div className="mt-head"><h2 id="mt-loud">Loudness <small>LUFS</small></h2><button type="button" className="btn ghost" onClick={restartLoudness}>Restart</button></div>
      <dl className="mt-bars">{rows.map(([name, about, v]) => <div key={name} title={about}><dt>{name}</dt><dd><span className="mt-bar" style={{ '--v': place(v), '--t': place(target) } as React.CSSProperties} aria-hidden><i /><b /></span><span data-reading={name}>{number(v)}</span></dd></div>)}</dl>
      <label className="mt-line"><span>Target</span><select className="select" value={target} onChange={(e) => choose(Number(e.target.value))}>{TARGETS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
      <p>{Number.isFinite(m.integrated) ? Math.abs(over) < 0.5 ? 'On target so far.' : `${Math.abs(over).toFixed(1)} LU ${over > 0 ? 'over' : 'under'} the target so far.` : 'Play the song to measure it.'}{p.playback.metronome && ' The click is measured too. An export has no click.'}</p>
      <dl className="mt-pairs">
        <div title="Highest point of the wave, also between the samples"><dt>True peak <small>dBTP</small></dt><dd data-reading="True peak" data-hot={m.truePeak > -1 || undefined}>{number(m.truePeak)}</dd></div>
        <div title="Distance between the quiet and the loud passages"><dt>Range <small>LU</small></dt><dd data-reading="Range">{m.range ? m.range.toFixed(1) : '–'}</dd></div>
      </dl>
    </section>
  );
}

/** Makes the drawing as sharp as the screen. Gives its size in points. */
function sharp(c: HTMLCanvasElement) {
  const { clientWidth: w, clientHeight: h } = c, dpr = window.devicePixelRatio || 1, g = c.getContext('2d')!;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w, h };
}

function Sides() {
  const canvas = useRef<HTMLCanvasElement>(null), { correlation: c, lowest } = useLive();
  useEffect(() => {
    let reach = 0.05, blank = false;
    return onPairs((p) => {
      const el = canvas.current;
      if (!el || !el.clientWidth) return;
      let top = 0;
      for (const v of p) { const a = Math.abs(v); if (a > top) top = a; }
      if (top < 1e-4) { if (blank) return; blank = true; } else blank = false;
      // The picture fills the frame whatever the level: it is about width, and the level is shown elsewhere.
      reach = Math.max(top, reach * 0.97, 0.001);
      const { g, w, h } = sharp(el), style = getComputedStyle(el), size = Math.min(w, h * 1.6) / 2, k = (h - 6) / 2 / reach;
      g.clearRect(0, 0, w, h);
      g.strokeStyle = style.borderColor; g.lineWidth = 1;
      g.beginPath(); g.moveTo(w / 2, 2); g.lineTo(w / 2, h - 2); g.moveTo(w / 2 - size * 0.6, h / 2 - size * 0.6); g.lineTo(w / 2 + size * 0.6, h / 2 + size * 0.6); g.moveTo(w / 2 + size * 0.6, h / 2 - size * 0.6); g.lineTo(w / 2 - size * 0.6, h / 2 + size * 0.6); g.stroke();
      if (blank) return;
      g.fillStyle = style.color;
      for (let i = 0; i < p.length; i += 2) g.fillRect(w / 2 + ((p[i + 1] - p[i]) / 2) * k - 0.6, h / 2 - ((p[i] + p[i + 1]) / 2) * k - 0.6, 1.2, 1.2);
    });
  }, []);
  const at = (v: number) => `${(v + 1) * 50}%`;
  return (
    <section aria-labelledby="mt-sides">
      <h2 id="mt-sides">Left and right</h2>
      <div className="mt-scope"><canvas ref={canvas} role="img" aria-label="Picture of the stereo sound. Upright is mono, lying flat is out of phase" /><span aria-hidden>L</span><span aria-hidden>R</span></div>
      <div className="mt-corr" aria-hidden>{c !== null && <i style={{ left: at(c) }} />}{lowest !== null && <b style={{ left: at(lowest) }} />}</div>
      <dl className="mt-pairs">
        <div title="1: both sides are the same. 0: nothing in common. Below 0: they cancel each other in mono"><dt>Correlation</dt><dd data-reading="Correlation" data-hot={(c ?? 0) < -0.2 || undefined}>{c === null ? '–' : number(c, 2)}</dd></div>
        <div title="Since the song was started"><dt>Lowest</dt><dd data-reading="Lowest">{lowest === null ? '–' : number(lowest, 2)}</dd></div>
      </dl>
    </section>
  );
}

function Spectrum() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const bins = new Float32Array(SPECTRUM_BINS);
    return onPairs(() => {
      const el = canvas.current, got = el?.clientWidth ? engine.spectrum(bins) : null;
      if (!el || !got) return;
      const { g, w, h } = sharp(el), style = getComputedStyle(el), y = (db: number) => (Math.min(0, Math.max(BOTTOM, db)) / BOTTOM) * h;
      g.clearRect(0, 0, w, h);
      g.strokeStyle = style.borderColor; g.lineWidth = 1; g.beginPath();
      for (const hz of AXIS) { const x = xOf(hz) * w; g.moveTo(x, 0); g.lineTo(x, h); }
      for (let db = -20; db > BOTTOM; db -= 20) { g.moveTo(0, y(db)); g.lineTo(w, y(db)); }
      g.stroke();
      const line = spectrumLine(bins, got.hertz, Math.round(w));
      g.fillStyle = style.color; g.beginPath(); g.moveTo(0, h);
      line.forEach((db, i) => g.lineTo(i, y(db)));
      g.lineTo(w, h); g.closePath(); g.fill();
    });
  }, []);
  return (
    <section aria-labelledby="mt-spec">
      <h2 id="mt-spec">Spectrum</h2>
      <canvas ref={canvas} className="mt-spec" role="img" aria-label="How loud every frequency is, from 20 Hz to 20 kHz, down to −80 dB" />
      <div className="mt-axis" aria-hidden>{AXIS.map((hz) => <span key={hz} style={{ left: `${xOf(hz) * 100}%` }}>{hz < 1000 ? hz : `${hz / 1000}k`}</span>)}</div>
    </section>
  );
}

/** Which channels went over full level, and where in the song. */
function Overs() {
  const clips = useClips(), { project: p } = useStudio(), { metres } = useMemo(() => layoutSong(p), [p]);
  // Strips that are not on the page, such as those of hidden tracks, are listened to as well.
  const all = [...p.band, ...p.tracks.map((t) => t.id), ...p.buses.map((b) => b.id), 'master'].join('|');
  useEffect(() => noteChannels(all.split('|')), [all]);
  const list = Object.entries(clips).sort((a, b) => b[1].peak - a[1].peak);
  return (
    <section aria-labelledby="mt-over">
      <div className="mt-head"><h2 id="mt-over">Over full level</h2>{list.length > 0 && <button type="button" className="btn ghost" onClick={() => clearClip()}>Clear</button>}</div>
      {!list.length && <p>No channel has gone over since the meters were opened.</p>}
      {list.length > 0 && <ul className="mt-overs">{list.map(([id, c]) => (
        <li key={id}>
          <strong>{channelName(p, id)}</strong> <span>+{gainToDb(c.peak).toFixed(1)} dB{c.times > 1 && `, ${c.times} times`}</span>
          <div>{[...new Map(c.at.map((tick) => { const b = positionAt(metres, tick); return [b.bar, tick] as const; }))].slice(0, 8).map(([bar, tick]) => <button key={bar} type="button" title={`Go to bar ${bar}`} onClick={() => engine.seek(tick)}>Bar {bar}</button>)}</div>
        </li>
      ))}</ul>}
    </section>
  );
}

const time = (s: number) => `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, '0')}`;

function ReferenceTrack() {
  const { project: p } = useStudio(), r = useReference(), { phase, share, result } = useAnalysis();
  const input = useRef<HTMLInputElement>(null), [at, setAt] = useState(referencePlace);
  // A measurement of the whole song is right. Until there is one, what has played so far has to do.
  const whole = result && sameSound(result.song, p) ? result.after.integrated : null, live = useLive().integrated;
  const last = useRef<number | null>(null);
  useEffect(() => { if (Number.isFinite(live)) last.current = live; }, [live]);
  const song = whole ?? r.song;
  useEffect(() => { if (whole !== null) songMeasures(whole); }, [whole]);
  useEffect(() => { enterReference(); return leaveReference; }, []);
  useEffect(() => { if (!r.on) return; const t = setInterval(() => setAt(referencePlace()), 250); return () => clearInterval(t); }, [r.on]);
  // The level is matched at the moment of the change, so that nothing moves while one listens.
  const hear = (on: boolean) => { if (whole === null) songMeasures(last.current); hearReference(on); };
  const { file } = r, t = trims(r), down = (v: number) => `${Math.abs(20 * Math.log10(v)).toFixed(1)} dB`;
  return (
    <section aria-labelledby="mt-ref">
      <h2 id="mt-ref">Reference track</h2>
      <input ref={input} type="file" accept="audio/*,.aif,.aiff,.flac" hidden aria-label="Reference file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void loadReference(f); }} />
      {!file && r.phase !== 'loading' && <p>Compare the song with a finished recording from this device. It is not uploaded, saved or exported, and is forgotten when the page closes.</p>}
      {r.phase === 'loading' && <p role="status">Reading and measuring the file.</p>}
      {r.message && <p className="mt-bad" role="alert">{r.message}</p>}
      {file && r.phase === 'ready' && (
        <>
          <p className="mt-name"><strong>{file.name}</strong> {number(file.integrated)} LUFS, true peak {number(file.truePeak)} dB, range {file.range.toFixed(1)} LU</p>
          <Seg label="What this device plays" value={r.on ? 'reference' : 'song'} options={[{ value: 'song', label: 'Song' }, { value: 'reference', label: 'Reference' }]} onChange={(v) => hear(v === 'reference')} />
          <label className="mt-line"><span>{time(at)}</span><input type="range" min={0} max={file.buffer.duration} step={0.1} value={at} aria-label="Place in the reference" aria-valuetext={time(at)} onChange={(e) => { moveReference(Number(e.target.value)); setAt(referencePlace()); }} /></label>
          <Switch label="Match the levels" checked={r.match} onChange={setMatch} />
          {r.match && <p>{song === null ? 'Play or measure the song first. Until then, each has its own level.' : `${t.reference < 0.995 ? `The reference is turned down by ${down(t.reference)}` : t.song < 0.995 ? `The song is turned down by ${down(t.song)} on this device` : 'Both are equally loud'}.${whole === null ? ' This goes by what has played so far.' : ''}`}</p>}
          {r.match && whole === null && (phase === 'running' ? <div className="ms-run" role="status"><progress max={1} value={share} aria-label="Measuring the song" /><button type="button" className="btn" onClick={cancelAnalysis}>Cancel</button></div> : <button type="button" className="btn" onClick={() => void analyse(p)}>Measure the whole song</button>)}
        </>
      )}
      <div className="mt-buttons"><button type="button" className="btn" disabled={r.phase === 'loading'} onClick={() => input.current?.click()}>{file ? 'Other file' : 'Choose a file'}</button>{getReference().file && <button type="button" className="btn ghost" onClick={dropReference}>Remove</button>}</div>
    </section>
  );
}
