import { useEffect, useState } from 'react';
import { arm, disarm, keepPast, measureInput, monitoring, setDelay, setInput, setLane, openMicrophone, useRecording, type Monitoring } from '../../app/recording';
import { useStudio, useUi } from '../../app/studio';
import { Seg, Switch } from '../../components/ui';
import { plainName } from '../../audio/record/delays';
import { db, type InputChannels, type Lane } from '../../audio/record/input';
import { wayBack } from './allow';
import { InputMeter } from './InputMeter';
import './record.css';

const khz = (rate: number) => `${Math.round(rate / 100) / 10} kHz`;

/** What one track takes from the input. */
function ArmedTrack({ lane, name, several, busy, mono }: { lane: Lane; name: string; several: boolean; busy: boolean; mono: boolean }) {
  const { id, channels, gain } = lane;
  return (
    <section className="rec-lane" aria-label={name}>
      {several && <div className="rec-lane-head"><h3>{name}</h3><button type="button" className="btn" disabled={busy} onClick={() => disarm(id)}>Remove</button></div>}
      <label className="prop"><span className="label">Channels</span>
        <select className="select" value={channels} disabled={busy} onChange={(e) => setLane(id, { channels: e.target.value as InputChannels })}>
          <option value="one">Input 1</option>
          <option value="two" disabled={mono}>Input 2{mono ? ', not delivered' : ''}</option>
          <option value="stereo" disabled={mono || several}>Inputs 1 and 2, stereo{mono ? ', not delivered' : ''}</option>
        </select>
      </label>
      <label className="prop"><span className="label">Gain</span>
        <span className="rec-gain"><input type="range" min={-24} max={18} step={0.5} value={Math.max(-24, db(gain))} aria-valuetext={`${db(gain).toFixed(1)} dB`} onChange={(e) => setLane(id, { gain: 10 ** (Number(e.target.value) / 20) })} onDoubleClick={() => setLane(id, { gain: 1 })} /><output>{db(gain).toFixed(1)} dB</output></span>
      </label>
      <div className="prop"><span className="label">Level</span><InputMeter trackId={id} name={name} /></div>
    </section>
  );
}

/** How late the input is heard. The browser gives some of the numbers only once sound runs, so it is asked again. */
function MonitorDelay({ trackId }: { trackId: string }) {
  const read = () => { const { seconds, skipped, sure } = monitoring(trackId); return `${sure ? 'About' : 'At least'} ${Math.max(1, Math.round(seconds * 1000))} ms late.${skipped.length ? ` Not heard now, but still on the track: ${skipped.join(', ')}.` : ''}${seconds > 0.015 ? ' If your interface has direct monitoring, use that instead and choose Off here.' : ''}`; };
  const [text, setText] = useState(read);
  useEffect(() => { const t = setInterval(() => setText(read()), 400); return () => clearInterval(t); });
  return <p className="muted rec-note" data-monitor-delay>{text}</p>;
}

