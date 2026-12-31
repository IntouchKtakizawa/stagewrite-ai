import { setMonitoring, useMonitoring } from './monitor';
import './meters.css';

/** Beside the monitor level: turn down, and add both sides up. */
export function MonitorButtons() {
  const { dim, mono } = useMonitoring();
  return (
    <>
      <button type="button" className="btn mon-btn" aria-pressed={dim} title="Turn this device down by 20 dB. The song and its export stay as they are" onClick={() => setMonitoring({ dim: !dim })}>Dim</button>
      <button type="button" className="btn mon-btn" aria-pressed={mono} title="Hear both sides added up, as on a phone. The song and its export stay as they are" onClick={() => setMonitoring({ mono: !mono })}>Mono</button>
    </>
  );
}

/** What is on, in words, or nothing. */
export function useMonitoringNames(): string { const { dim, mono } = useMonitoring(); return [dim && 'Dim', mono && 'Mono'].filter(Boolean).join(' and '); }

/** Says beside the transport what changes the sound of this device, wherever in the app one is. A click ends it. */
export function MonitorReminder() {
  const { dim, mono } = useMonitoring();
  return (
    <>
      {dim && <button type="button" className="btn mon-btn" aria-pressed aria-label="Dim is on. Turn it off" title="This device is turned down by 20 dB. Click to end it" onClick={() => setMonitoring({ dim: false })}>Dim</button>}
      {mono && <button type="button" className="btn mon-btn" aria-pressed aria-label="Mono is on. Turn it off" title="This device plays both sides added up. Click to end it" onClick={() => setMonitoring({ mono: false })}>Mono</button>}
    </>
  );
}
