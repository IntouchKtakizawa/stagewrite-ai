import { useEffect, useId, useState } from 'react';
import { effectOf, newInsert } from '../../audio/fx/registry';
import { engine } from '../../audio/engine';
import { audition, useAudition } from '../../app/audition';
import { useTransport } from '../../app/transport';
import { setUi, showEditor, useStudio, useUi } from '../../app/studio';
import { Seg, Switch } from '../../components/ui';
import { addInserts, insertsFull, isAutomated, replaceInserts, setInsertParams, setMasterStyle, stripOf } from '../../state/mixer';
import { setChannelVolume, type Project } from '../../state/project';
import { useMaster } from '../band/master';
import { LoudnessMeters, Overs, ReferenceTrack, ShapeMeters } from '../meters/MetersPanel';
import { hearReference, useReference } from '../meters/reference';
import { useTarget } from '../meters/target';
import { useChannelActions } from '../band/useChannelActions';
import { analyse, cancelAnalysis, sameSound, useAnalysis, withoutMaster, type Reading } from './analysis';
import { fromRecipes, openInsert, preview } from './inserts';
import { matchTrim } from './loudness';
import { MASTER_PRESETS, masterChain } from './masterPresets';
import { ParamKnob } from './ParamKnob';
import { Rack } from './Rack';
import './mixer.css';
import './effect.css';
import './mastering.css';

const number = (v: number) => (Number.isFinite(v) ? v.toFixed(1).replace('-', '−') : 'silent');
const READINGS: { label: string; unit: string; about: string; read: (l: Reading) => string }[] = [
  { label: 'Loudness', unit: 'LUFS', about: 'Of the whole song, without its pauses', read: (l) => number(l.integrated) },
  { label: 'Loudest 3 s', unit: 'LUFS', about: 'Short-term loudness at its highest', read: (l) => number(l.shortTermMax) },
  { label: 'True peak', unit: 'dBTP', about: 'Highest point of the waveform, also between the samples', read: (l) => number(l.truePeak) },
  { label: 'Sample peak', unit: 'dB', about: 'Highest sample', read: (l) => number(l.samplePeak) },
  { label: 'Over full level', unit: 'samples', about: 'Samples that a 16- or 24-bit file would cut off', read: (l) => l.over.toLocaleString('en-GB') },
  { label: 'Range', unit: 'LU', about: 'Distance between the quiet and the loud passages', read: (l) => l.range.toFixed(1) },
  { label: 'Peak to loudness', unit: 'dB', about: 'Room between the loudness and the peaks. Small numbers sound dense.', read: (l) => (Number.isFinite(l.integrated) ? (l.truePeak - l.integrated).toFixed(1) : 'silent') },
];