/** Which input records on which track, how loud, how it is heard, and how its delay is taken out. */
export function RecordingPanel() {
  const { project: p, api, toast } = useStudio();
  const s = useRecording((x) => x);
  const loop = useUi((u) => u.loopRegion);
  const [measuring, setMeasuring] = useState(false);
  const audio = p.tracks.filter((t) => t.kind === 'audio');
  const busy = s.status === 'recording' || s.status === 'saving' || s.status === 'opening' || measuring, ready = s.status === 'ready';
  const nameOf = (id: string) => audio.find((t) => t.id === id)?.name ?? '';
  const { got } = s, mono = !!got && got.channels < 2, others = audio.filter((t) => !s.arms.some((a) => a.id === t.id));
  const measure = async () => {
    setMeasuring(true);
    const ms = await measureInput();
    setMeasuring(false);
    toast(ms === null ? 'The clicks were not heard. Turn the speakers up, or hold a headphone against the microphone, and measure again.' : `The input is ${ms} ms late. Recordings are moved back by that much.`);
  };
  const start = (id: string) => { void arm(id, { quiet: true }); };
  return (
    <div className="rec-panel">
      {s.error && (
        <div className="rec-error" role="alert">
          <p>{s.error}</p>
          {s.refused && <ol>{wayBack(s.refused, navigator.userAgent, navigator.maxTouchPoints).map((x) => <li key={x}>{x}</li>)}</ol>}
          <button type="button" className="btn" disabled={busy} onClick={() => { if (s.wanted) start(s.wanted); else void openMicrophone(); }}>Try again</button>
        </div>
      )}
      {!s.arms.length && !s.error && (
        <div className="rec-start">
          <p className="muted rec-note">Your browser asks whether StageWrite may use the microphone. What you record stays on this device.</p>
          <button type="button" className="btn" disabled={busy} onClick={() => { void openMicrophone(); }}>{s.status === 'opening' ? 'Waiting for the browser…' : 'Use the microphone'}</button>
        </div>
      )}
      <label className="prop"><span className="label">Track</span>
        <select className="select" value={s.armed ?? ''} disabled={busy} onChange={(e) => { if (e.target.value) start(e.target.value); }}>
          <option value="" disabled>{audio.length ? 'Choose a track to arm' : 'There is no audio track yet'}</option>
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
      {got && (
        <div className="rec-got">
          <p className="muted rec-note" data-delivered>{plainName(got.name) || 'The input'} delivers {got.channels === 1 ? 'one channel' : `${got.channels} channels`}{got.rate ? ` at ${khz(got.rate)}` : ''}{got.processing.length ? '' : ', without call processing'}.{got.same ? ' Both channels carry the same sound.' : ''}</p>
          {got.processing.length > 0 && <p className="rec-warn">The browser keeps {got.processing.join(' and ')} on, which is made for calls and harms music. Try another browser or input.</p>}
          {s.silent && <p className="rec-warn">The input is silent. Another program or a call may have taken it.</p>}
        </div>
      )}
      {s.arms.map((a) => <ArmedTrack key={a.id} lane={a} name={nameOf(a.id)} several={s.arms.length > 1} busy={busy} mono={mono} />)}
      {ready && s.arms.length === 1 && others.length > 0 && (mono
        ? <p className="muted rec-note">An interface that delivers two channels can record two tracks at once.</p>
        : <label className="prop"><span className="label">Also record</span>
            <select className="select" value="" onChange={(e) => { if (e.target.value) void arm(e.target.value, { add: true }); }}>
              <option value="">No other track</option>
              {others.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </label>)}
      <div className="prop"><span className="label">Hear the input</span><Seg<Monitoring> label="Hear the input" value={s.monitor} onChange={(monitor) => setInput({ monitor })} options={[{ value: 'off', label: 'Off' }, { value: 'direct', label: 'Direct' }, { value: 'effects', label: 'With effects' }]} /></div>
      {s.monitor !== 'off' && <p className="muted rec-note">Use headphones, or it will howl.{s.monitor === 'direct' ? ' The effects of the track are not heard, and what is recorded is the same.' : ''}</p>}
      {s.monitor === 'effects' && <Switch label="Low delay" desc="Leaves out effects that answer late, folders and the master, but only for what you hear of yourself" checked={s.lowDelay} onChange={(lowDelay) => setInput({ lowDelay })} />}
      {s.monitor !== 'off' && s.armed && <MonitorDelay key={`${s.armed} ${s.monitor} ${s.lowDelay}`} trackId={s.armed} />}
      <Switch label="Record only inside the loop region" desc={loop ? 'Playback starts a bar earlier' : 'Drag along the strip above the bar numbers to set the region'} checked={s.punch} onChange={(punch) => setInput({ punch })} />
      <Switch label="Count-in" desc="A bar of clicks before the song starts, also when you only play it" checked={p.playback.countIn} onChange={(countIn) => api.update((prev) => ({ ...prev, playback: { ...prev.playback, countIn } }))} />
      <Switch label="Remember the last minute" desc="While a track is armed, in the memory of this page only. It is forgotten when you let go of the track" checked={s.remember} onChange={(remember) => setInput({ remember })} />
      {s.remember && <button type="button" className="btn rec-keep" disabled={!ready || busy} onClick={() => { void keepPast(); }}>Keep what was just played</button>}
      <div className="prop"><span className="label">Delay</span>
        <span className="rec-delay">
          <input type="number" className="input" aria-label="Input delay in milliseconds" step={0.1} min={-1000} max={1000} placeholder="Auto" disabled={!ready} value={s.delay ?? ''} onChange={(e) => setDelay(e.target.value === '' ? null : Math.max(-1000, Math.min(1000, Number(e.target.value))))} /> ms
          <button type="button" className="btn" disabled={!ready || measuring} onClick={() => { void measure(); }}>{measuring ? 'Listening…' : 'Measure'}</button>
        </span>
      </div>
      <p className="muted rec-note">{!s.armed ? 'Arm a track to see its level and to measure the delay.' : s.stale ? 'This input was measured with another output, sample rate or sound buffer. Measure it again.' : 'Measuring plays clicks through the speakers and listens for them. The result is remembered for this input.'}</p>
    </div>
  );
}
