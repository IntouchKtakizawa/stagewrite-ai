import { useState } from 'react';
import { useStudio } from '../../app/studio';
import { analyse } from '../../audio/analysis/run';
import { loadAsset } from '../../audio/clips/buffers';
import { curveOf } from '../../audio/clips/tuneRun';
import { engine } from '../../audio/engine';
import { NumberField } from '../../components/NumberField';
import { DAW_LIMITS, DIP_FLOOR, type AudioClip, type Dip } from '../../state/daw';
import { Toggle } from '../sampler/Dial';

const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

/** Breaths between the phrases of one voice, turned down where they are. The file is not changed. */
export function BreathPanel({ clip: c, off }: { clip: AudioClip; off: boolean }) {
  const { api, toast } = useStudio(), [busy, setBusy] = useState(false), [level, setLevel] = useState(-10);
  const dips = c.dips ?? [], by = dips.find((d) => d.db < 0)?.db ?? level;
  const set = (f: (dips: readonly Dip[]) => readonly Dip[], key?: string) => api.update((now) => ({ ...now, clips: now.clips.map((x) => { if (x.id !== c.id) return x; const { dips: was, ...rest } = x, next = f(was ?? []); return next.length ? { ...rest, dips: [...next] } : rest; }) }), key ? { key: `${c.id}-${key}` } : undefined);
  const find = async () => {
    setBusy(true);
    try {
      const b = await loadAsset(c.asset, engine.ensure().sampleRate);
      if (!b) throw new Error('missing');
      const curve = await curveOf(c.asset, b), found = await analyse(b, { kind: 'breaths', step: curve.hop / curve.sampleRate, first: curve.points[0]?.time ?? 0, voiced: Uint8Array.from(curve.points, (q) => (q.voiced ? 1 : 0)) });
      if (!found.length) { toast('No breaths were found between the phrases.'); return; }
      // One that was left as it was stays so.
      set((all) => found.slice(0, DAW_LIMITS.dips).map((d) => ({ ...d, db: all.some((x) => x.db === 0 && x.start < d.end && x.end > d.start) ? 0 : by })));
    } catch { toast('The sound could not be analysed.', undefined, true); } finally { setBusy(false); }
  };
  return (
    <section className="sm-panel"><h3>Breaths</h3>
      <div className="sm-row">
        <label className="sm-field"><span>Turn down by</span><NumberField label="Turn breaths down by" value={-by} min={1} max={-DIP_FLOOR} coarse={3} onChange={(v, g) => { setLevel(-v); if (dips.length) set((all) => all.map((d) => (d.db < 0 ? { ...d, db: -v } : d)), g ?? 'breaths'); }} format={(v) => `${v} dB`} /></label>
        <button type="button" className="btn" disabled={off || busy} onClick={() => void find()}>{busy ? 'Listening…' : 'Turn breaths down'}</button>
        {!!dips.length && <button type="button" className="btn ghost" onClick={() => set(() => [])}>Leave all as they were</button>}
      </div>
      {dips.length ? <div className="ae-breaths" role="group" aria-label="Breaths">{dips.map((d, i) => <Toggle key={d.start} on={d.db < 0} label={clock(d.start)} title="Turned down while it is on" onChange={(on) => set((all) => all.map((x, k) => (k === i ? { ...x, db: on ? by : 0 } : x)))} />)}</div>
        : <p className="ae-note">For one voice without a backing track. Soft words without a pitch may be taken for a breath, so check them.</p>}
    </section>
  );
}
