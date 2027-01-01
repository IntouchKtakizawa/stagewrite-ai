import { useStudio, useUi } from '../../app/studio';
import type { Segment } from '../../audio/arrange';
import { IconTrash } from '../../components/Icons';
import { NumberField } from '../../components/NumberField';
import { Switch } from '../../components/ui';
import { uid } from '../../music/theory';
import { gridTicks } from '../../music/timing';
import type { NoteEvent } from '../../music/notes';
import { LengthSelect } from './LengthSelect';
import { unswing } from './record';
import { setRoll, useRoll } from './store';
import { MAX_GROOVES, takeGroove } from './tools/groove';
import { otherParts } from './tools/parts';
import { Popover } from './tools/Popover';

interface Props {
  anchor: DOMRect; gridLabel: string; count: number; total: number; showLength: boolean; onQuantise: () => void; onClose: (refocus: boolean) => void;
  sectionIndex: number; trackId: string; notes: NoteEvent[]; pass: Segment | undefined; bar: number;
}

/** How Quantise behaves. Settings apply to the Q key too. */
export function NoteOptions({ anchor, gridLabel, count, total, showLength, onQuantise, onClose, sectionIndex, trackId, notes, pass, bar }: Props) {
  const r = useRoll(), { project: p } = useStudio(), grid = useUi((s) => s.grid), groove = r.grooves.find((g) => g.id === r.groove);
  const own = p.tracks.find((t) => t.id === trackId), parts = [...(own && notes.length ? [{ id: own.id, name: own.name, written: notes, hits: [] }] : []), ...otherParts(p, sectionIndex, pass, trackId)];
  const take = (id: string) => {
    const part = parts.find((x) => x.id === id);
    if (!part) return;
    const step = Math.min(bar, gridTicks(grid));
    // Written notes swing with the song when they are played, and pattern hits swing by themselves. Both are read as they would be written.
    const hits = [...part.written, ...part.hits.map((n) => ({ ...n, start: unswing(n.start, p.playback.swing, bar) }))].map((n) => ({ tick: n.start, vel: n.vel }));
    const made = { id: uid(), name: `${part.name}, ${p.sections[sectionIndex].name}, ${gridLabel}`, step, steps: takeGroove(hits, step, bar) };
    setRoll({ grooves: [...r.grooves, made].slice(-MAX_GROOVES), groove: made.id });
  };
  const forget = () => setRoll({ grooves: r.grooves.filter((g) => g !== groove), groove: null });

  return (
    <Popover anchor={anchor} label="Quantise options" onClose={onClose} leaves={(to) => !to.closest('[data-panel~="quantise"]')}>
      {showLength && <label className="prop"><span className="label">New notes</span><LengthSelect /></label>}
      <div className="prop"><span className="label">Strength</span><NumberField label="Quantise strength" value={r.strength} min={5} max={100} step={5} format={(v) => `${v}%`} onChange={(strength) => setRoll({ strength })} /></div>
      {!groove && <>
        <div className="prop"><span className="label">Swing</span><NumberField label="Quantise swing" value={r.swing} min={0} max={100} step={5} format={(v) => `${v}%`} onChange={(swing) => setRoll({ swing })} /></div>
        <Switch label="Note ends too" checked={r.ends} onChange={(ends) => setRoll({ ends })} />
      </>}
      {r.grooves.length > 0 && <label className="prop"><span className="label">Groove</span><select className="select" aria-label="Groove" value={r.groove ?? ''} onChange={(e) => setRoll({ groove: e.target.value || null })}>
        <option value="">None</option>{r.grooves.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
      </select></label>}
      {groove && <>
        <div className="prop"><span className="label">Its velocity</span><NumberField label="Velocity from the groove" value={r.touch} min={0} max={100} step={5} format={(v) => `${v}%`} onChange={(touch) => setRoll({ touch })} /></div>
        <button type="button" className="btn ghost block" onClick={forget}><IconTrash size={16} />Remove this groove</button>
      </>}
      {parts.length > 0 && <label className="prop"><span className="label">Take a groove</span><select className="select" aria-label="Take a groove from a track" value="" onChange={(e) => take(e.target.value)}>
        <option value="" disabled>From…</option>{parts.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select></label>}
      <button type="button" className="btn primary block" disabled={!total} onClick={() => { onQuantise(); onClose(true); }}>{!total ? 'No notes to quantise' : `Quantise ${count || total} note${(count || total) === 1 ? '' : 's'} to ${groove ? 'the groove' : gridLabel}`}</button>
    </Popover>
  );
}
