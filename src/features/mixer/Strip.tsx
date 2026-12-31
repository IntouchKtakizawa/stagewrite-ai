import { useState, type CSSProperties, type MouseEvent } from 'react';
import { useShows, useStudio } from '../../app/studio';
import { NumberField } from '../../components/NumberField';
import { TRIM_RANGE } from '../../state/daw';
import { IconChevron } from '../../components/Icons';
import { MenuButton, MenuPopup, type MenuItem } from '../../components/Menu';
import { laneOf, masterReset, removeLane, setInput, setLaneOn, stripOf } from '../../state/mixer';
import { LIMITS } from '../../state/project';
import type { Channel } from '../band/channels';
import { Fader } from '../band/Fader';
import { useMediaQuery } from '../../components/ui';
import { InlineName } from '../band/InlineName';
import { PanKnob } from '../band/Knob';
import { dbLabel, dbToGain, FADER_MARKS, gainToPos, panLabel } from '../band/taper';
import { TrackIcon } from '../band/icons';
import { howOf, useHold, type Chosen } from '../band/selection';
import type { useChannelActions } from '../band/useChannelActions';
import { LinkButton } from '../meters/LinkButton';
import { ClipLight, StereoMeter } from './Meter';
import { Rack } from './Rack';
import { modeItems, showLine, useAutomation, useMode, useWriting } from './useAutomation';
import { isWide, turnStrip, useView } from './view';

/** Levels of a new song, which a double-click goes back to. */
const RESET: Record<string, number> = { chords: 0.8, bass: 0.75, drums: 0.7, click: 0.5 };

/** Arming a track for recording. The strip shows the button only when it is given one. */
export interface RecordArm { armed: boolean; toggle: () => void; disabled?: string }

/** Fader, scale, meter and readout: the lower half of every strip. */
export function Level({ id, name, value, reset, onPreview, onCommit }: { id: string; name: string; value: number; reset: number; onPreview: (v: number) => void; onCommit: (v: number, key?: string) => void }) {
  const { api, project: p } = useStudio();
  const [draft, setDraft] = useState<number | null>(null);
  const line = useAutomation(id, 'volume'), mode = useMode(id), writing = useWriting(id), now = line.value ?? value;
  return (
    <>
      <div className="strip-level" data-learn={`${id}|volume`}>
        <div className="strip-scale" aria-hidden>{FADER_MARKS.map((db) => <span key={db} style={{ bottom: `${gainToPos(dbToGain(db)) * 100}%` }}>{-db}</span>)}</div>
        <Fader vertical value={now} reset={reset} label={`${name} volume`} held={line.held} onPreview={(v) => { if (!line.move(v)) onPreview(v); }} onCommit={(v, key) => { if (!line.tap(v)) onCommit(v, key); }} onLetGo={line.letGo} onShow={setDraft} />
        <StereoMeter id={id} />
      </div>
      <div className="strip-read">
        {line.automated || mode !== 'read'
          ? <MenuButton className={`strip-db held ${writing ? 'writing' : ''}`} label={`Automation of ${name}`} title={line.automated ? 'A line of automation moves this fader' : 'Moves of this channel are kept while the song plays'} items={[
            ...modeItems(api, [id], mode),
            { id: 'show', label: 'Show the line', rule: true, run: () => showLine(p.id, id, 'volume') },
            ...(line.automated ? [
              { id: 'off', label: 'Turn the line off', run: () => api.update((q) => { const l = laneOf(q, id, 'volume'); return l ? setLaneOn(q, l.id, false) : q; }) },
              { id: 'delete', label: 'Delete the line', danger: true, run: () => api.update((q) => { const l = laneOf(q, id, 'volume'); return l ? removeLane(q, l.id) : q; }) },
            ] : []),
          ]}>{mode !== 'read' && <b title={mode}>{mode[0].toUpperCase()}</b>}{dbLabel(draft ?? now)}</MenuButton>
          : <output className="strip-db" aria-label={`${name} level in decibels`}>{dbLabel(draft ?? now)}</output>}
        <ClipLight id={id} name={name} />
      </div>
    </>
  );
}

/** Pan of a channel, which a line may move as well. */
function StripPan({ id, name, pan, actions: a }: { id: string; name: string; pan: number; actions: ReturnType<typeof useChannelActions> }) {
  const line = useAutomation(id, 'pan'), [draft, setDraft] = useState<number | null>(null), now = line.value === null ? pan : line.value * 2 - 1;
  return (<>
    <PanKnob value={now} label={`${name} pan`} held={line.held} onPreview={(v) => { if (!line.move((v + 1) / 2)) a.previewPan(id, v); }} onCommit={(v, key) => { if (!line.tap((v + 1) / 2)) a.setPan(id, v, key); }} onLetGo={line.letGo} onShow={setDraft} />
    <small aria-hidden className={line.automated ? 'auto' : undefined}>{panLabel(draft ?? now)}</small>
  </>);
}

