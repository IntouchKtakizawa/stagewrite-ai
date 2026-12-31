import { useState, type CSSProperties, type MouseEvent } from 'react';
import { setUi, useStudio } from '../../app/studio';
import { MenuButton, MenuPopup, type MenuItem } from '../../components/Menu';
import { isAutomated, laneOf, masterReset, removeLane, setLaneOn, stripOf } from '../../state/mixer';
import { LIMITS } from '../../state/project';
import type { Channel } from '../band/channels';
import { Fader } from '../band/Fader';
import { InlineName } from '../band/InlineName';
import { PanKnob } from '../band/Knob';
import { dbLabel, dbToGain, FADER_MARKS, gainToPos, panLabel } from '../band/taper';
import type { useChannelActions } from '../band/useChannelActions';
import { ClipLight, StereoMeter } from './Meter';
import { Rack } from './Rack';
import { isWide, pick, turnStrip, useView } from './view';

/** Levels of a new song, which a double-click goes back to. */
const RESET: Record<string, number> = { chords: 0.8, bass: 0.75, drums: 0.7, click: 0.5 };
const HELD = 'A line of automation moves this. Turn the line off to set it by hand.';

/** Arming a track for recording. The strip shows the button only when it is given one. */
export interface RecordArm { armed: boolean; toggle: () => void; disabled?: string }

/** Fader, scale, meter and readout: the lower half of every strip. */
export function Level({ id, name, value, reset, onPreview, onCommit }: { id: string; name: string; value: number; reset: number; onPreview: (v: number) => void; onCommit: (v: number, key?: string) => void }) {
  const { api, project: p } = useStudio();
  const [draft, setDraft] = useState<number | null>(null);
  const held = isAutomated(p, id, 'volume');
  return (
    <>
      <div className="strip-level" data-learn={`${id}|volume`}>
        <div className="strip-scale" aria-hidden>{FADER_MARKS.map((db) => <span key={db} style={{ bottom: `${gainToPos(dbToGain(db)) * 100}%` }}>{-db}</span>)}</div>
        <Fader vertical value={value} reset={reset} label={`${name} volume`} held={held ? HELD : undefined} onPreview={onPreview} onCommit={onCommit} onShow={setDraft} />
        <StereoMeter id={id} />
      </div>
      <div className="strip-read">
        {held
          ? <MenuButton className="strip-db held" label={`Automation of ${name} volume`} title={HELD} items={[
            { id: 'off', label: 'Turn the line off', run: () => api.update((q) => { const l = laneOf(q, id, 'volume'); return l ? setLaneOn(q, l.id, false) : q; }) },
            { id: 'delete', label: 'Delete the line', danger: true, run: () => api.update((q) => { const l = laneOf(q, id, 'volume'); return l ? removeLane(q, l.id) : q; }) },
          ]}>Auto</MenuButton>
          : <output className="strip-db" aria-label={`${name} level in decibels`}>{dbLabel(draft ?? value)}</output>}
        <ClipLight id={id} name={name} />
      </div>
    </>
  );
}

