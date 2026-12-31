import { useEffect, useMemo, useRef, useState } from 'react';
import { memoryUse } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import { liveArrangement } from '../../audio/frozen';
import { useQuality } from '../../audio/quality';
import { IconX } from '../../components/Icons';
import { missingAssets, onAssets } from '../../state/assets';
import { assetsOf } from '../../state/daw';
import { unfreeze } from '../../state/freeze';
import type { Project } from '../../state/project';
import { useBounceJob } from '../../features/mixer/bounceJob';
import { useRecording } from '../recording';
import { useStudio } from '../studio';
import { useTransport } from '../transport';
import { changeQuality, freezeSeveral } from './fix';
import { planFor, workOf } from './plan';
import { measureSpeed, speedText } from './speed';
import { clearDropouts, closeHealth, countsDropouts, useHealth } from './store';

const list = (names: readonly string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]);
const mb = (bytes: number) => `${Math.round(bytes / 2 ** 20)} MB`;
const ROWS = 6;

/** The files of the song that are not on this device. */
function useGone(p: Project): ReadonlySet<string> {
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set()), needs = useMemo(() => [...assetsOf(p)].sort().join(' '), [p]);
  useEffect(() => {
    let live = true;
    const look = () => { void missingAssets(needs ? needs.split(' ') : []).then((ids) => { if (live) setGone(new Set(ids)); }, () => { /* the storage says so itself */ }); };
    look();
    const stop = onAssets(look);
    return () => { live = false; stop(); };
  }, [needs]);
  return gone;
}