/** Everything about the finished song in one place: the chain, what it measures, and what to compare it with. */
export function Mastering() {
  const { api, project: p, toast } = useStudio();
  const actions = useChannelActions();
  const { phase, share, message, result } = useAnalysis(), heading = useId();
  const strip = stripOf(p, 'master'), live = strip.inserts.some((i) => i.on && effectOf(i.type));
  const mine = result?.song.id === p.id ? result : null, stale = !!mine && !sameSound(mine.song, p);

  const target = useTarget(), aim = `${target}`.replace('-', '−');
  const [chosen, setChosen] = useState('balanced');
  const preset = MASTER_PRESETS.find((x) => x.id === chosen)!, chain = masterChain(preset);
  const use = () => {
    const inserts = fromRecipes(chain);
    api.update((q) => setMasterStyle(replaceInserts(q, 'master', inserts), 'clean'));
    openInsert('master', inserts[0].id);
    toast(`${preset.name} is on the master${p.master.style === 'classic' ? ', and the end of the path is now Clean so the song is limited only once' : ''}`);
  };

  // Raising the limiter by what is missing gets close; a limiter that works harder gives a little less.
  const limiter = [...strip.inserts].reverse().find((i) => i.type === 'limiter' && i.on), range = effectOf('limiter')?.params.find((d) => d.id === 'gain');
  const gain = limiter?.params.gain ?? range?.def ?? 0, missing = mine && !stale && Number.isFinite(mine.after.integrated) ? target - mine.after.integrated : 0;
  // Only as far as the control goes, so the button never promises more than it does.
  const step = limiter && range && !isAutomated(p, 'master', `fx:${limiter.id}:gain`) ? Math.round((Math.min(range.max, Math.max(range.min, gain + missing)) - gain) * 10) / 10 : 0;
  // What is left when the limiter has done all it can. The fader comes after it, so it lowers the song by what it says.
  const lower = !stale && missing <= -0.5 && Math.abs(step) < 0.5 && !isAutomated(p, 'master', 'volume') ? -missing : 0;
  const raise = () => { if (limiter) api.update((q) => setInsertParams(q, limiter.id, { gain: Math.round((gain + step) * 10) / 10 })); };

  return (
    <div className="mastering">
      <div className="ms-col">
        <section aria-labelledby={`${heading}chain`}>
          <h2 id={`${heading}chain`}>Chain</h2>
          <Seg label="End of the path" value={p.master.style} options={[{ value: 'classic', label: 'Classic' }, { value: 'clean', label: 'Clean' }]} onChange={(style) => api.update((q) => setMasterStyle(q, style))} />
          <p>{p.master.style === 'classic'
            ? 'Classic is how StageWrite 3 finished every song: after your effects, a gentle compressor and a limiter hold the level. Easy and safe, but it colours the sound, and it works on top of a limiter of your own.'
            : 'Clean adds nothing after your effects. What leaves the last one is what you hear and export, so put a limiter at the end or keep an eye on the clip light.'}</p>
          <Rack id="master" name="Master" actions={actions} />
          <Drive />
          <button type="button" className="btn ghost" onClick={() => { showEditor('mixer'); setUi({ trackId: 'master' }); }}>Show the master fader</button>
        </section>
      </div>

      <div className="ms-col">
        <section aria-labelledby={`${heading}presets`}>
          <h2 id={`${heading}presets`}>Starting points</h2>
          <select className="select" aria-label="Starting point" value={chosen} onChange={(e) => setChosen(e.target.value)}>{MASTER_PRESETS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          <p>{preset.about} How loud it gets depends on your song: set the drive and the ceiling afterwards.</p>
          <ol className="ms-steps">{chain.map((r) => <li key={r.type}><strong>{effectOf(r.type)!.name}</strong><span>{r.why}</span></li>)}</ol>
          <button type="button" className="btn" onClick={use}>{strip.inserts.length ? 'Replace the chain' : 'Use this chain'}</button>
        </section>

        <section aria-labelledby={`${heading}analysis`}>
          <h2 id={`${heading}analysis`}>Whole song</h2>
          {phase === 'running'
            ? <div className="ms-run" role="status"><progress max={1} value={share} aria-label="Measuring the song" /><button type="button" className="btn" onClick={cancelAnalysis}>Cancel</button></div>
            : <button type="button" className={`btn ${mine && !stale ? '' : 'primary'}`} onClick={() => void analyse(p)}>{mine ? 'Measure again' : 'Measure the song'}</button>}
          {phase === 'failed' && <p className="ms-bad" role="alert">The song could not be measured. {message}</p>}
          {!mine && phase !== 'running' && <p>Renders the whole song as an export would and reads its loudness and peaks. Nothing is changed.</p>}
          {mine && (
            <>
              {stale && <p className="ms-stale">The song has changed since this was measured.</p>}
              <table data-stale={stale || undefined}>
                <thead><tr><th scope="col"><span className="sr-only">Reading</span></th>{mine.before && <th scope="col">Without</th>}<th scope="col">{mine.before ? 'With' : 'Song'}</th></tr></thead>
                <tbody>{READINGS.map((r) => <tr key={r.label}><th scope="row" title={r.about}>{r.label} <small>{r.unit}</small></th>{mine.before && <td>{r.read(mine.before)}</td>}<td>{r.read(mine.after)}</td></tr>)}</tbody>
              </table>
              {mine.parts.length > 1 && (
                <table className="ms-parts" data-stale={stale || undefined}>
                  <caption>Loudness of each section</caption>
                  <tbody>{mine.parts.map((s, i) => <tr key={i}><th scope="row">{s.name}</th><td>{number(s.loudness)}</td></tr>)}</tbody>
                </table>
              )}
              {mine.after.truePeak > 0 ? <p className="ms-stale">The true peak is {number(mine.after.truePeak)} dB above full level. A 16- or 24-bit file cannot hold that: the peaks would be cut off, which can be heard as distortion.</p>
              : mine.after.truePeak > -0.5 && <p className="ms-stale">The true peak is close to full level. Streaming services may distort it when they convert the song; a ceiling of −1 dB is safer.</p>}
              {Math.abs(step) >= 0.5 && <button type="button" className="btn" title="Changes the input gain of the limiter by what is missing. Measure again afterwards." onClick={raise}>{step > 0 ? 'Raise' : 'Lower'} the limiter by {Math.abs(step).toFixed(1)} dB towards {aim} LUFS</button>}
              {lower > 0 && <button type="button" className="btn" title="Measure again afterwards." onClick={() => api.update((q) => setChannelVolume(q, 'master', q.master.volume * 10 ** (-lower / 20)))}>Turn the master fader down by {lower.toFixed(1)} dB towards {aim} LUFS</button>}
            </>
          )}
        </section>

      </div>

      <div className="ms-col meters"><LoudnessMeters /><Overs /></div>
      <div className="ms-col meters"><ShapeMeters /></div>
      <div className="ms-col meters">
        <Compare key={p.id} song={p} live={live} before={stale ? null : mine?.before ?? null} after={stale ? null : mine?.after ?? null} />
        <ReferenceTrack key={`${p.id}-reference`} />
      </div>
    </div>
  );
}

/** How hard the limiter at the end is driven, and where it stops. Nobody but the user decides how loud a song gets. */
function Drive() {
  const { api, project: p } = useStudio(), strip = stripOf(p, 'master');
  const last = [...strip.inserts].reverse().find((i) => i.type === 'limiter' && i.on), defs = effectOf('limiter')?.params ?? [];
  if (!last) return <div className="ms-drive"><p>No limiter is on, so there is no drive or ceiling to set.</p><button type="button" className="btn" disabled={insertsFull(p, 'master')} title={insertsFull(p, 'master') ? 'The chain is full' : 'Puts a limiter at the end of the chain. It changes nothing below its ceiling of −1 dB'} onClick={() => api.update((q) => addInserts(q, 'master', [newInsert('limiter', { gain: 0, ceiling: -1 })]))}>Add a limiter</button></div>;
  const knob = (id: string, name: string) => {
    const def = defs.find((d) => d.id === id);
    if (!def) return null;
    const turn = (v: number) => (q: Project) => setInsertParams(q, last.id, { [id]: v });
    return <ParamKnob key={`${last.id}-${id}`} def={{ ...def, name }} value={last.params[id] ?? def.def} held={isAutomated(p, 'master', `fx:${last.id}:${id}`) ? 'A line on the timeline moves this' : undefined} onPreview={(v) => preview(turn(v)(api.current()))} onCommit={(v, key) => preview(api.update(turn(v), { key }))} />;
  };
  return <div className="ms-drive" role="group" aria-label="Limiter at the end">{knob('gain', 'Drive')}{knob('ceiling', 'Ceiling')}<p>Drive makes the song louder and denser. The peaks are held at the ceiling. Turn the drive down when the kick pulls everything else with it.</p></div>;
}

/** Hear the song without its master effects. Only what this device plays changes, never the song. */
function Compare({ song, live, before, after }: { song: Project; live: boolean; before: Reading | null; after: Reading | null }) {
  const { api } = useStudio(), heading = useId();
  const level = useMaster(), region = useUi((s) => s.loopRegion), scope = useTransport((s) => s.scope), auditioning = useAudition((a) => a !== null), aside = useReference().on;
  const [match, setMatch] = useState(true);
  // Any edit, another loop or an audition puts the real song back, and then this no longer holds.
  const [bare, setBare] = useState<{ song: Project; region: typeof region; scope: typeof scope } | null>(null);
  const without = live && bare?.song === song && bare.region === region && bare.scope === scope && !auditioning && !aside;
  useEffect(() => audition.subscribe(() => { if (audition.get()) setBare(null); }), []);
  const canMatch = !!before && !!after, on = match && canMatch;
  const trim = !on ? 1 : without ? matchTrim(before.integrated, after.integrated) : matchTrim(after.integrated, before.integrated);

  useEffect(() => {
    if (!without) return;
    // An audition has a desk of its own, which must be left alone.
    const hear = () => { if (!audition.get()) preview(withoutMaster(song)); }, restore = () => { if (!audition.get()) preview(api.current()); };
    hear();
    // Pressing Play hands the engine the real song again.
    let was = engine.playing;
    const off = engine.subscribe(() => { if (engine.playing && !was) hear(); was = engine.playing; });
    return () => { off(); restore(); };
  }, [without, song, api]);
  useEffect(() => { engine.setMonitor(level * trim); return () => engine.setMonitor(level); }, [level, trim]);

  return (
    <section aria-labelledby={heading}>
      <h2 id={heading}>Before and after</h2>
      {live ? <Seg label="Hear the song" value={without ? 'before' : 'after'} options={[{ value: 'before', label: 'Without chain' }, { value: 'after', label: 'With chain' }]} onChange={(v) => { hearReference(false); setBare(v === 'before' ? { song, region, scope } : null); }} />
        : <p>There is nothing to compare until an effect on the master is switched on.</p>}
      {canMatch && <Switch label="Match the levels" checked={match} onChange={setMatch} />}
      {live && <p>{canMatch
        ? on ? Math.abs(before.integrated - after.integrated) < 0.05 ? 'Both are equally loud, so nothing is turned down.' : `The louder one is turned down by ${Math.abs(before.integrated - after.integrated).toFixed(1)} dB here, so you judge the sound and not the level. The song and its export stay as they are.` : 'You hear each at its own level. The louder one nearly always seems better.'
        : 'Measure the song to match the levels of both. Without that, the louder one nearly always seems better.'}</p>}
    </section>
  );
}
