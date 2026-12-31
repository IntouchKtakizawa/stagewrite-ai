import { useEffect, useRef, useState } from 'react';
import { arm, clearClip, getRecording, inputLevel, measureInput, setInput, useRecording } from '../../app/recording';
import { useStudio, useUi } from '../../app/studio';
import { Seg, Switch } from '../../components/ui';
import type { InputChannels } from '../../audio/record/input';
import './record.css';

const FLOOR = -60;
const db = (v: number) => 20 * Math.log10(Math.max(1e-6, v));

/** Level of the armed input. The red light stays on until it is clicked. */
export function InputMeter() {
  const bar = useRef<HTMLElement>(null), light = useRef<HTMLButtonElement>(null);
  const live = useRecording((s) => s.status === 'ready' || s.status === 'recording');
  useEffect(() => {
    if (!live) return;
    let raf = 0;
    const draw = () => {
      const { level, clipped } = inputLevel();
      if (bar.current) bar.current.style.transform = `scaleX(${Math.max(0, 1 - db(level) / FLOOR)})`;
      light.current?.toggleAttribute('data-on', clipped);
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [live]);
  return (
    <span className="in-meter">
      <span className="in-meter-bar" aria-hidden><i ref={bar} /></span>
      <button type="button" ref={light} className="in-clip" aria-label="Clear the clip light" title="Lights up when the input is too loud. Click to clear" onClick={clearClip} />
    </span>
  );
}

/** Which input records, how loud, and how its delay is taken out. */
export function RecordingPanel() {
  const { project: p, toast } = useStudio();
  const s = useRecording((x) => x);
  const loop = useUi((u) => u.loopRegion);
  const [measuring, setMeasuring] = useState(false);
  const audio = p.tracks.filter((t) => t.kind === 'audio');
  const busy = s.status === 'recording' || s.status === 'saving';
  const measure = async () => {
    setMeasuring(true);
    const ms = await measureInput();
    setMeasuring(false);
    toast(ms === null ? 'The clicks were not heard. Turn the speakers up, or hold a headphone against the microphone, and measure again.' : `The input is ${ms} ms late. Recordings are moved back by that much.`);
  };
  return (
    <div className="rec-panel">
      {s.error && <p className="rec-error" role="alert">{s.error}</p>}
      <label className="prop"><span className="label">Track</span>
        <select className="select" value={s.armed ?? ''} disabled={busy} onChange={(e) => { if (e.target.value) void arm(e.target.value); }}>
          <option value="" disabled>{audio.length ? 'Choose a track to arm' : 'Add an audio track first'}</option>
          {audio.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <label className="prop"><span className="label">Input</span>
        <select className="select" value={s.device ?? ''} disabled={busy} onChange={(e) => setInput({ device: e.target.value || null })}>
          <option value="">System default</option>
          {s.device && !s.devices.some((d) => d.id === s.device) && <option value={s.device}>{s.devices.length ? 'Not connected' : 'Last used'}</option>}
          {s.devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <div className="prop"><span className="label">Channels</span><Seg<InputChannels> label="Channels" value={s.channels} onChange={(channels) => setInput({ channels })} options={[{ value: 'one', label: 'Input 1' }, { value: 'two', label: 'Input 2' }, { value: 'stereo', label: 'Stereo' }]} /></div>
      <label className="prop"><span className="label">Gain</span>
        <span className="rec-gain"><input type="range" min={-24} max={18} step={0.5} value={Math.max(-24, db(s.gain))} aria-valuetext={`${db(s.gain).toFixed(1)} dB`} onChange={(e) => setInput({ gain: 10 ** (Number(e.target.value) / 20) })} onDoubleClick={() => setInput({ gain: 1 })} /><output>{db(s.gain).toFixed(1)} dB</output></span>
      </label>
      <div className="prop"><span className="label">Level</span><InputMeter /></div>
      <Switch label="Hear the input" desc="Through the effects of the track. Use headphones, or it will howl" checked={s.monitor} onChange={(monitor) => setInput({ monitor })} />
      <Switch label="Record only inside the loop region" desc={loop ? 'Playback starts a bar earlier' : 'Drag along the ruler to set the region'} checked={s.punch} onChange={(punch) => setInput({ punch })} />
      <div className="prop"><span className="label">Delay</span>
        <span className="rec-delay">
          <input type="number" className="input" aria-label="Input delay in milliseconds" step={0.1} min={-1000} max={1000} placeholder="Auto" value={s.delay ?? ''} onChange={(e) => setInput({ delay: e.target.value === '' ? null : Math.max(-1000, Math.min(1000, Number(e.target.value))) })} /> ms
          <button type="button" className="btn" disabled={s.status !== 'ready' || measuring} onClick={() => { void measure(); }}>{measuring ? 'Listening…' : 'Measure'}</button>
        </span>
      </div>
      <p className="muted rec-note">{getRecording().armed ? 'Measuring plays clicks through the speakers and listens for them. Do it once for each device.' : 'Arm a track to see its level and to measure the delay.'}</p>
    </div>
  );
}
