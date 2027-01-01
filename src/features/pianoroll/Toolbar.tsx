import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { isMac, runCommand, useCommand, withKey } from '../../app/commands';
import { setUi, useShows, useStudio, useUi } from '../../app/studio';
import { noteTracks } from '../../state/schema';
import { IconChevron, IconMagnet, IconMore, IconPencil, IconPointer, IconTrash } from '../../components/Icons';
import { MenuButton, type MenuItem } from '../../components/Menu';
import { prettySymbol } from '../../components/ui';
import { useNames } from '../../app/names';
import { MODES, noteName, QUALITIES } from '../../music/theory';
import { GRID_VALUES, type GridValue } from '../../music/timing';
import {
  IconBend, IconFit, IconGhosts, IconMidi, IconQuantise, IconRecord, IconScaleRows, IconTools, IconVelocity, IconZoomIn, IconZoomOut,
} from './icons';
import { LengthSelect } from './LengthSelect';
import { arm as setArmed, useLive } from '../perform/live';
import { setLane, useLane } from '../perform/lane';
import { askMidi, useRecordItems } from '../perform/recordItems';
import { disconnectMidi, useMidi } from './midi';
import { getRoll, setRoll, UNSEEN, useRoll, type PanelId } from './store';
import { STAMP_QUALITIES, type Stamp } from './tools/chords';
import { panelPart, TOOLS } from './tools/panel';
import type { otherParts } from './tools/parts';
import { isItem, useCommandButtons } from './useCommandButtons';

interface Props { cramped: boolean; /** Name of the chord that the selected notes make. */ chord: string | null; others: ReturnType<typeof otherParts>; /** False where the rows are sounds and not notes. */ melodic: boolean }

