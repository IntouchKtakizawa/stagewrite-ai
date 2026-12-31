import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { useStudio } from '../../../app/studio';
import { NumberField } from '../../../components/NumberField';
import type { NoteEvent } from '../../../music/notes';
import { tempoOf } from '../../../music/tempo';
import { GRID_VALUES, gridTicks, type GridValue } from '../../../music/timing';
import type { Arp } from '../../../state/schema';
import { FIRST_ARP } from './arp';
import { ArpFields } from './ArpFields';
import { TOOLS, type ToolId } from './panel';
import { Popover } from './Popover';
import { arpeggio, chop, chordGroups, flam, loosen, strum, type Changed, type StrumWay } from './transform';
import { useTry } from './useTry';

interface Settings {
  strum: { gap: number; way: StrumWay; tilt: number };
  chop: { step: GridValue; gate: number; tilt: number };
  arpeggiate: Arp;
  flam: { gap: number; strokes: number; soft: number };
  humanise: { time: number; velocity: number; seed: number };
}
/** As they were last used. Times are in milliseconds. */
let remembered: Settings = {
  strum: { gap: 20, way: 'up', tilt: 0 }, chop: { step: '1/16', gate: 100, tilt: 0 }, arpeggiate: FIRST_ARP, flam: { gap: 30, strokes: 1, soft: 45 }, humanise: { time: 12, velocity: 9, seed: 1 },
};

interface Props { id: ToolId; anchor: DOMRect; sectionId: string; trackId: string; notes: NoteEvent[]; selected: ReadonlySet<string>; /** Song tick where the part begins. */ from: number; length: number; bar: number; onClose: (refocus: boolean) => void }

const percent = (v: number) => `${v > 0 ? '+' : ''}${v}%`, ms = (v: number) => `${v} ms`;

/** One tool for the chosen notes. It works on the song at once; Cancel puts everything back. */
export function ToolPanel({ id, anchor, sectionId, trackId, notes, selected, from, length, bar, onClose }: Props) {
  const studio = useStudio(), { api } = studio;
  const [s, setS] = useState(remembered);
  // What it works on is settled when it opens. Later the selection is its own result.
  const [start] = useState(() => { const chosen = notes.filter((n) => selected.has(n.id)); return { count: chosen.length, notes: chosen.length ? chosen : notes }; });
  const { apply, revert } = useTry(studio, sectionId, trackId, notes, selected);
  const label = TOOLS.find((t) => t.id === id)!.label;

  const run = (list: NoteEvent[], ids: ReadonlySet<string>): Changed => {
    const tempo = tempoOf(api.current()), at = from + (start.notes[0]?.start ?? 0), ticks = (t: number) => tempo.after(at, t / 1000) - at;
    switch (id) {
      case 'strum': return strum(list, ids, { ...s.strum, gap: ticks(s.strum.gap) });
      case 'chop': return chop(list, ids, { ...s.chop, step: gridTicks(s.chop.step), bar });
      case 'arpeggiate': return arpeggio(list, ids, s.arpeggiate, length);
      case 'flam': return flam(list, ids, { ...s.flam, gap: ticks(s.flam.gap) });
      case 'humanise': return loosen(list, ids, { ...s.humanise, time: ticks(s.humanise.time), length });
    }
  };
  const go = useEffectEvent(() => apply(run));
  useEffect(() => { go(); }, [s]);
  const set = <K extends ToolId>(k: K, patch: Partial<Settings[K]>) => { remembered = { ...remembered, [k]: { ...s[k], ...patch } }; setS(remembered); };
  const row = (name: string, field: ReactNode) => <div className="prop"><span className="label">{name}</span>{field}</div>;

  return (
    <Popover anchor={anchor} label={label} leaves={(to) => !!to.closest('.pr-body, .pf-lane')} onClose={(byKey) => { if (byKey) revert(); onClose(byKey); }}>
      <strong className="pr-options-title">{label}</strong>
      {id === 'strum' && <>
        <label className="prop"><span className="label">Direction</span><select className="select" value={s.strum.way} onChange={(e) => set('strum', { way: e.target.value as StrumWay })}><option value="up">Low to high</option><option value="down">High to low</option><option value="both">In turn</option></select></label>
        {row('Between notes', <NumberField label="Time between notes" value={s.strum.gap} min={2} max={120} format={ms} onChange={(gap) => set('strum', { gap })} />)}
        {row('Last note', <NumberField label="Velocity of the last note" value={s.strum.tilt} min={-80} max={80} step={5} format={percent} onChange={(tilt) => set('strum', { tilt })} />)}
      </>}
      {id === 'chop' && <>
        <label className="prop"><span className="label">Cut every</span><select className="select" value={s.chop.step} onChange={(e) => set('chop', { step: e.target.value as GridValue })}>{GRID_VALUES.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}</select></label>
        {row('Piece length', <NumberField label="Piece length" value={s.chop.gate} min={10} max={100} step={5} format={(v) => `${v}%`} onChange={(gate) => set('chop', { gate })} />)}
        {row('Last piece', <NumberField label="Velocity of the last piece" value={s.chop.tilt} min={-80} max={80} step={5} format={percent} onChange={(tilt) => set('chop', { tilt })} />)}
      </>}
      {id === 'arpeggiate' && <ArpFields arp={s.arpeggiate} onChange={(patch) => set('arpeggiate', patch)} />}
      {id === 'flam' && <>
        {row('Extra strokes', <NumberField label="Extra strokes" value={s.flam.strokes} min={1} max={3} onChange={(strokes) => set('flam', { strokes })} />)}
        {row('Between strokes', <NumberField label="Time between strokes" value={s.flam.gap} min={10} max={100} format={ms} onChange={(gap) => set('flam', { gap })} />)}
        {row('Their velocity', <NumberField label="Velocity of the extra strokes" value={s.flam.soft} min={5} max={100} step={5} format={(v) => `${v}%`} onChange={(soft) => set('flam', { soft })} />)}
      </>}
      {id === 'humanise' && <>
        {row('Timing', <NumberField label="Timing" value={s.humanise.time} min={0} max={50} format={(v) => (v ? `± ${v} ms` : 'Off')} onChange={(time) => set('humanise', { time })} />)}
        {row('Velocity', <NumberField label="Velocity" value={s.humanise.velocity} min={0} max={40} format={(v) => (v ? `± ${v}` : 'Off')} onChange={(velocity) => set('humanise', { velocity })} />)}
        <button type="button" className="btn block" onClick={() => set('humanise', { seed: s.humanise.seed + 1 })}>Try another</button>
      </>}
      <p className="pr-options-note">{id === 'strum' && !chordGroups(start.notes).some((c) => c.length > 1) ? 'No notes here start together, so there is nothing to strum.'
        : start.count ? `Works on ${start.count} selected note${start.count === 1 ? '' : 's'}.` : 'Nothing is selected, so it works on the whole part.'}</p>
      <div className="pr-options-end"><button type="button" className="btn" onClick={() => { revert(); onClose(true); }}>Cancel</button><button type="button" className="btn primary" onClick={() => onClose(true)}>Done</button></div>
    </Popover>
  );
}
