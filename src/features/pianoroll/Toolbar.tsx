import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { isMac, keyLabel, runCommand } from '../../app/commands';
import { setUi, useStudio, useUi } from '../../app/studio';
import { noteTracks } from '../../state/schema';
import { IconChevron, IconMagnet, IconMore, IconPencil, IconPointer, IconTrash } from '../../components/Icons';
import { MenuButton, type MenuItem } from '../../components/Menu';
import { GRID_VALUES, type GridValue } from '../../music/timing';
import {
  IconBend, IconFit, IconFollow, IconGhosts, IconMidi, IconQuantise, IconRecord, IconRowsShorter, IconRowsTaller, IconScaleRows, IconVelocity, IconZoomIn, IconZoomOut,
} from './icons';
import { LengthSelect } from './LengthSelect';
import { arm as setArmed, useLive } from '../perform/live';
import { setLane, useLane } from '../perform/lane';
import { askMidi, useRecordItems } from '../perform/recordItems';
import { disconnectMidi, useMidi } from './midi';
import { NoteOptions } from './NoteOptions';
import { setRoll, useRoll } from './store';
import { isItem, useCommandButtons } from './useCommandButtons';

interface Props { count: number; cramped: boolean }

export function Toolbar({ count, cramped }: Props) {
  const { api, project: p, section, track, toast } = useStudio();
  const grid = useUi((s) => s.grid);
  const snap = useUi((s) => s.snap);
  const { tool, velocity } = useRoll();
  const midi = useMidi();
  const armed = useLive((s) => s.armed);
  const recordItems = useRecordItems();
  const lane = useLane().open;
  const { item, button } = useCommandButtons();
  const bar = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const [options, setOptions] = useState<DOMRect | null>(null);
  // How much fits: 3 is everything, 0 is a phone. What does not fit is in the last menu.
  const [room, setRoom] = useState(3);
  const [tight, setTight] = useState(false);
  useEffect(() => {
    const el = bar.current!;
    const measure = () => {
      const units = el.clientWidth / (el.querySelector<HTMLElement>('.icon-btn')?.offsetHeight || 28);
      setTight(units < 11.5);
      setRoom(units >= 35 ? 3 : units >= 24 ? 2 : units >= 17 ? 1 : 0);
    };
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const closeOptions = useCallback((refocus: boolean) => { setOptions(null); if (refocus) opener.current?.focus(); }, []);
  const gridLabel = GRID_VALUES.find((g) => g.value === grid)!.label;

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
  const more: MenuItem[] = [
    ...(room < 1 ? [item('edit.selectAll'), item('edit.cut'), item('edit.copy'), item('edit.paste'), item('edit.duplicate'), item('notes.legato', true), item('notes.split'), item('notes.octaveUp'), item('notes.octaveDown'), item('notes.scaleUp'), item('notes.scaleDown')] : []),
    ...(room < 2 ? [item('view.scale', true), item('view.ghosts'), item('view.velocity'), { id: 'lane', label: 'Pedal and wheel lane', checked: lane, run: () => setLane({ open: !lane }) }, item('roll.follow')] : []),
    ...(room < 3 ? [item('view.zoomIn', true), item('view.zoomOut'), item('view.taller'), item('view.shorter'), item('view.fit')] : []),
    ...(room < 1 ? [
      { id: 'midi', label: 'MIDI keyboard', checked: midi.status === 'on', rule: true, run: () => { if (midi.status === 'on') { setArmed(false); disconnectMidi(); } else void askMidi(toast); } },
      { id: 'arm', label: 'Record while playing', checked: armed, run: () => { void arm(); } },
      ...recordItems,
    ] : []),
    item('notes.looseTime', true), item('notes.looseVelocity'), item('notes.louder'), item('notes.softer'), item('notes.loop'),
  ].filter(isItem);

  return (
    <div className="pr-bar" ref={bar} role="toolbar" aria-label="Piano roll tools" data-room={room} data-tight={tight || undefined} onMouseDown={keepFocus}>
      <MenuButton items={places} label={`${track?.name ?? 'Track'} in ${section.name}. Choose track and section`} title="Choose track and section" className="btn ghost pr-place">
        <i className="pr-swatch" style={{ background: `var(--track-${Math.max(0, p.tracks.findIndex((t) => t.id === track?.id)) % 8})` }} />
        <span className="pr-place-name">{track?.name}</span>{room > 1 && <span className="pr-place-section">{section.name}</span>}
      </MenuButton>
      <div className="seg pr-tools" role="group" aria-label="Tool">
        <button type="button" aria-label="Select tool" title={`Select (${keyLabel('V')}): drag over notes to select, double-click to add or delete`} aria-pressed={tool === 'select'} onClick={() => setRoll({ tool: 'select' })}><IconPointer size={16} /></button>
        <button type="button" aria-label="Draw tool" title={`Draw (${keyLabel('B')}): click or drag to add notes, right-drag to erase`} aria-pressed={tool === 'draw'} onClick={() => setRoll({ tool: 'draw' })}><IconPencil size={16} /></button>
      </div>
      {room > 0 && <span className="pr-rule" />}
      <button type="button" className="icon-btn" aria-label="Snap to grid" aria-pressed={snap} title={`Snap to grid. Hold ${isMac ? '⌘' : 'Ctrl'} while dragging to place freely`} onClick={() => setUi({ snap: !snap })}><IconMagnet size={18} /></button>
      <select className="select pr-grid-select" aria-label="Grid" title="Grid" value={grid} onChange={(e) => setUi({ grid: e.target.value as GridValue })}>
        {GRID_VALUES.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
      </select>
      {room === 3 && <div className="pr-length"><LengthSelect /></div>}
      <div className="pr-split">
        <button type="button" className={room > 1 ? 'btn ghost' : 'icon-btn'} aria-label="Quantise" aria-disabled={!count || undefined} title={count ? `Quantise to ${gridLabel} (Q)` : 'Quantise: select notes first'} onClick={() => runCommand('notes.quantise')}><IconQuantise />{room > 1 && 'Quantise'}</button>
        <button ref={opener} type="button" className="icon-btn pr-caret" aria-label="Quantise options" title="Quantise options" aria-haspopup="dialog" aria-expanded={!!options}
          onClick={() => setOptions((o) => (o ? null : opener.current!.getBoundingClientRect()))}><IconChevron size={13} /></button>
      </div>
      {options && <NoteOptions anchor={options} opener={opener} gridLabel={gridLabel} count={count} showLength={room < 3} onQuantise={() => runCommand('notes.quantise')} onClose={closeOptions} />}
      {room < 2 && button('edit.delete', () => <IconTrash size={18} />, 'select notes first')}
      {room > 1 && <><span className="pr-rule" />{button('view.scale', IconScaleRows)}{button('view.ghosts', IconGhosts)}
        <button type="button" className="icon-btn" aria-label="Velocity lane" aria-pressed={velocity} title={cramped && velocity ? 'Velocity lane: make the editor taller to see it' : 'Velocity lane'} onClick={() => setRoll({ velocity: !velocity })}><IconVelocity /></button>
        <button type="button" className="icon-btn" aria-label="Pedal and wheel lane" aria-pressed={lane} title="Pedal and wheel lane" onClick={() => setLane({ open: !lane })}><IconBend /></button>
        {button('roll.follow', IconFollow)}</>}
      {room > 0 && <><span className="pr-rule" />
        <button type="button" className="icon-btn" aria-label="MIDI keyboard" aria-pressed={midi.status === 'on'} title={midiTitle} disabled={midi.status === 'asking'} onClick={() => { if (midi.status === 'on') { setArmed(false); disconnectMidi(); } else void askMidi(toast); }}><IconMidi /></button>
        <button type="button" className="icon-btn pr-record" aria-label="Record" aria-pressed={armed} title={armed ? 'Recording is on: press play and play your MIDI keyboard' : 'Record from a MIDI keyboard while the song plays'} onClick={() => { void arm(); }}><IconRecord /></button>
        <MenuButton items={recordItems} label="Recording options" className="icon-btn pr-caret"><IconChevron size={13} /></MenuButton></>}
      <span className="pr-space" />
      {room === 3 && <>{button('view.zoomOut', IconZoomOut)}{button('view.zoomIn', IconZoomIn)}{button('view.shorter', IconRowsShorter)}{button('view.taller', IconRowsTaller)}{button('view.fit', IconFit)}</>}
      <MenuButton items={more} label="More piano roll commands"><IconMore size={18} /></MenuButton>
    </div>
  );
}
