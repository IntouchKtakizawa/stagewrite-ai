import { lazy, Suspense, useEffect, useRef } from 'react';
import { engine } from '../../audio/engine';
import { useLayout } from '../../app/layout';
import { useShows, useStudio } from '../../app/studio';
import { IconPlus, IconX } from '../../components/Icons';
import { Seg } from '../../components/ui';
import { channelPan } from '../../state/mixer';
import { updatePlayback } from '../../state/project';
import { finishName } from '../mixer/finish';
import { useBounceJob } from '../mixer/bounceJob';
import { Level, StackTab, Strip, type RecordArm } from '../mixer/Strip';
import { modeItems, useModeOfAll } from '../mixer/useAutomation';
import { setAllWide, setView, useView } from '../mixer/view';
import { MenuButton } from '../../components/Menu';
import { hiddenIn } from '../../state/stacks';
import { listBuses, listRows, type Channel } from './channels';
import { Fader } from './Fader';
import { MASTER_DEFAULT, setMaster, useMaster } from './master';
import { MonitorButtons } from '../meters/Monitoring';
import { metersOf } from './meters';
import { useChosen } from './selection';
import { dbLabel } from './taper';
import { useChannelActions, useSelectedChannel } from './useChannelActions';
import './band.css';
import '../mixer/mixer.css';

const MetersPanel = lazy(() => import('../meters/MetersPanel').then((m) => ({ default: m.MetersPanel })));
const Mastering = lazy(() => import('../mixer/Mastering').then((m) => ({ default: m.Mastering })));

/** How loud this device plays. It is not in the song and not in what is exported. */
function Monitor() {
  const level = useMaster();
  return (
    <div className="monitor" title="How loud this device plays. It is not part of the song, and an export does not hear it.">
      <span>Monitor <small>(this device only)</small></span>
      <Fader value={level} reset={MASTER_DEFAULT} label="Monitor level, this device only" onPreview={(v) => engine.setMonitor(v)} onCommit={(v) => setMaster(v)} />
      <output>{dbLabel(level)}</output>
      <MonitorButtons />
    </div>
  );
}

export interface MixerProps {
  /** Gives the record button of an audio track. Without it, no strip has one. */
  recordArm?: (trackId: string) => RecordArm | undefined;
}

