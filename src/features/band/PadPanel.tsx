import { useEffect, useState } from 'react';
import { HITS } from '../../audio/instruments/hits';
import { DRUMS } from '../../audio/instruments/kits';
import { useStudio } from '../../app/studio';
import type { ParamDef } from '../../audio/fx/types';
import { SavePreset } from '../instruments/PatchPanel';
import { listAssets, onAssets, type AssetInfo } from '../../state/assets';
import type { Pad, PadsPatch } from '../../state/daw';
import { ParamKnob } from './Knob';

const dB = (g: number) => (g <= 0 ? -48 : 20 * Math.log10(g));
/** The knobs of a pad, with how each is kept in the song. */
const KNOBS: { def: ParamDef; get: (p: Pad) => number; set: (v: number) => Partial<Pad> }[] = [
  { def: { id: 'gain', name: 'Level', min: -48, max: 12, def: 0, unit: 'dB', step: 0.1 }, get: (p) => dB(p.gain), set: (v) => ({ gain: v <= -48 ? 0 : 10 ** (v / 20) }) },
  { def: { id: 'pan', name: 'Pan', min: -1, max: 1, def: 0, unit: '', step: 0.01 }, get: (p) => p.pan, set: (pan) => ({ pan }) },
  { def: { id: 'pitch', name: 'Tune', min: -24, max: 24, def: 0, unit: 'st', step: 0.1 }, get: (p) => p.pitch, set: (pitch) => ({ pitch }) },
  { def: { id: 'tone', name: 'Tone', min: 100, max: 20000, def: 20000, unit: 'Hz', scale: 'log' }, get: (p) => p.tone, set: (tone) => ({ tone }) },
  { def: { id: 'attack', name: 'Attack', min: 0, max: 0.5, def: 0, unit: 's', step: 0.001 }, get: (p) => p.attack, set: (attack) => ({ attack }) },
  { def: { id: 'release', name: 'Release', min: 0.005, max: 2, def: 0.02, unit: 's', scale: 'log' }, get: (p) => p.release, set: (release) => ({ release }) },
  { def: { id: 'start', name: 'Start', min: 0, max: 100, def: 0, unit: '%', step: 0.5 }, get: (p) => p.start * 100, set: (v) => ({ start: v / 100 }) },
  { def: { id: 'end', name: 'End', min: 0, max: 100, def: 100, unit: '%', step: 0.5 }, get: (p) => p.end * 100, set: (v) => ({ end: v / 100 }) },
];

const KIT_SOUNDS = Object.entries(DRUMS).reduce((m, [key, d]) => m.set(d.kit, [...(m.get(d.kit) ?? []), { sound: `drum:${key}`, name: d.name }]), new Map<string, { sound: string; name: string }[]>([['Recorded', Object.entries(HITS).map(([key, h]) => ({ sound: `hit:${key}`, name: h.name }))]]));
const nameOf = (sound: string, files: readonly AssetInfo[]) => (sound.startsWith('drum:') ? DRUMS[sound.slice(5)]?.name : sound.startsWith('hit:') ? HITS[sound.slice(4)]?.name : files.find((f) => `asset:${f.id}` === sound)?.name) ?? null;

/** The files of the user, or null while they are being listed. */
function useFiles() {
  const [files, setFiles] = useState<AssetInfo[] | 'failed' | null>(null);
  useEffect(() => {
    let live = true;
    const get = () => { listAssets().then((l) => { if (live) setFiles(l.filter((a) => a.source !== 'freeze').sort((a, b) => a.name.localeCompare(b.name))); }, () => { if (live) setFiles('failed'); }); };
    get();
    const off = onAssets(get);
    return () => { live = false; off(); };
  }, []);
  return files;
}

/** Sound and controls of the chosen pad. */
export function PadPanel({ pad, patch, onChange, onHear, onRemove }: { pad: Pad; patch: PadsPatch; onChange: (change: Partial<Pad>, gesture: string) => void; onHear: (pad: Pad) => void; onRemove: () => void }) {
  const { toast } = useStudio();
  const files = useFiles(), list = Array.isArray(files) ? files : [];
  const known = nameOf(pad.sound, list);
  const choose = (sound: string) => {
    const name = nameOf(sound, list);
    // A pad that is called after its sound goes on being so.
    const next: Partial<Pad> = { sound, ...(name && (pad.name === known || !pad.name) ? { name: name.slice(0, 60) } : {}) };
    onChange(next, `sound-${pad.note}`);
    onHear({ ...pad, ...next });
  };
  const flag = (id: 'reverse' | 'oneShot', label: string, title: string) => <button type="button" className="btn param-toggle" aria-pressed={pad[id]} title={title} onClick={() => onChange({ [id]: !pad[id] }, id)}>{label}</button>;
  return (
    <aside className="ds-pad" aria-label={`Pad ${pad.name}`}>
      <input className="input ds-pad-name" aria-label="Name of this pad" value={pad.name} maxLength={60} onChange={(e) => onChange({ name: e.target.value }, `name-${pad.note}`)} />
      <label className="field"><span className="label">Sound</span>
        <select className="select" value={pad.sound} aria-label="Sound of this pad" onChange={(e) => choose(e.target.value)}>
          {!known && <option value={pad.sound}>{files === null ? 'Loading…' : pad.sound ? 'A sound that is not on this device' : 'No sound yet'}</option>}
          {list.length > 0 && <optgroup label="Your sounds">{list.map((f) => <option key={f.id} value={`asset:${f.id}`}>{f.name}</option>)}</optgroup>}
          {[...KIT_SOUNDS].map(([kit, sounds]) => <optgroup key={kit} label={kit}>{sounds.map((s) => <option key={s.sound} value={s.sound}>{s.name}</option>)}</optgroup>)}
        </select>
      </label>
      {files === 'failed' && <p className="field-error" role="alert">Your own sounds could not be listed.</p>}
      <div className="patch-controls">
        {KNOBS.map((k) => <ParamKnob key={k.def.id} def={k.def} value={k.get(pad)} label={`${pad.name}: ${k.def.name}`} onChange={(v, g) => onChange(k.set(v), `${pad.note}-${g}`)} />)}
      </div>
      <div className="ds-pad-flags">
        {flag('oneShot', 'One-shot', 'Plays to its end however short the note is')}{flag('reverse', 'Reverse', 'Play the sound backwards')}
        <label className="band-field">Choke <select className="select" value={pad.choke} aria-label="Choke group" title="Pads of the same group silence each other, as open and closed hats do" onChange={(e) => onChange({ choke: Number(e.target.value) }, 'choke')}><option value={0}>None</option>{Array.from({ length: Math.max(8, pad.choke) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</select></label>
      </div>
      <div className="patch-foot"><SavePreset patch={patch} onSaved={() => {}} /><button type="button" className="btn ghost" onClick={() => { onRemove(); toast(`${pad.name} is taken out of the kit`); }}>Remove pad</button></div>
    </aside>
  );
}
