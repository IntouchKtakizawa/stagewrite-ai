// The controls of an instrument, drawn from the definitions in audio/instruments. It is given
// a patch and hands back a changed one; of tracks it only knows whose lines may move a knob, if any.
import { useId, useState, type FormEvent } from 'react';
import { getPreset, presetPatch } from '../../audio/instruments/presets';
import { movable } from '../../audio/instruments';
import { fromUnit, toUnit, type ParamDef } from '../../audio/fx/types';
import type { Patch } from '../../state/daw';
import { useStudio } from '../../app/studio';
import { IconChevron } from '../../components/Icons';
import { ParamKnob } from '../band/Knob';
import { useAutomation } from '../mixer/useAutomation';
import { tidy } from '../mixer/values';
import { saveOwn } from './library';
import { paramsOf, withParam } from './params';
import './instruments.css';

function Control({ d, value, group, onChange }: { d: ParamDef; value: number; group: string; onChange: (v: number, gesture: string) => void }) {
  const label = `${group}: ${d.name}`;
  if (!d.options) return <ParamKnob def={d} value={value} label={label} onChange={onChange} />;
  if (d.options.length === 2) return <button type="button" className="btn param-toggle" aria-pressed={value >= 0.5} aria-label={label} onClick={() => onChange(value >= 0.5 ? 0 : 1, d.id)}>{d.name}</button>;
  return (
    <label className="param-choice"><span className="param-name">{d.name}</span>
      <select className="select" aria-label={label} value={Math.round(value)} onChange={(e) => onChange(Number(e.target.value), d.id)}>{d.options.map((o, i) => <option key={o} value={i + d.min}>{o}</option>)}</select>
    </label>
  );
}

/** A knob that a line may move, in the hand or on its line. */
function Led({ d, value, group, channel, onChange }: { d: ParamDef; value: number; group: string; channel: string; onChange: (v: number, gesture: string) => void }) {
  const target = `inst:${d.id}`, line = useAutomation(channel, target), now = line.value === null ? value : tidy(d, fromUnit(d, line.value));
  return <ParamKnob def={d} value={now} label={`${group}: ${d.name}`} held={line.held} learn={`${channel}|${target}`} onLetGo={line.letGo} onChange={(v, gesture, tap) => { if (!(tap ? line.tap : line.move)(toUnit(d, v))) onChange(v, gesture); }} />;
}

/** Groups that are open when a sound is first shown: what gives it its character. */
const FIRST = new Set(['Oscillators', 'Operators', 'String', 'Struck', 'Filter', 'Sample', 'Envelope']);

/** Controls of a patch in groups. `onChange` gets a key that stays the same for one gesture, for undo. */
export function PatchPanel({ patch, channel, onChange, onSaved }: { patch: Patch; /** The channel that plays it, whose lines may move its knobs. */ channel?: string; onChange: (patch: Patch, gesture: string) => void; onSaved?: (name: string) => void }) {
  const defs = paramsOf(patch), led = new Set(channel ? movable(patch).map((d) => d.id) : []), groups = [...new Set(defs.map((d) => d.group ?? 'Sound'))];
  const [shut, setShut] = useState<Readonly<Record<string, boolean>>>({});
  const id = useId();
  const params: Readonly<Record<string, number>> = patch.type === 'pads' ? {} : patch.params, first: typeof params = patch.type === 'synth' && 'gain' in patch.params ? presetPatch(getPreset(patch.preset)).params : {};
  const changed = Object.keys({ ...params, ...first }).some((k) => params[k] !== first[k]);
  return (
    <div className="patch" role="group" aria-label={`Controls of ${patch.name}`}>
      {groups.map((g) => {
        const open = !(shut[g] ?? !FIRST.has(g));
        return (
          <section key={g} className="patch-group">
            <h3><button type="button" aria-expanded={open} aria-controls={open ? `${id}${g}` : undefined} onClick={() => setShut({ ...shut, [g]: open })}><IconChevron size={12} />{g}</button></h3>
            {open && <div className="patch-controls" id={`${id}${g}`}>{defs.filter((d) => (d.group ?? 'Sound') === g).map((d) => { const props = { d, group: g, value: params[d.id] ?? d.def, onChange: (v: number, gesture: string) => onChange(withParam(patch, d, v), gesture) }; return channel && led.has(d.id) ? <Led key={d.id} {...props} channel={channel} /> : <Control key={d.id} {...props} />; })}</div>}
          </section>
        );
      })}
      {patch.type === 'pads' && <p className="inst-note">Each pad has its own level, tuning and tone in the drum studio.</p>}
      <div className="patch-foot">
        <SavePreset patch={patch} onSaved={onSaved} />
        {changed && <button type="button" className="btn ghost" onClick={() => { if (patch.type !== 'pads') onChange({ ...patch, params: { ...first } }, 'reset'); }}>Reset</button>}
      </div>
    </div>
  );
}

/** Keep a sound under a name, for use in any song. */
export function SavePreset({ patch, onSaved }: { patch: Patch; onSaved?: (name: string) => void }) {
  const { toast } = useStudio();
  const [name, setName] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!name?.trim() || state === 'busy') return;
    setState('busy');
    try {
      await saveOwn(name, patch, patch.type === 'synth' ? getPreset(patch.preset).home : patch.type === 'pads' ? 36 : 60);
      setName(null); setState('idle');
      toast(`${name.trim()} is saved with your presets`);
      onSaved?.(name.trim());
    } catch { setState('failed'); }
  };
  if (name === null) return <button type="button" className="btn" onClick={() => { setName(patch.name); setState('idle'); }}>Save as preset…</button>;
  return (
    <form className="inst-save" onSubmit={(e) => { void save(e); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setName(null); } }}>
      <input className="input" aria-label="Name of the preset" value={name} maxLength={60} autoFocus onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} />
      <button type="submit" className="btn primary" disabled={!name.trim() || state === 'busy'}>Save</button>
      <button type="button" className="btn ghost" onClick={() => setName(null)}>Cancel</button>
      {state === 'failed' && <p className="field-error" role="alert">It could not be saved. This browser may be out of space for StageWrite.</p>}
    </form>
  );
}