export function Toolbar({ cramped, chord, others, melodic }: Props) {
  const quantiser = useCommand('notes.quantise'), studio = useShows('studio');
  const { api, project: p, section, track, toast } = useStudio();
  const grid = useUi((s) => s.grid);
  const snap = useUi((s) => s.snap);
  const { tool, velocity, stamp, inversion, stay, ghosts, unseen, panel, grooves, groove } = useRoll(), { key, flats } = useNames();
  const midi = useMidi();
  const armed = useLive((s) => s.armed);
  const recordItems = useRecordItems();
  const lane = useLane().open;
  const { item, button } = useCommandButtons();
  const bar = useRef<HTMLDivElement>(null);
  // How much fits: 3 is everything, 0 is a phone. What does not fit is in the last menu.
  const [room, setRoom] = useState(3);
  const [tight, setTight] = useState(false);
  useEffect(() => {
    const el = bar.current!;
    const measure = () => {
      const units = el.clientWidth / (el.querySelector<HTMLElement>('.icon-btn')?.offsetHeight || 28) - (matchMedia('(pointer: coarse)').matches ? 1 : 0); // Narrow buttons are full size for a finger.
      setTight(units < 8);
      setRoom(units >= 36 ? 3 : units >= 28.5 ? 2 : units >= 20 ? 1 : 0);
    };
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const gridLabel = GRID_VALUES.find((g) => g.value === grid)!.label;
  const open = (id: PanelId) => { if (track) setRoll({ panel: getRoll().panel?.id === id ? null : { id, part: panelPart(section.id, track.id) } }); };

  const arm = async () => {
    if (armed) { setArmed(false); return; }
    if (await askMidi(toast)) setArmed(true);
  };
  /**
   * Clicking a switch leaves the keyboard with the grid. Otherwise the next press of Space would work the
   * switch again instead of the transport, so arming Record and starting to play would disarm it.
   */
  const keepFocus = (e: MouseEvent) => {
    const button = (e.target as Element).closest('button');
    if (!button?.hasAttribute('aria-pressed') || !bar.current?.contains(button)) return;
    e.preventDefault();
    bar.current.parentElement?.querySelector<HTMLElement>('[role="application"]')?.focus({ preventScroll: true });
  };
  const midiTitle = midi.status === 'on' ? (midi.inputs.length ? `Playing from ${midi.inputs.join(', ')}. Click to disconnect` : 'Connected. Plug in a MIDI keyboard') : 'Play from a MIDI keyboard';

  const places: MenuItem[] = [
    ...noteTracks(p).map((t) => ({ id: t.id, label: t.name, checked: t.id === track?.id, run: () => setUi({ trackId: t.id }) })),
    ...p.sections.map((s, i) => ({ id: s.id, label: s.name, checked: s.id === section.id, rule: i === 0, run: () => { api.update((prev) => (prev.activeSection === i ? prev : { ...prev, activeSection: i }), { record: false }); } })),
  ];
  const keyName = `${prettySymbol(noteName(key.tonic, flats))} ${MODES[key.mode].label.toLowerCase()}`;
  const pencil = (id: Stamp, label: string, rule = false): MenuItem => ({ id, label, checked: melodic ? stamp === id : id === 'note', disabled: !melodic && id !== 'note', rule, run: () => setRoll({ stamp: id, tool: 'draw' }) });
  const fixed = STAMP_QUALITIES.map((q): MenuItem => pencil(`q:${q}`, prettySymbol(`${QUALITIES[q].name[0].toUpperCase()}${QUALITIES[q].name.slice(1)}`)));
  const adds: MenuItem[] = [
    pencil('note', 'Single notes'), pencil('key3', `Chords of ${keyName}`, true), pencil('key4', `Seventh chords of ${keyName}`), pencil('song', 'The chord written there'),
    { id: 'fixed', label: 'Other chords', disabled: !melodic, items: fixed },
    { id: 'inversion', label: 'Inversion', disabled: !melodic, items: ['Root position', 'First inversion', 'Second inversion'].map((label, i) => ({ id: `inv${i}`, label, checked: inversion === i, run: () => setRoll({ inversion: i }) })) },
  ];
  const scales: MenuItem[] = [item('view.scale'), item('notes.stay'), item('notes.toScale', true)].filter(isItem);
  const behind: MenuItem[] = [
    item('view.ghosts'),
    ...others.map((o, i) => ({ id: o.id, label: o.name, checked: ghosts && !unseen.includes(o.id), rule: i === 0, run: () => setRoll(!ghosts ? { ghosts: true, unseen: unseen.filter((x) => x !== o.id) } : { unseen: unseen.includes(o.id) ? unseen.filter((x) => x !== o.id) : [...unseen, o.id].slice(-UNSEEN) }) })),
  ].filter(isItem);
  const tools: MenuItem[] = [...TOOLS.map((t) => item(`notes.${t.id}`)), item('notes.touch'), item('notes.legato', true), item('notes.split'), item('notes.chords', true), item('notes.arp')].filter(isItem);
  const more: MenuItem[] = [
    ...(room < 1 ? [
      { id: 'tools', label: 'Note tools', items: tools }, { id: 'quantise', label: 'Quantise options…', run: () => open('quantise') }, { id: 'adds', label: 'What the pencil adds', items: adds },
      item('edit.selectAll', true), item('edit.cut'), item('edit.copy'), item('edit.paste'), item('edit.duplicate'), item('notes.octaveUp', true), item('notes.octaveDown'), item('notes.scaleUp'), item('notes.scaleDown'),
    ] : []),
    ...(room < 2 ? [{ id: 'scales', label: 'Scale', items: scales, rule: true }, { id: 'behind', label: 'Other tracks', items: behind }, item('view.velocity'), { id: 'lane', label: 'Pedal and wheel lane', checked: lane, run: () => setLane({ open: !lane }) }] : []),
    item('roll.follow'),
    ...(room < 3 ? [item('view.zoomIn', true), item('view.zoomOut'), item('view.fit')] : []), item('view.taller', room === 3), item('view.shorter'),
    ...(room < 1 ? [
      { id: 'midi', label: 'MIDI keyboard', checked: midi.status === 'on', rule: true, run: () => { if (midi.status === 'on') { setArmed(false); disconnectMidi(); } else void askMidi(toast); } },
      { id: 'arm', label: 'Record while playing', checked: armed, run: () => { void arm(); } },
      ...recordItems,
    ] : []),
    item('notes.louder', true), item('notes.softer'), item('notes.loop'),
  ].filter(isItem);

  return (
    <div className="pr-bar" ref={bar} role="toolbar" aria-label="Piano roll tools" data-room={room} data-tight={tight || undefined} onMouseDown={keepFocus}>
      <MenuButton items={places} label={`${track?.name ?? 'Track'} in ${section.name}. Choose track and section`} title="Choose track and section" className="btn ghost pr-place">
        <i className="pr-swatch" style={{ background: `var(--track-${Math.max(0, p.tracks.findIndex((t) => t.id === track?.id)) % 8})` }} />
        <span className="pr-place-name">{track?.name}</span>{room > 1 && <span className="pr-place-section">{section.name}</span>}
      </MenuButton>
      <div className="seg pr-tools" role="group" aria-label="Tool">
        <button type="button" aria-label="Select tool" title={`${withKey('Select', 'notes.select', 'V')}: drag over notes to select, double-click to add or delete`} aria-pressed={tool === 'select'} onClick={() => setRoll({ tool: 'select' })}><IconPointer size={16} /></button>
        <button type="button" aria-label="Draw tool" title={`${withKey('Draw', 'notes.draw', 'B')}: click or drag to add notes, right-drag to erase`} aria-pressed={tool === 'draw'} onClick={() => setRoll({ tool: 'draw' })}><IconPencil size={16} /></button>
      </div>
      {room > 0 && <MenuButton items={adds} label="What the pencil adds" title={melodic && stamp !== 'note' ? 'The pencil adds chords' : 'What the pencil adds'} className={`icon-btn pr-caret ${melodic && stamp !== 'note' ? 'on' : ''}`}><IconChevron size={13} /></MenuButton>}
      {room > 0 && <span className="pr-rule" />}
      <button type="button" className="icon-btn" aria-label="Snap to grid" aria-pressed={snap} title={`Snap to grid. Hold ${isMac ? '⌘' : 'Ctrl'} while dragging to place freely, out of the scale too`} onClick={() => setUi({ snap: !snap })}><IconMagnet size={18} /></button>
      <select className="select pr-grid-select" aria-label="Grid" title="Grid" value={grid} onChange={(e) => setUi({ grid: e.target.value as GridValue })}>
        {GRID_VALUES.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
      </select>
      {room === 3 && <div className="pr-length"><LengthSelect /></div>}
      {room > 0 && <div className="pr-split">
        <button type="button" className={room > 1 ? 'btn ghost' : 'icon-btn'} aria-label="Quantise" title={withKey(`Quantise to ${groove ? grooves.find((g) => g.id === groove)?.name : gridLabel}`, 'notes.quantise', 'Q')} disabled={quantiser?.enabled === false} onClick={() => runCommand('notes.quantise')}><IconQuantise />{room > 1 && 'Quantise'}</button>
        <button type="button" className="icon-btn pr-caret" aria-label="Quantise options" title="Quantise options" aria-haspopup="dialog" aria-expanded={panel?.id === 'quantise'} data-panel="quantise" onClick={() => open('quantise')}><IconChevron size={13} /></button>
      </div>}
      {room > 0 && studio && <span className="pr-anchor" data-panel="strum chop arpeggiate flam humanise chords arp touch"><MenuButton items={tools} label="Note tools" className={room > 1 ? 'btn ghost' : 'icon-btn'}><IconTools />{room > 1 && 'Tools'}</MenuButton></span>}
      {track?.arp && room > 0 && <button type="button" className="btn ghost pr-arp" aria-label="Arpeggiator is on" title="Arpeggiator is on: held notes are played one after another" onClick={() => open('arp')}>Arp</button>}
      {room < 2 && button('edit.delete', () => <IconTrash size={18} />, 'select notes first')}
      {room > 1 && <><span className="pr-rule" />
        <MenuButton items={scales} label="Scale" title={melodic && stay ? `Notes stay in ${keyName}` : 'Scale'} className={`icon-btn ${melodic && stay ? 'on' : ''}`}><IconScaleRows /></MenuButton>
        {studio && <MenuButton items={behind} label="Notes of other tracks"><IconGhosts /></MenuButton>}
        {(studio || velocity) && <button type="button" className="icon-btn" aria-label="Velocity lane" aria-pressed={velocity} title={cramped && velocity ? 'Velocity lane: make the editor taller to see it' : 'Velocity lane'} onClick={() => setRoll({ velocity: !velocity })}><IconVelocity /></button>}
        {(studio || lane) && <button type="button" className="icon-btn" aria-label="Pedal and wheel lane" aria-pressed={lane} title="Pedal and wheel lane" onClick={() => setLane({ open: !lane })}><IconBend /></button>}</>}
      {room > 0 && <><span className="pr-rule" />
        <button type="button" className="icon-btn" aria-label="MIDI keyboard" aria-pressed={midi.status === 'on'} title={midiTitle} disabled={midi.status === 'asking'} onClick={() => { if (midi.status === 'on') { setArmed(false); disconnectMidi(); } else void askMidi(toast); }}><IconMidi /></button>
        <button type="button" className="icon-btn pr-record" aria-label="Record" aria-pressed={armed} title={armed ? 'Recording is on: press play and play your MIDI keyboard' : 'Record from a MIDI keyboard while the song plays'} onClick={() => { void arm(); }}><IconRecord /></button>
        <MenuButton items={recordItems} label="Recording options" className="icon-btn pr-caret"><IconChevron size={13} /></MenuButton></>}
      <span className="pr-space">{chord && room > 0 && <output className="pr-chord" aria-hidden title="The chord that the selected notes make">{chord}</output>}</span>
      {room === 3 && <>{button('view.zoomOut', IconZoomOut)}{button('view.zoomIn', IconZoomIn)}{button('view.fit', IconFit)}</>}
      <span className="pr-anchor" data-panel="more"><MenuButton items={more} label="More piano roll commands"><IconMore size={18} /></MenuButton></span>
    </div>
  );
}