export function Strip({ channel: c, pan, selected, actions: a, arm }: { channel: Channel; pan: number | null; selected: boolean; actions: ReturnType<typeof useChannelActions>; arm?: RecordArm }) {
  const { project: p } = useStudio();
  const view = useView(), wide = isWide(view, c.id), picked = view.picked.has(c.id), master = c.id === 'master';
  const [renaming, setRenaming] = useState(false);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [panDraft, setPanDraft] = useState<number | null>(null);
  const strip = stripOf(p, c.id), extras = strip.inserts.length + strip.sends.length, panHeld = isAutomated(p, c.id, 'pan');
  const fixed = master;
  const select = (e: MouseEvent) => { if (!master && (e.shiftKey || e.metaKey || e.ctrlKey)) pick(c.id); else setUi({ trackId: c.id }); };
  const context = (e: MouseEvent) => {
    e.preventDefault();
    setUi({ trackId: c.id });
    const r = e.currentTarget.getBoundingClientRect();
    setMenu(e.clientX ? new DOMRect(e.clientX, e.clientY, 0, 0) : new DOMRect(r.left, r.top + 30, 0, 0));
  };
  const items = (): MenuItem[] => { const [first, ...rest] = a.menuItems(c.id, () => setRenaming(true)); return [{ id: 'turn', label: wide ? 'Narrow strip' : 'Wide strip', run: () => turnStrip(c.id) }, { ...first, rule: true }, ...rest]; };
  const sounds = a.soundItems(c.id);
  return (
    <div className={`strip ${wide ? 'wide' : ''} ${selected ? 'selected' : ''} ${picked ? 'picked' : ''} ${master ? 'master' : ''}`} style={{ '--c': c.colour } as CSSProperties} role="group" aria-label={c.name} data-channel={c.id} onContextMenu={context}>
      {renaming
        ? <InlineName value={c.name} max={LIMITS.trackName} label={c.sound === 'Bus' ? 'Bus name' : 'Track name'} onDone={(name) => { if (name) a.rename(c.id, name); setRenaming(false); }} />
        : <button type="button" className="strip-name" aria-pressed={selected} title={`${c.name}. ${fixed ? '' : 'Double-click to rename. '}${master ? '' : 'Shift-click to pick for a group'}`} onClick={select} onDoubleClick={fixed ? undefined : () => setRenaming(true)}>{c.name}{picked && <span className="sr-only">, picked for a group</span>}</button>}
      {sounds.length ? <MenuButton className="strip-sound" label={`${c.name} sound: ${c.sound}`} title={c.sound} items={sounds}><span>{c.sound}</span></MenuButton> : <div className="strip-sound strip-note">{c.sound}</div>}
      {wide ? <Rack id={c.id} name={c.name} actions={a} />
        : <button type="button" className="strip-more" aria-label={`Show the effects and sends of ${c.name}`} title="Show the effects and sends" onClick={() => turnStrip(c.id)}>{extras ? `${extras} FX` : 'FX'}</button>}
      <div className="strip-pan" data-learn={pan === null ? undefined : `${c.id}|pan`}>
        {pan !== null && <PanKnob value={pan} label={`${c.name} pan`} held={panHeld ? HELD : undefined} onPreview={(v) => a.previewPan(c.id, v)} onCommit={(v, key) => a.setPan(c.id, v, key)} onShow={setPanDraft} />}
        {pan !== null && <small aria-hidden>{panHeld ? 'Auto' : panLabel(panDraft ?? pan)}</small>}
      </div>
      {master ? <div className="strip-ms" /> : (
        <div className="strip-ms">
          <button type="button" className="ms mute" aria-pressed={c.mute} aria-label={`Mute ${c.name}`} title="Mute" onClick={() => a.toggle(c.id, 'mute')}>M</button>
          <button type="button" className="ms solo" aria-pressed={c.solo} aria-label={`Solo ${c.name}`} title="Solo" onClick={() => a.toggle(c.id, 'solo')}>S</button>
          {arm && <button type="button" className="ms arm" aria-pressed={arm.armed} disabled={!!arm.disabled} aria-label={`Arm ${c.name} for recording`} title={arm.disabled ?? 'Record on this track'} onClick={arm.toggle}>R</button>}
        </div>
      )}
      <Level id={c.id} name={c.name} value={c.volume} reset={master ? masterReset(p) : c.sound === 'Bus' ? 1 : RESET[c.id] ?? 0.8} onPreview={(v) => a.previewVolume(c.id, v)} onCommit={(v, key) => a.setVolume(c.id, v, key)} />
      {menu && <MenuPopup items={items()} anchor={menu} label={`${c.name} menu`} onClose={() => setMenu(null)} />}
    </div>
  );
}