export default function HealthPanel() {
  const { api, project: p, toast, togglePlay } = useStudio();
  const drops = useHealth((s) => s.drops), quality = useQuality(), job = useBounceJob();
  const playing = useTransport((s) => s.status === 'playing'), recording = useRecording((r) => r.status === 'recording' || r.status === 'saving');
  const gone = useGone(p), all = useMemo(() => workOf(p, liveArrangement(p), gone), [p, gone]), plan = planFor(all, quality);
  const work = all.filter((w) => !w.frozen), frozen = all.filter((w) => w.frozen);
  // Delay and memory change by themselves.
  const [, again] = useState(0);
  useEffect(() => { const t = setInterval(() => again((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const memory = memoryUse(), delay = engine.ctx ? Math.round(engine.outputLatency * 1000) : 0;

  const lighter = (patch: Parameters<typeof changeQuality>[0]) => {
    if (!changeQuality(patch)) return;
    clearDropouts();
    // Opening the output again has stopped the song. It goes on from the same place.
    if (playing) togglePlay();
  };
  const freezeThem = async (ids: readonly string[]) => {
    // Working out a recording takes the very time that playback is short of.
    if (engine.playing) togglePlay();
    if (await freezeSeveral(api, ids, toast)) clearDropouts();
  };

  const [measured, setMeasured] = useState<{ of: typeof p; speed: number | 'busy' | 'failed' } | null>(null), measuring = useRef<AbortController | null>(null);
  useEffect(() => () => measuring.current?.abort(), []);
  // What was measured counts only for the song as it was then.
  const speed = measured && (measured.of === p || measured.speed === 'busy') ? measured.speed : null, setSpeed = (speed: number | 'busy' | 'failed') => setMeasured({ of: p, speed });
  const measure = async () => {
    if (engine.playing) togglePlay();
    const stop = measuring.current = new AbortController();
    setSpeed('busy');
    try { const x = await measureSpeed(p, engine.tick, stop.signal); if (!stop.signal.aborted) setSpeed(x); } catch { if (!stop.signal.aborted) setSpeed('failed'); }
  };

  const busy = recording || !!job || speed === 'busy', skipped = drops.lost > 0 || !!drops.count;
  return (
    <>
      <div className="sheet-head"><h2>Audio health</h2><button type="button" className="icon-btn" aria-label="Close" onClick={closeHealth}><IconX /></button></div>
      <p className={skipped ? 'health-state bad' : 'health-state'}>
        {skipped ? `${drops.count ? `Playback skipped ${drops.count} ${drops.count === 1 ? 'time' : 'times'} and lost` : 'Playback fell behind and lost'} about ${drops.lost < 0.1 ? 'a moment' : `${drops.lost.toFixed(1)} s`} of sound.`
          : playing ? 'Playback has not skipped.' : countsDropouts() ? 'Skips in playback are counted while a song plays.' : 'Skips in playback are noticed while a song plays. This browser does not count them.'}
      </p>
      <div className="health-do">
        {plan.quality ? (
          <><button type="button" className="btn primary" disabled={busy} onClick={() => lighter(plan.quality!)}>Make playback lighter</button>
            <small>Lighter effects and a longer sound buffer. Keys and monitoring answer a little later.</small></>
        ) : plan.freeze.length ? (
          <><button type="button" className="btn primary" disabled={busy} onClick={() => void freezeThem(plan.freeze.map((w) => w.id))}>Freeze {list(plan.freeze.map((w) => w.name))}</button>
            <small>Plays the heaviest {plan.freeze.length > 1 ? 'tracks' : 'track'} from a recording until you change {plan.freeze.length > 1 ? 'them' : 'it'}.</small></>
        ) : <small>Playback is as light as it can be made here. If it still skips, close other apps and tabs.</small>}
        {(quality.detail !== 'full' || quality.buffer !== 'interactive') && <button type="button" className="btn" disabled={busy} onClick={() => lighter({ detail: 'full', buffer: 'interactive' })}>Back to full detail and a short buffer</button>}
        {job && <div className="health-job" role="status"><span>Rendering {job.name}</span><progress max={1} value={job.share} aria-label="Rendering" /><button type="button" className="btn" onClick={job.cancel}>Cancel</button></div>}
        <small>{recording ? 'These can be changed once the recording has ended.' : 'Exports are always made in full.'}</small>
      </div>
      <dl className="health-facts">
        <div><dt>Delay to the output</dt><dd>{delay ? `${delay} ms` : 'Known once something has played'}</dd></div>
        <div><dt>Recordings in memory</dt><dd>{mb(memory.held)}</dd></div>
        {memory.streamed > 0 && <div><dt>Read from the disk</dt><dd>{memory.streamed} long {memory.streamed === 1 ? 'recording' : 'recordings'}</dd></div>}
        <div><dt>Speed of this device</dt><dd>
          {typeof speed === 'number' && <span role="status">{speedText(speed)}</span>}
          {speed === 'failed' && <span role="status">This part of the song could not be tried</span>}
          <button type="button" className="btn" disabled={busy || playing} title={playing ? 'Stop playback first' : 'Works out a few seconds of the song from the playhead'} onClick={() => void measure()}>{speed === 'busy' ? 'Measuring…' : 'Measure'}</button>
        </dd></div>
      </dl>
      {work.length > 0 && <section aria-labelledby="health-work">
        <h3 id="health-work">Where the work is, estimated</h3>
        <ul className="health-work">
          {work.slice(0, ROWS).map((w) => (
            <li key={w.id}>
              <span className="health-name">{w.name}</span>
              <span className="health-bar" aria-hidden><i style={{ width: `${w.share * 100}%` }} /></span>
              <span className="health-share">{Math.round(w.share * 100)}%</span>
              {w.freezable ? <button type="button" className="btn" disabled={busy} aria-label={`Freeze ${w.name}`} onClick={() => void freezeThem([w.id])}>Freeze</button> : <small>{w.lacks && 'File missing'}</small>}
            </li>
          ))}
        </ul>
      </section>}
      {frozen.length > 0 && <div className="health-do">
        <span>{frozen.length === 1 ? '1 track is frozen' : `${frozen.length} tracks are frozen`}: {list(frozen.map((w) => w.name))}</span>
        <button type="button" className="btn" disabled={busy} onClick={() => api.update((prev) => unfreeze(prev, frozen.map((w) => w.id)))}>Unfreeze</button>
      </div>}
    </>
  );
}