const decibels = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
/** What comes before the first effect: a level, and the wave turned over. */
function InputRow({ id, name }: { id: string; name: string }) {
  const { api, project: p } = useStudio(), { trim = 0, invert = false } = stripOf(p, id);
  return (
    <div className="strip-input">
      <span aria-hidden>In</span>
      <NumberField className="strip-trim" label={`Input level of ${name} in decibels`} value={trim} min={-TRIM_RANGE} max={TRIM_RANGE} step={0.1} coarse={0.5} format={decibels} parse={(t) => { const n = parseFloat(t.replace('−', '-')); return Number.isNaN(n) ? null : n; }}
        onChange={(v, gesture) => api.update((q) => setInput(q, id, { trim: v }), { key: `trim-${id}-${gesture}` })} />
      <button type="button" className="strip-invert" aria-pressed={invert} aria-label={`Reverse the polarity of ${name}`} title="Turn the wave upside down, for two microphones that cancel each other" onClick={() => api.update((q) => setInput(q, id, { invert: !invert }))}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="7.500" /><path d="M5 19L19 5" /></svg>
      </button>
    </div>
  );
}

/** The edge of a folder among the strips. It folds them away here and on the timeline. */
export function StackTab({ channel: c, actions: a, chosen }: { channel: Channel; actions: ReturnType<typeof useChannelActions>; chosen: Chosen }) {
  return (
    <div className="strip-stack" style={{ '--c': c.colour } as CSSProperties} role="group" aria-label={`Folder ${c.name}`} data-stack={c.id}>
      <button type="button" className="strip-fold" aria-expanded={!c.closed} aria-label={`${c.closed ? 'Unfold' : 'Fold'} ${c.name}`} title={c.closed ? 'Unfold' : 'Fold'} onClick={() => a.fold(c.id, !c.closed)}><IconChevron size={13} /></button>
      <button type="button" className="strip-stack-name" title={`Choose the ${c.sound} of ${c.name}`} onClick={() => chosen.all(c.members!)}>{c.name}</button>
      <LinkButton id={c.id} name={c.name} link={a.link} />
    </div>
  );
}

export function Strip({ channel: c, pan, selected, actions: a, chosen, arm }: { channel: Channel; pan: number | null; selected: boolean; actions: ReturnType<typeof useChannelActions>; chosen: Chosen; arm?: RecordArm }) {
  const { project: p } = useStudio(), advanced = useShows('advanced');
  const view = useView(), wide = isWide(view, c.id), picked = chosen.has(c.id), master = c.id === 'master';
  const [renaming, setRenaming] = useState(false);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const strip = stripOf(p, c.id), extras = strip.inserts.length + strip.sends.length;
  const fixed = master;
  // Once it is there it stays, so that a drag through 0 does not take it out of the hand.
  const [input, keepInput] = useState(false);
  if (!input && (strip.trim || strip.invert)) keepInput(true);
  const coarse = useMediaQuery('(pointer: coarse)');
  const hold = useHold(() => { if (!master) chosen.choose(c.id, 'toggle'); });
  const select = (e: MouseEvent) => { if (hold.skip()) return; const how = master ? 'only' : howOf(e); chosen.choose(c.id, how === 'only' && !master && coarse && chosen.ids.length ? 'toggle' : how); };
  const context = (e: MouseEvent) => {
    e.preventDefault();
    if (!master && hold.byTouch(e)) return;
    if (!picked) chosen.choose(c.id, 'only');
    const r = e.currentTarget.getBoundingClientRect();
    setMenu(e.clientX ? new DOMRect(e.clientX, e.clientY, 0, 0) : new DOMRect(r.left, r.top + 30, 0, 0));
  };
  const items = (): MenuItem[] => { const [first, ...rest] = a.menuItems(c.id, () => setRenaming(true)); return [{ id: 'turn', label: wide ? 'Narrow strip' : 'Wide strip', run: () => turnStrip(c.id) }, { ...first, rule: true }, ...rest]; };
  const sounds = a.soundItems(c.id);
  return (
    <div className={`strip ${wide ? 'wide' : ''} ${selected ? 'selected' : ''} ${picked ? 'picked' : ''} ${master ? 'master' : ''}`} style={{ '--c': c.colour } as CSSProperties} role="group" aria-label={c.name} data-channel={c.id} {...hold.handlers} onContextMenu={context}>
      {renaming
        ? <InlineName value={c.name} max={LIMITS.trackName} label={c.sound === 'Bus' ? 'Bus name' : 'Track name'} onDone={(name) => { if (name) a.rename(c.id, name); setRenaming(false); }} />
        : <button type="button" className="strip-name" aria-pressed={selected || picked} title={`${c.name}${fixed ? '' : '. Double-click to rename. Shift, Cmd or Ctrl and a click choose several'}`} onClick={select} onDoubleClick={fixed ? undefined : () => setRenaming(true)}>{c.name}</button>}
      {sounds.length ? <MenuButton className="strip-sound" label={master ? `Finish of the song: ${c.sound}` : `${c.name} sound: ${c.sound}`} title={master ? `Finish: ${c.sound}` : c.sound} items={sounds}><TrackIcon id={c.icon} size={13} /><span>{c.sound}</span></MenuButton> : <div className="strip-sound strip-note">{c.sound}</div>}
      {wide ? (master ? <Rack id={c.id} name={c.name} actions={a} /> : <div className="strip-rack">{(advanced || input) && <InputRow id={c.id} name={c.name} />}<Rack id={c.id} name={c.name} actions={a} /></div>)
        : <button type="button" className="strip-more" aria-label={`Show the effects and sends of ${c.name}`} title="Show the effects and sends" onClick={() => turnStrip(c.id)}>{extras ? `${extras} FX` : 'FX'}{(strip.trim || strip.invert) && ', In'}</button>}
      <div className="strip-pan" data-learn={pan === null ? undefined : `${c.id}|pan`}>
        {pan !== null && <StripPan id={c.id} name={c.name} pan={pan} actions={a} />}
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
