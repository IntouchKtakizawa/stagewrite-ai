import { NumberField } from '../../../components/NumberField';
import { GRID_VALUES } from '../../../music/timing';
import type { Arp, ArpOrder } from '../../../state/schema';
import { ORDERS } from './arp';

/** The settings of an arpeggiator. `gesture` stays the same for one drag. */
export function ArpFields({ arp, onChange }: { arp: Arp; onChange: (patch: Partial<Arp>, gesture?: string) => void }) {
  return (
    <>
      <label className="prop"><span className="label">Order</span><select className="select" value={arp.order} onChange={(e) => onChange({ order: e.target.value as ArpOrder })}>{ORDERS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>
      <label className="prop"><span className="label">One note every</span><select className="select" value={arp.rate} onChange={(e) => onChange({ rate: Number(e.target.value) })}>
        {!GRID_VALUES.some((g) => g.ticks === arp.rate) && <option value={arp.rate}>{arp.rate} ticks</option>}
        {GRID_VALUES.map((g) => <option key={g.value} value={g.ticks}>{g.label}</option>)}
      </select></label>
      <div className="prop"><span className="label">Octaves</span><NumberField label="Octaves" value={arp.octaves} min={1} max={4} onChange={(octaves, key) => onChange({ octaves }, key)} /></div>
      <div className="prop"><span className="label">Note length</span><NumberField label="Note length" value={Math.round(arp.gate * 100)} min={5} max={100} step={5} format={(v) => `${v}%`} onChange={(v, key) => onChange({ gate: v / 100 }, key)} /></div>
    </>
  );
}
