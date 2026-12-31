import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useStudio } from '../../app/studio';
import { engine } from '../../audio/engine';
import { loadPatches } from '../../audio/instruments';
import { IconChevron } from '../../components/Icons';
import { NumberField } from '../../components/NumberField';
import { DAW_LIMITS, type Zone, type ZonesPatch } from '../../state/daw';
import type { Track } from '../../state/project';
import { parsePitch } from '../inspector/song';
import { pitchName } from '../pianoroll/names';
import { Dial, Toggle } from '../sampler/Dial';
import { Keyboard } from '../sampler/Keyboard';
import { importSounds, useLibrary } from '../sampler/library';
import { hasTrack, sayImport, setPatch } from '../sampler/patch';
import { FileButton, Head, MissingSound, SoundSelect } from '../sampler/shared';
import { useNotes } from '../sampler/useNotes';
import { useSoundDrop } from '../sampler/useSoundDrop';
import { assetIn, useSnap, useWave } from '../sampler/useWave';
import { WaveHandle, WaveView, type View } from '../sampler/WaveView';
import { idsOf, noRoom, partsOfFiles, sayRoots } from './make';
import { paramsOf, withParam } from './params';
import { addParts, newZone, spreadKeys } from './parts';

const decibels = (gain: number) => 20 * Math.log10(Math.max(1e-4, gain));
const EDGES = [['low', 'Lowest key'], ['high', 'Highest key'], ['soft', 'Softest velocity'], ['loud', 'Loudest velocity']] as const;
type Edge = (typeof EDGES)[number][0];
/** Move one edge of a part, which never passes the other. */
const withEdge = (z: Zone, edge: Edge, to: number): Zone => {
  const v = Math.round(Math.min(127, Math.max(0, to)));
  return { ...z, [edge]: edge === 'low' ? Math.min(v, z.high) : edge === 'high' ? Math.max(v, z.low) : edge === 'soft' ? Math.min(v, z.loud) : Math.max(v, z.soft) };
};

