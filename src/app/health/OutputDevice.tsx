import { useEffect, useState } from 'react';
import { useRecording } from '../recording';
import './health.css';
import { canChooseOutput, chooseOutput, listOutputs, nameOutputs, useOutput } from './output';

/** Where the sound comes out, as a choice where the browser gives one. */
export function OutputDevice() {
  const { chosen, devices, named, away } = useOutput(), busy = useRecording((r) => r.status === 'recording' || r.status === 'saving');
  const [refused, setRefused] = useState(false);
  useEffect(() => { if (canChooseOutput) void listOutputs(); }, []);
  if (!canChooseOutput) return <output>Chosen in the settings of this computer or phone</output>;
  if (!named && !devices.length) return (
    <span className="out-ask">
      <button type="button" className="btn" onClick={() => { void nameOutputs().then((ok) => setRefused(!ok)); }}>Show devices</button>
      <small role="status">{refused ? 'Without the microphone allowed, the browser does not say which outputs there are.' : 'The browser asks for the microphone first. Nothing is recorded.'}</small>
    </span>
  );
  return (
    <span className="out-ask">
      <select className="select" aria-label="Output device" disabled={busy} value={chosen?.id ?? ''} onChange={(e) => void chooseOutput(e.target.value || null)}>
        <option value="">System default</option>
        {chosen && !devices.some((d) => d.id === chosen.id) && <option value={chosen.id}>{chosen.name}</option>}
        {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
      {away && <small role="status">{chosen?.name} is not connected, so the system default plays.</small>}
    </span>
  );
}
