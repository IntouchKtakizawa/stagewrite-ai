import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { engine } from '../../audio/engine';
import { setUi, useStudio } from '../../app/studio';
import { MenuButton, MenuPopup } from '../../components/Menu';
import { LIMITS, updatePlayback } from '../../state/project';
import { listChannels, type Channel } from './channels';
import { Fader } from './Fader';
import { InlineName } from './InlineName';
import { PanKnob } from './Knob';
import { MASTER_DEFAULT, setMaster, useMaster } from './master';
import { hasChannelMeters, useMeter } from './meters';
import { dbLabel, dbToGain, FADER_MARKS, gainToPos, panLabel } from './taper';
import { useChannelActions, useSelectedChannel } from './useChannelActions';
import './band.css';

/** Levels of a new song, which a double-click goes back to. */
const RESET: Record<string, number> = { chords: 0.8, bass: 0.75, drums: 0.7, click: 0.5 };

function Meter({ id }: { id: string }) { return <div className="strip-meter" ref={useMeter(id)} aria-hidden />; }

/** Fader, scale, meter and readout: the lower half of every strip. */
function Level({ id, name, value, reset, meter, onPreview, onCommit }: { id: string; name: string; value: number; reset: number; meter: boolean; onPreview: (v: number) => void; onCommit: (v: number, key?: string) => void }) {
  const [draft, setDraft] = useState<number | null>(null);
  return (
    <>
      <div className="strip-level">
        <div className="strip-scale" aria-hidden>{FADER_MARKS.map((db) => <span key={db} style={{ bottom: `${gainToPos(dbToGain(db)) * 100}%` }}>{-db}</span>)}</div>
        <Fader vertical value={value} reset={reset} label={`${name} volume`} onPreview={onPreview} onCommit={onCommit} onShow={setDraft} />
        {meter && <Meter id={id} />}
      </div>
      <output className="strip-db" aria-label={`${name} level in decibels`}>{dbLabel(draft ?? value)}</output>
    </>
  );
}

function Strip({ channel: c, pan, selected, actions: a }: { channel: Channel; pan: number | null; selected: boolean; actions: ReturnType<typeof useChannelActions> }) {
  const [renaming, setRenaming] = useState(false);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [panDraft, setPanDraft] = useState<number | null>(null);
  const select = () => setUi({ trackId: c.id });
  const context = (e: MouseEvent) => {
    e.preventDefault();
    select();
    const r = e.currentTarget.getBoundingClientRect();
    setMenu(e.clientX ? new DOMRect(e.clientX, e.clientY, 0, 0) : new DOMRect(r.left, r.top + 30, 0, 0));
  };
  return (
    <div className={`strip ${selected ? 'selected' : ''}`} style={{ '--c': c.colour } as CSSProperties} role="group" aria-label={c.name} data-channel={c.id} onContextMenu={context}>
      {renaming
        ? <InlineName value={c.name} max={LIMITS.trackName} label="Track name" onDone={(name) => { if (name) a.rename(c.id, name); setRenaming(false); }} />
        : <button type="button" className="strip-name" aria-pressed={selected} title={c.band ? c.name : `${c.name}. Double-click to rename`} onClick={select} onDoubleClick={c.band ? undefined : () => setRenaming(true)}>{c.name}</button>}
      <MenuButton className="strip-sound" label={`${c.name} sound: ${c.sound}`} title={c.sound} items={a.soundItems(c.id)}><span>{c.sound}</span></MenuButton>
      {pan === null ? <div className="strip-pan" /> : (
        <div className="strip-pan">
          <PanKnob value={pan} label={`${c.name} pan`} onPreview={(v) => a.previewPan(c.id, v)} onCommit={(v, key) => a.setPan(c.id, v, key)} onShow={setPanDraft} />
          <small aria-hidden>{panLabel(panDraft ?? pan)}</small>
        </div>
      )}
      <div className="strip-ms">
        <button type="button" className="ms mute" aria-pressed={c.mute} aria-label={`Mute ${c.name}`} title="Mute" onClick={() => a.toggle(c.id, 'mute')}>M</button>
        <button type="button" className="ms solo" aria-pressed={c.solo} aria-label={`Solo ${c.name}`} title="Solo" onClick={() => a.toggle(c.id, 'solo')}>S</button>
      </div>
      <Level id={c.id} name={c.name} value={c.volume} reset={RESET[c.id] ?? 0.8} meter={hasChannelMeters()} onPreview={(v) => a.previewVolume(c.id, v)} onCommit={(v, key) => a.setVolume(c.id, v, key)} />
      {menu && <MenuPopup items={a.menuItems(c.id, () => setRenaming(true))} anchor={menu} label={`${c.name} menu`} onClose={() => setMenu(null)} />}
    </div>
  );
}

const Plain = ({ name, note, className, children }: { name: string; note: ReactNode; className?: string; children: ReactNode }) => (
  <div className={`strip ${className ?? ''}`} role="group" aria-label={name}>
    <div className="strip-name">{name}</div>
    {note}
    {children}
  </div>
);

export function Mixer() {
  const { api, project: p } = useStudio();
  const actions = useChannelActions();
  const selectedId = useSelectedChannel();
  const master = useMaster();
  const list = useRef<HTMLDivElement>(null);
  const channels = listChannels(p);
  const pb = p.playback;

  // Choosing a track elsewhere brings its strip into view.
  useEffect(() => {
    const el = list.current;
    const strip = el && [...el.children].find((x) => (x as HTMLElement).dataset.channel === selectedId) as HTMLElement | undefined;
    if (!el || !strip) return;
    if (strip.offsetLeft < el.scrollLeft) el.scrollLeft = strip.offsetLeft;
    else if (strip.offsetLeft + strip.offsetWidth > el.scrollLeft + el.clientWidth) el.scrollLeft = strip.offsetLeft + strip.offsetWidth - el.clientWidth;
  }, [selectedId]);

  return (
    <div className="mixer">
      <div className="mix-strips" ref={list}>
        {channels.map((c) => <Strip key={c.id} channel={c} pan={p.tracks.find((t) => t.id === c.id)?.pan ?? null} selected={c.id === selectedId} actions={actions} />)}
        <Plain name="Click" note={<><div className="strip-sound strip-note">Metronome</div><div className="strip-pan" /></>}>
          <div className="strip-ms"><button type="button" className="ms solo" aria-pressed={pb.metronome} aria-label="Metronome" title="Play the click with the song" onClick={() => api.update((prev) => updatePlayback(prev, { metronome: !prev.playback.metronome }))}>{pb.metronome ? 'On' : 'Off'}</button></div>
          <Level id="click" name="Click" value={pb.mix.click} reset={RESET.click} meter={hasChannelMeters()} onPreview={(v) => actions.previewVolume('click', v)} onCommit={(v, key) => actions.setVolume('click', v, key)} />
        </Plain>
      </div>
      <Plain name="Master" className="master" note={<><div className="strip-sound strip-note" title="Kept on this device, not in the song">All channels</div><div className="strip-pan" /><div className="strip-ms" /></>}>
        <Level id="master" name="Master" value={master} reset={MASTER_DEFAULT} meter onPreview={(v) => engine.setMonitor(v)} onCommit={(v) => setMaster(v)} />
      </Plain>
    </div>
  );
}