export function Mixer({ recordArm }: MixerProps) {
  const { api, project: p } = useStudio();
  const actions = useChannelActions();
  const selectedId = useSelectedChannel();
  const view = useView(), advanced = useShows('advanced'), page = advanced ? view.page : 'strips', job = useBounceJob(), phone = useLayout() === 'phone';
  const list = useRef<HTMLDivElement>(null);
  const pb = p.playback;
  const master: Channel = { id: 'master', name: 'Master', sound: finishName(p), colour: 'var(--text)', band: false, kind: 'bus', icon: 'wave', volume: p.master.volume, mute: false, solo: false };
  const rows = listRows(p), buses = listBuses(p), hidden = hiddenIn(p);
  const chosen = useChosen(selectedId, [...rows.filter((c) => c.kind !== 'stack'), ...buses].map((c) => c.id)), picked = chosen.ids;
  const channels = [...rows.filter((c) => c.kind !== 'stack'), ...buses].map((c) => c.id).concat('master'), mode = useModeOfAll(picked.length ? picked : channels);

  useEffect(() => { metersOf(p.id); }, [p.id]);
  // Choosing a track elsewhere brings its strip into view.
  useEffect(() => {
    const el = list.current;
    const strip = el && [...el.children].find((x) => (x as HTMLElement).dataset.channel === selectedId) as HTMLElement | undefined;
    if (!el || !strip) return;
    const bring = () => {
      if (strip.offsetLeft < el.scrollLeft) el.scrollLeft = strip.offsetLeft;
      else if (strip.offsetLeft + strip.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = strip.offsetLeft + strip.offsetWidth - el.clientWidth;
    };
    bring();
    // A panel that opens beside the mixer takes room from it.
    const watch = new ResizeObserver(bring);
    watch.observe(el);
    return () => watch.disconnect();
  }, [selectedId, p.buses.length, view.wide]);

  const show = (c: Channel) => <Strip key={c.id} channel={c} pan={channelPan(p, c.id)} selected={c.id === selectedId} actions={actions} chosen={chosen} arm={p.tracks.some((t) => t.id === c.id && t.kind === 'audio') ? recordArm?.(c.id) : undefined} />;
  const end = show(master);
  return (
    <div className="mixer">
      <div className="mix-bar">
        {advanced && <Seg label="Page of the mixer" value={page} options={[{ value: 'strips', label: 'Channels' }, { value: 'mastering', label: 'Mastering' }]} onChange={(to) => setView({ page: to })} />}
        {page === 'strips' && (
          <>
            <Seg label="Width of the strips" value={view.turned.size ? '' : view.wide ? 'wide' : 'narrow'} options={[{ value: 'wide', label: 'Wide' }, { value: 'narrow', label: 'Narrow' }]} onChange={(w) => setAllWide(w === 'wide')} />
            {advanced && <><button type="button" className="btn" disabled={actions.busesFull} title="Add a bus, which several channels can go through together" onClick={() => actions.createBus()}><IconPlus size={13} />Bus</button>
            <button type="button" className="btn" disabled={!picked.length || actions.busesFull} title={picked.length ? 'Send the chosen channels through a new bus' : 'Choose channels first: hold Shift, Cmd or Ctrl and click their names'} onClick={() => actions.group(picked)}>Group{picked.length > 0 && ` ${picked.length}`}</button></>}
            {picked.length > 0 && <MenuButton className="btn" label="What to do with the chosen channels" title="Mute, colour, folder, duplicate, delete" items={actions.manyItems(picked)}>Actions</MenuButton>}
            {picked.length > 0 && <button type="button" className="btn ghost" onClick={chosen.clear}>Done</button>}
            <MenuButton className={`btn ${mode === 'read' ? '' : 'on'}`} label={`Automation of ${picked.length ? 'the chosen channels' : 'all channels'}: ${mode ?? 'different'}`} title="Keep the moves of faders and knobs while the song plays" items={modeItems(api, picked.length ? picked : 'all', mode)}>Automation{mode !== 'read' && `: ${mode ?? 'mixed'}`}</MenuButton>
            {hidden.length > 0 && <MenuButton className="btn ghost" label={`${hidden.length} hidden ${hidden.length === 1 ? 'track' : 'tracks'}`} title="Tracks that play without being shown" items={actions.hiddenItems()}>{hidden.length} hidden</MenuButton>}
          </>
        )}
        {job && <div className="bounce-job" role="status"><span>Rendering {job.name}</span><progress max={1} value={job.share} aria-label="Rendering" /><button type="button" className="icon-btn" aria-label="Cancel the bounce" title="Cancel" onClick={job.cancel}><IconX size={14} /></button></div>}
        <button type="button" className="btn mix-meters" aria-pressed={view.meters} title="Loudness, stereo, spectrum and a reference track" onClick={() => setView({ meters: !view.meters })}>Meters</button>
        <Monitor />
      </div>
      <div className="mix-desk">
        {page === 'mastering' ? <Suspense fallback={null}><Mastering /></Suspense> : <>
          <div className="mix-strips" ref={list}>
            {rows.map((c) => (c.kind === 'stack' ? <StackTab key={c.id} channel={c} actions={actions} chosen={chosen} /> : show(c)))}
            <div className="strip click" role="group" aria-label="Click">
              <div className="strip-name">Click</div>
              <div className="strip-sound strip-note">Metronome</div>
              <div className="strip-blank" />
              <div className="strip-pan" />
              <div className="strip-ms"><button type="button" className="ms solo" aria-pressed={pb.metronome} aria-label="Metronome" title="Play the click with the song" onClick={() => api.update((prev) => updatePlayback(prev, { metronome: !prev.playback.metronome }))}>{pb.metronome ? 'On' : 'Off'}</button></div>
              <Level id="click" name="Click" value={pb.mix.click} reset={0.5} onPreview={(v) => actions.previewVolume('click', v)} onCommit={(v, key) => actions.setVolume('click', v, key)} />
            </div>
            {buses.map(show)}
            {phone && end}
          </div>
          {!phone && end}
        </>}
        {view.meters && <Suspense fallback={null}><MetersPanel /></Suspense>}
      </div>
    </div>
  );
}