/** Several recordings over the keyboard: which one plays where, and how. */
export function ZonesEditor({ track, patch }: { track: Track; patch: ZonesPatch }) {
  const studio = useStudio(), { toast, api, flats } = studio, { sounds } = useLibrary();
  const [armed, setArmed] = useState(false), [picked, setPicked] = useState(0), [busy, setBusy] = useState(false), [missing, setMissing] = useState<readonly string[]>([]);
  const at = Math.min(picked, patch.zones.length - 1), zone = patch.zones[at] as Zone | undefined;
  const notes = useNotes(studio, track, patch, armed), files = useMemo(() => [...new Set(patch.zones.map((z) => z.sound))].join(' '), [patch.zones]), latest = useRef(patch);
  useEffect(() => { latest.current = patch; });
  // Keys are played at once, so every sound is fetched when the editor opens, and again when a missing one is back.
  useEffect(() => { let gone = false; loadPatches([latest.current], engine.ensure()).then((m) => { if (!gone) setMissing(m); }, () => { /* each part says so when it is opened */ }); return () => { gone = true; }; }, [files, sounds]);

  const change = (f: (p: ZonesPatch) => ZonesPatch, key?: string) => setPatch(studio, track.id, (p) => (p.type === 'zones' ? f(p) : p), key);
  const set = (f: (z: Zone) => Zone, key?: string) => change((p) => ({ ...p, zones: p.zones.map((z, i) => (i === at ? f(z) : z)) }), key && `part-${at}-${key}`);
  const undoable = (text: string, f: (p: ZonesPatch) => ZonesPatch) => { const after = change(f); toast(text, { label: 'Undo', run: () => { api.undoIfLatest(after); } }); };
  const add = async (list: File[]) => {
    setBusy(true);
    try {
      const m = await partsOfFiles(list);
      if (!m.zones.length) { sayImport(toast, m.imported); return; }
      if (!hasTrack(studio, track.id)) return;
      const large = await noRoom(api.current(), 0, idsOf(m.zones));
      if (large) { toast(`Nothing was added. ${large}`, undefined, true); return; }
      const first = latest.current.zones.length, room = DAW_LIMITS.zones - first;
      if (room < m.zones.length) toast(`An instrument holds up to ${DAW_LIMITS.zones} parts, so some were left out.`);
      undoable(`Added ${m.zones.length} ${m.zones.length === 1 ? 'part' : 'parts'}. ${sayRoots(m)}.`, (p) => ({ ...p, zones: addParts(p.zones, m.zones.slice(0, room)) }));
      setPicked(first);
    } catch { toast('The sounds could not be added. There may be no room left on this device.', undefined, true); } finally { setBusy(false); }
  };
  const addSound = (id: string) => { undoable('Added a part', (p) => ({ ...p, zones: addParts(p.zones, [newZone(`asset:${id}`)]).slice(0, DAW_LIMITS.zones) })); setPicked(patch.zones.length); };
  const { on: over, drop } = useSoundDrop((d) => { if (d.assetId) addSound(d.assetId); else if (d.files) void add(d.files); });
  const names = useMemo(() => new Map(sounds.map((s) => [`asset:${s.info.id}`, s.info.name.replace(/\.[^.]*$/, '')])), [sounds]);
  const nameOf = (z: Zone) => names.get(z.sound) ?? 'Missing sound';
  const keys = (z: Zone) => (z.low === z.high ? pitchName(z.low, flats) : `${pitchName(z.low, flats)} to ${pitchName(z.high, flats)}`);
  /** Another sound for the chosen part. The same file again brings back one that was missing. */
  const replace = (id: string) => set((z) => (z.sound === `asset:${id}` ? z : { ...z, sound: `asset:${id}`, loopStart: 0, loopEnd: 0 }));
  const replaceFile = async (list: File[]) => { const r = await importSounds(list.slice(0, 1)); sayImport(toast, r); const got = r.added[0] ?? r.known[0]; if (got && hasTrack(studio, track.id)) replace(got.id); };
  const hear = (z: Zone) => { const pitch = Math.min(z.high, Math.max(z.low, z.root)); notes.press(pitch, Math.max(1, Math.round((z.soft + z.loud) / 2))); setTimeout(() => notes.lift(pitch), 500); };
  const octave = (by: number) => undoable(`Moved all root notes ${by > 0 ? 'up' : 'down'} an octave`, (p) => ({ ...p, zones: p.zones.map((z) => ({ ...z, root: Math.min(127, Math.max(0, z.root + by)) })) }));
  const defs = paramsOf(patch);

  return (
    <div className="sm" tabIndex={-1} aria-label="Instrument editor" role="region">
      <Head track={track} patch={patch} assetId={null} armed={armed} onArm={setArmed} items={[
        { id: 'spread', label: 'Spread parts over the keys', hint: 'From their root notes', rule: true, disabled: !zone, run: () => undoable('Spread the parts over the keys', (p) => ({ ...p, zones: spreadKeys(p.zones) })) },
        { id: 'up', label: 'All root notes an octave up', disabled: !zone, run: () => octave(12) }, { id: 'down', label: 'All root notes an octave down', disabled: !zone, run: () => octave(-12) },
      ]}>
        <FileButton multiple label={busy ? 'Reading…' : 'Add sounds'} busy={busy} onFiles={(f) => { void add(f); }} />
      </Head>
      <div className={`sm-body keys ${over ? 'over' : ''}`} {...drop}>
        <div className="sm-main">
          {missing.length > 0 && <p role="alert" className="inst-note field-error">{missing.length} {missing.length === 1 ? 'sound of this instrument is' : 'sounds of this instrument are'} not on this device, so {missing.length === 1 ? 'its keys stay' : 'their keys stay'} silent.</p>}
          {!zone ? (
            <div className="inst-empty"><p>This instrument has no parts yet. Add recordings of single notes: the note in each file name says where it goes.</p><SoundSelect label="One of your sounds" onPick={addSound} /></div>
          ) : (
            <>
              <ZoneMap zones={patch.zones} at={at} lit={notes.lit} label={(z) => `${nameOf(z)}, ${keys(z)}`} edge={(v, e) => (e === 'low' || e === 'high' ? pitchName(v, flats) : String(v))} onPick={(i, play) => { setPicked(i); if (play) hear(patch.zones[i]); }} onEdge={(edge, to, key) => set((z) => withEdge(z, edge, to), key)} />
              <Keyboard key={track.id} notes={notes} root={zone.root} flats={flats} />
              <section className="sm-panel zn-part" aria-label="Selected part">
                <div className="zn-which">
                  <button type="button" className="icon-btn" aria-label="Previous part" title="Previous part" disabled={at === 0} onClick={() => { setPicked(at - 1); hear(patch.zones[at - 1]); }}><IconChevron className="zn-back" size={15} /></button>
                  <button type="button" className="icon-btn" aria-label="Next part" title="Next part" disabled={at === patch.zones.length - 1} onClick={() => { setPicked(at + 1); hear(patch.zones[at + 1]); }}><IconChevron size={15} /></button>
                  <h3>{nameOf(zone)}</h3><small>Part {at + 1} of {patch.zones.length}</small>
                </div>
                <div className="zn-fields">
                  {([['low', 'From key'], ['high', 'To key'], ['root', 'Root note']] as const).map(([k, label]) => (
                    <span key={k} className="sm-field"><span>{label}</span><NumberField value={zone[k]} min={0} max={127} label={label} format={(v) => pitchName(v, flats)} parse={parsePitch} onChange={(v, key) => set((z) => (k === 'root' ? { ...z, root: v } : withEdge(z, k, v)), key)} /></span>
                  ))}
                  <span className="sm-field"><span>Velocity from</span><NumberField value={zone.soft} min={0} max={127} label="Velocity from" onChange={(v, key) => set((z) => withEdge(z, 'soft', v), key)} /></span>
                  <span className="sm-field"><span>Velocity to</span><NumberField value={zone.loud} min={0} max={127} label="Velocity to" onChange={(v, key) => set((z) => withEdge(z, 'loud', v), key)} /></span>
                  <span className="sm-field"><span>Tune</span><NumberField value={zone.tune} min={-48} max={48} step={0.01} coarse={0.05} label="Tune in semitones" format={(v) => `${v.toFixed(2)} st`} onChange={(tune, key) => set((z) => ({ ...z, tune }), key)} /></span>
                  <span className="sm-field"><span>Level</span><NumberField value={Math.round(decibels(zone.gain) * 10) / 10} min={-60} max={18} step={0.1} coarse={0.5} label="Level in decibels" format={(v) => `${v.toFixed(1)} dB`} onChange={(v, key) => set((z) => ({ ...z, gain: 10 ** (v / 20) }), key)} /></span>
                  <span className="sm-field"><span>Pan</span><NumberField value={Math.round(zone.pan * 100)} min={-100} max={100} label="Pan" format={(v) => (v ? `${Math.abs(v)} ${v < 0 ? 'L' : 'R'}` : 'Centre')} onChange={(v, key) => set((z) => ({ ...z, pan: v / 100 }), key)} /></span>
                  <span className="zn-acts"><SoundSelect label="Use another sound" onPick={replace} />
                    <button type="button" className="btn danger" onClick={() => undoable('Removed a part', (p) => ({ ...p, zones: p.zones.filter((_, i) => i !== at) }))}>Remove part</button></span>
                </div>
                <PartWave key={`${zone.sound} ${names.has(zone.sound)}`} zone={zone} onLoop={(loopStart, loopEnd, key) => set((z) => ({ ...z, loopStart, loopEnd }), key)} onSound={replace} onFiles={(f) => { void replaceFile(f); }} />
              </section>
              <div className="sm-groups">
                {[...new Set(defs.map((d) => d.group))].map((g) => (
                  <section key={g} className="sm-panel" aria-label={g}><h3>{g}</h3><div className="sm-dials">
                    {defs.filter((d) => d.group === g).map((d) => <Dial key={d.id} def={d} value={patch.params[d.id] ?? d.def} format={d.step === 1 ? (v) => String(Math.round(v)) : undefined} onChange={(v, key) => change((p) => withParam(p, d, v) as ZonesPatch, key)} />)}
                  </div></section>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** The sound of a part, with the piece that goes round while a key is held. */
function PartWave({ zone, onLoop, onSound, onFiles }: { zone: Zone; onLoop: (from: number, to: number, key?: string) => void; onSound: (id: string) => void; onFiles: (f: File[]) => void }) {
  const id = assetIn(zone.sound), sound = useWave(id), snapTo = useSnap(sound.buffer, true), seconds = sound.info?.seconds ?? 0;
  const [draft, setDraft] = useState<{ loopStart?: number; loopEnd?: number }>({});
  const on = zone.loopEnd > zone.loopStart, from = seconds ? draft.loopStart ?? zone.loopStart / seconds : 0, to = seconds ? draft.loopEnd ?? zone.loopEnd / seconds : 1;
  const paint = useCallback((view: View) => (ctx: CanvasRenderingContext2D, w: number, h: number, token: (n: string) => string) => {
    const x = (s: number) => ((s - view.from) / (view.to - view.from)) * w;
    if (on) { ctx.fillStyle = token('--accent-soft'); ctx.fillRect(x(from), 0, x(to) - x(from), h); }
  }, [on, from, to]);
  if (!id || sound.state === 'missing') return <MissingSound name={sound.info?.name ?? null} onPick={onSound} onFiles={onFiles} />;
  if (!sound.wave) return <div className="pane-loading" role="status">Loading the sound…</div>;
  const least = Math.min(0.5, 0.002 / Math.max(seconds, 0.004));
  const move = (which: 'loopStart' | 'loopEnd', share: number, fine: boolean) => {
    const v = fine ? share : snapTo(share), a = which === 'loopStart' ? Math.max(0, Math.min(v, to - least)) : from, b = which === 'loopEnd' ? Math.min(1, Math.max(v, from + least)) : to;
    onLoop(a * seconds, b * seconds, fine ? which : undefined);
  };
  return (
    <WaveView wave={sound.wave} label="Sound of this part" over={paint} tools={<Toggle on={on} label="Loop" title="Repeat the marked piece for as long as the key is down" onChange={(yes) => (yes ? onLoop(snapTo(0.4) * seconds, snapTo(0.9) * seconds) : onLoop(0, 0))} />}>
      {(place) => on && ([['loopStart', 'Loop start', from], ['loopEnd', 'Loop end', to]] as const).map(([k, label, share]) => (
        <WaveHandle key={k} at={share} label={label} kind="loop" text={label} seconds={seconds} place={place} onDraft={(v) => setDraft(v === null ? {} : { [k]: k === 'loopStart' ? Math.min(v, to - least) : Math.max(v, from + least) })} onMove={(v, fine) => move(k, v, fine)} />
      ))}
    </WaveView>
  );
}

interface MapProps { zones: readonly Zone[]; at: number; lit: ReadonlySet<number>; label: (z: Zone) => string; edge: (v: number, e: Edge) => string; onPick: (i: number, play: boolean) => void; onEdge: (e: Edge, to: number, key: string) => void }
/** All parts at once: keys from left to right, and loudness from the bottom up. The edges of the chosen one can be dragged. */
function ZoneMap({ zones, at, lit, label, edge, onPick, onEdge }: MapProps) {
  const box = useRef<HTMLDivElement>(null), drag = useRef<{ edge: Edge; key: string } | null>(null), zone = zones[at];
  const place = (z: Zone) => ({ left: `${(z.low / 128) * 100}%`, width: `${((z.high - z.low + 1) / 128) * 100}%`, bottom: `${(z.soft / 128) * 100}%`, height: `${((z.loud - z.soft + 1) / 128) * 100}%` });
  const start = (e: PointerEvent<HTMLElement>, name: Edge) => { if (e.button) return; e.preventDefault(); e.stopPropagation(); e.currentTarget.focus({ preventScroll: true }); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { edge: name, key: `drag-${name}-${e.timeStamp}` }; };
  const move = (e: PointerEvent) => {
    const d = drag.current, r = box.current?.getBoundingClientRect();
    if (!d || !r) return;
    const across = ((e.clientX - r.left) / r.width) * 128, up = ((r.bottom - e.clientY) / r.height) * 128;
    // The edge is a line between two keys: the lowest key lies after it and the highest before it.
    onEdge(d.edge, d.edge === 'low' ? Math.round(across) : d.edge === 'high' ? Math.round(across) - 1 : d.edge === 'soft' ? Math.round(up) : Math.round(up) - 1, d.key);
  };
  const keys = (e: KeyboardEvent, name: Edge) => {
    const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -12, PageUp: 12 }[e.key];
    if (!by) return;
    e.preventDefault(); e.stopPropagation(); onEdge(name, zone[name] + by, name);
  };
  const walk = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key], to = at + (by ?? 0);
    if (!by || !zones[to]) return;
    e.preventDefault(); onPick(to, false); box.current?.querySelector<HTMLElement>(`[data-part="${to}"]`)?.focus();
  };
  return (
    <div className="zn-map" ref={box} role="group" aria-label="Parts" data-owns-arrows>
      {[...lit].map((p) => <i key={p} className="zn-lit" style={{ left: `${(p / 128) * 100}%` }} />)}
      {Array.from({ length: 10 }, (_, i) => <i key={i} className="zn-octave" style={{ left: `${((i + 1) * 1200) / 128}%` }} />)}
      {zones.map((z, i) => <button key={i} type="button" data-part={i} className={i === at ? 'here' : ''} style={place(z)} tabIndex={i === at ? 0 : -1} aria-pressed={i === at} aria-label={label(z)} title={label(z)} onClick={() => onPick(i, true)} onKeyDown={walk} />)}
      <div className="zn-edges" style={place(zone)}>
        {EDGES.map(([name, text]) => <span key={name} className={`zn-edge ${name}`} role="slider" tabIndex={0} aria-label={text} aria-orientation={name === 'low' || name === 'high' ? 'horizontal' : 'vertical'} aria-valuemin={0} aria-valuemax={127} aria-valuenow={zone[name]} aria-valuetext={edge(zone[name], name)}
          onPointerDown={(e) => start(e, name)} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onKeyDown={(e) => keys(e, name)} />)}
      </div>
    </div>
  );
}
