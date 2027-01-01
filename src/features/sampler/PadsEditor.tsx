import { useCallback, useMemo, useRef, useState } from 'react';
import { useStudio } from '../../app/studio';
import { formatParam, type ParamDef } from '../../audio/fx/types';
import { encodeWav } from '../../audio/wav';
import { IconPiano, IconTrash } from '../../components/Icons';
import { NumberField } from '../../components/NumberField';
import { plainName } from '../../state/clips';
import type { Pad, PadsPatch } from '../../state/daw';
import { placeAll, renewPatterns } from '../../state/patterns';
import { updateTrack, type Project, type Track } from '../../state/project';
import { addMarker, bankNotes, banksOf, dropPad, freeNote, markersOf, MAX_PADS, moveMarker, newPad, PAD_BASE, padsFromSlices, putPad, removeMarker, renderSlice, withPad, type Slice } from '../../state/slices';
import { openPattern } from '../band/openPattern';
import { gainToDb } from '../band/taper';
import { FILE_KINDS, fileName } from '../io/fileNames';
import { saveFile } from '../io/saveFile';
import { ChopBar } from './ChopBar';
import { Dial, Toggle } from './Dial';
import { changeSound, importSounds, tempoOfSound, touchSound, useLibrary } from './library';
import { chopToPads, LEAST, replayOf, timingOf, type Timing } from './make';
import { PadGrid } from './PadGrid';
import { panName } from './params';
import { hasTrack, sayImport, setPatch, useFacts } from './patch';
import { FileButton, Head, MissingSound, SoundSelect } from './shared';
import { useNotes } from './useNotes';
import { usePadKeys } from './usePadKeys';
import { useSoundDrop } from './useSoundDrop';
import { assetIn, useSnap, useWave } from './useWave';
import { WaveHandle, WaveView, type View } from './WaveView';

const PITCH: ParamDef = { id: 'pitch', name: 'Pitch', min: -48, max: 48, def: 0, unit: 'st', step: 1 };
const LEVEL: ParamDef = { id: 'gain', name: 'Level', min: -36, max: 18, def: 0, unit: 'dB', step: 0.1 };
const PAN: ParamDef = { id: 'pan', name: 'Pan', min: -1, max: 1, def: 0, unit: '', step: 0.02 };
const ATTACK: ParamDef = { id: 'attack', name: 'Attack', min: 0, max: 5, def: 0, unit: 's', step: 0.001 };
const RELEASE: ParamDef = { id: 'release', name: 'Release', min: 0, max: 10, def: 0.02, unit: 's', step: 0.001 };
const TONE: ParamDef = { id: 'lowpass', name: 'Tone', min: 20, max: 20000, def: 20000, unit: 'Hz', scale: 'log' };

export function PadsEditor({ track, patch }: { track: Track; patch: PadsPatch }) {
  const studio = useStudio(), { toast, api } = studio;
  const root = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState(PAD_BASE), [bankChosen, setBank] = useState(0), [always, setAlways] = useState(false), [snap, setSnap] = useState(true);
  const [plan, setPlan] = useState<Slice[] | null>(null), [draft, setDraft] = useState<{ at: number; to: number } | null>(null), [saving, setSaving] = useState(false);
  const banks = banksOf(patch), bank = banks.includes(bankChosen) || bankChosen <= Math.max(...banks) + 1 ? bankChosen : 0;
  // The pad may have gone with an undo.
  const selected = bankNotes(bank).includes(chosen) ? chosen : bankNotes(bank)[0];
  const pad = patch.pads.find((p) => p.note === selected) ?? null;
  const ref = pad?.sound ?? patch.pads[0]?.sound, assetId = assetIn(ref);
  const sound = useWave(assetId), { sound: known } = useFacts(assetId), snapTo = useSnap(sound.buffer, snap);
  const notes = useNotes(patch);
  const select = useCallback((note: number) => { setChosen(note); setBank(Math.floor((note - PAD_BASE) / 16)); }, []);
  usePadKeys(root, always, bank, notes, select);

  const edit = (change: (p: PadsPatch) => PadsPatch, key?: string) => setPatch(studio, track.id, (p) => (p.type === 'pads' ? change(p) : p), key);
  const editPad = (change: Partial<Pad>, key?: string) => edit((p) => withPad(p, selected, change), key && `${key}-${selected}`);
  const seconds = sound.info?.seconds ?? 0, least = seconds ? LEAST / seconds : 0;

  // What is on screen: the song, with the cut that is being dragged where the pointer is.
  const shown = useMemo(() => (draft && ref ? moveMarker(patch, ref, draft.at, draft.to, least) : patch), [patch, draft, ref, least]);
  const mine = shown.pads.filter((p) => p.sound === ref), markers = ref ? markersOf(shown, ref) : [];

  const tempo = known && tempoOfSound(known.meta), timing: Timing = { seconds, bpm: tempo?.bpm ?? null, estimated: !!tempo?.estimated };
  /**
   * Put other cuts on the pads. The pattern that replayed the old ones replays the new ones. One that was
   * changed by hand is left alone.
   */
  const recut = (next: PadsPatch, t: Timing) => {
    let left = false;
    const change = (p: Project): Project => {
      const recutOnly = updateTrack(p, track.id, { patch: next }), { patterns, start } = replayOf(p, next, t);
      const used = p.blocks.some((b) => b.trackId === track.id), done = used ? renewPatterns(recutOnly, track.id, replayOf(p, patch, timing).patterns, patterns) : patterns.length ? placeAll(recutOnly, track.id, patterns, start) : null;
      left = used && !done;
      return done ?? recutOnly;
    };
    const after = api.update(change);
    return { after, says: left ? '. The pattern on the timeline was changed by hand, so it stays as it is' : '' };
  };
  /** Write a new pattern that plays the cuts in their order, from the bar the playhead is in. */
  const writePattern = () => {
    const { patterns, start } = replayOf(api.current(), { ...patch, pads: patch.pads.filter((p) => p.sound === ref) }, timing);
    const done = patterns.length ? placeAll(api.current(), track.id, patterns, start) : null;
    if (!done) { toast(patterns.length ? 'The song has no room for more patterns.' : 'Cut the sound first.'); return; }
    const after = api.update(() => done);
    openPattern(track.id, patterns[0].id);
    toast('The cuts are on the timeline in their order, as a pattern', { label: 'Undo', run: () => { api.undoIfLatest(after); } });
  };

  const replace = (slices: readonly Slice[]) => {
    if (!ref) return;
    const had = patch.pads.length, made = padsFromSlices(ref, patch.name, slices.map((s) => ({ start: snapTo(s.start), end: snapTo(s.end) })).filter((s) => s.end > s.start));
    const { after, says } = recut(made.patch, timing);
    setChosen(PAD_BASE); setBank(0);
    toast(`Cut into ${made.patch.pads.length} pads${made.left ? `. ${made.left} more did not fit` : ''}${says}`, had ? { label: 'Undo', run: () => { api.undoIfLatest(after); } } : undefined);
  };
  const addCut = (at: number) => {
    if (!ref) return;
    const r = addMarker(patch, ref, snapTo(at), least);
    if (r === 'full') toast(`All ${MAX_PADS} pads are in use. Take a cut away first.`);
    else if (r === 'close') toast('There is a cut here already.');
    else { edit(() => r.patch); select(r.note); }
  };
  const chopOther = async (id: string) => {
    const made = await chopToPads(id).catch(() => null), time = made && await timingOf(id);
    if (!made || !time) { toast('This sound cannot be played.'); return; }
    if (!hasTrack(studio, track.id)) return;
    const { after, says } = recut(made.patch, time);
    void touchSound(id);
    setChosen(PAD_BASE); setBank(0);
    toast(`Cut “${made.patch.name}” into ${made.patch.pads.length} pads${says}`, { label: 'Undo', run: () => { api.undoIfLatest(after); } });
  };
  /** Put whole sounds on pads, from one pad on. */
  const load = (note: number, sounds: { id: string; name: string }[]) => {
    edit((p) => {
      let next = p, at: number | null = note;
      for (const s of sounds) { if (at === null || at > 127) break; next = putPad(next, newPad(at, `asset:${s.id}`, plainName(s.name))); at = sounds.length > 1 ? freeNote(next) : null; }
      return next;
    });
    sounds.forEach((s) => void touchSound(s.id));
    select(note);
  };
  const files = async (list: File[], then: (sounds: { id: string; name: string }[]) => void) => { const r = await importSounds(list); sayImport(toast, r); const got = [...r.added, ...r.known]; if (got.length) then(got); };
  const { sounds } = useLibrary(), nameOf = (id: string) => sounds.find((s) => s.info.id === id)?.info.name ?? 'Sound';
  const onPad = (note: number, d: { assetId?: string; files?: File[] }) => { if (d.assetId) load(note, [{ id: d.assetId, name: nameOf(d.assetId) }]); else if (d.files) void files(d.files, (s) => load(note, s)); };
  const { on: over, drop } = useSoundDrop((d) => { if (d.assetId) void chopOther(d.assetId); else if (d.files) void files(d.files.slice(0, 1), ([s]) => void chopOther(s.id)); });

  const piece = async () => {
    if (!pad || !sound.buffer) return null;
    const channels = Array.from({ length: sound.buffer.numberOfChannels }, (_, c) => sound.buffer!.getChannelData(c)), out = renderSlice(channels, sound.buffer.sampleRate, pad);
    return out[0]?.length ? encodeWav(out, sound.buffer.sampleRate, 24) : null;
  };
  const pieceName = pad ? `${plainName(sound.info?.name ?? patch.name)} ${pad.name || `pad ${selected - PAD_BASE + 1}`}` : '';
  const exportPiece = async () => {
    const wav = await piece();
    if (!wav) { toast('There is nothing on this pad to export.'); return; }
    try { const outcome = await saveFile(wav, pieceName, FILE_KINDS.wav); if (outcome !== 'cancelled') toast(`Sound ${outcome}`); } catch { toast('The file could not be saved.'); }
  };
  const keepPiece = async () => {
    setSaving(true);
    try {
      const wav = await piece();
      if (!wav) { toast('There is nothing on this pad to save.'); return; }
      const r = await importSounds([new File([wav], fileName(pieceName, FILE_KINDS.wav), { type: FILE_KINDS.wav.mime })], { category: 'One-Shots', folder: known?.meta.folder ?? '' });
      if (r.added.length) toast(`Saved “${pieceName}” in your sounds`); else sayImport(toast, r);
    } finally { setSaving(false); }
  };

  const paint = useCallback((view: View) => (ctx: CanvasRenderingContext2D, w: number, h: number, token: (n: string) => string) => {
    if (!plan) return;
    ctx.strokeStyle = token('--accent'); ctx.lineWidth = 1; ctx.setLineDash([3, 3]); ctx.beginPath();
    for (const s of plan) for (const at of [s.start, s.end]) { const x = Math.round(((at - view.from) / (view.to - view.from)) * w) + 0.5; if (x >= 0 && x <= w) { ctx.moveTo(x, 0); ctx.lineTo(x, h); } }
    ctx.stroke(); ctx.setLineDash([]);
  }, [plan]);
  const pressed = useRef<number | null>(null);

  return (
    <div ref={root} className="sm" tabIndex={-1} aria-label="Pads editor" role="region">
      <Head track={track} patch={patch} assetId={assetId}>
        <button type="button" className={`sm-toggle ${always ? 'on' : ''}`} aria-pressed={always} title="Play the pads with 1 to 4, Q to R, A to F and Z to V wherever you are in the workspace. Without this they play while the sampler has the focus" onClick={() => setAlways(!always)}><IconPiano size={15} />Pad play</button>
      </Head>
      <div className="sm-body">
        <div className="sm-side">
          <PadGrid patch={shown} bank={bank} selected={selected} notes={notes} onSelect={select} onDropSound={onPad} />
          <div className="sm-banks" role="group" aria-label="Banks of pads">
            {[...new Set([...banks, ...(freeNote(patch) !== null && Math.max(...banks) < 5 ? [Math.max(...banks) + 1] : [])])].map((b) => (
              <button key={b} type="button" aria-pressed={b === bank} aria-label={`Bank ${b < 0 ? `low ${-b}` : String.fromCharCode(65 + b)}`} onClick={() => { setBank(b); setChosen(bankNotes(b)[0]); }}>{b < 0 ? `Low ${-b}` : String.fromCharCode(65 + b)}</button>
            ))}
          </div>
        </div>
        <div className={`sm-main ${over ? 'over' : ''}`} {...drop}>
          {ref && sound.state === 'missing' ? <MissingSound name={sound.info?.name ?? null} onPick={(id) => void chopOther(id)} onFiles={(f) => void files(f.slice(0, 1), ([s]) => void chopOther(s.id))} />
            : !ref ? <div className="sm-missing"><p>These pads are empty. Drop a sound here to cut it, or drop sounds on single pads.</p><div><FileButton label="Choose a file" onFiles={(f) => void files(f.slice(0, 1), ([s]) => void chopOther(s.id))} /><SoundSelect label="Cut one of your sounds" onPick={(id) => void chopOther(id)} /></div></div>
              : !assetId ? <div className="sm-missing"><p>{pad ? `“${pad.name}” plays a sound that is built in, so there is no recording to cut.` : 'This kit plays sounds that are built in.'} Its settings are below. Choose a recording to cut into new pads.</p><div><FileButton label="Choose a file" onFiles={(f) => void files(f.slice(0, 1), ([s]) => void chopOther(s.id))} /><SoundSelect label="Cut one of your sounds" onPick={(id) => void chopOther(id)} /></div></div>
              : !sound.wave ? <div className="pane-loading" role="status">Loading the sound…</div> : (
                <>
                  <ChopBar key={assetId} sound={sound} tempo={tempo} heard={known?.meta.heard?.tempo ?? null} onTempo={(bpm) => { if (assetId) void changeSound(assetId, () => ({ bpm })); }} onPlan={setPlan} onChop={replace} />
                  <WaveView key={`${assetId}`} wave={sound.wave} label="Slices" over={paint}
                    onPress={(at, e) => { const hit = mine.find((p) => at >= p.start && at < p.end); if (hit) { select(hit.note); pressed.current = hit.note; notes.press(hit.note, 100, e.timeStamp); } }}
                    onLift={() => { if (pressed.current !== null) { notes.lift(pressed.current); pressed.current = null; } }} onDouble={addCut}
                    tools={<>
                      <Toggle on={snap} label="Snap to zero" title="Put cuts where the wave crosses zero, so they do not click" onChange={setSnap} />
                      <button type="button" className="btn" disabled={!pad} onClick={() => { if (pad) addCut((pad.start + pad.end) / 2); }}>Cut this slice in two</button>
                      <button type="button" className="btn" disabled={mine.length < 2} title={mine.length < 2 ? 'Cut the sound first' : 'Put a pattern on the timeline that plays the slices in their order, from the bar the playhead is in'} onClick={writePattern}>Write a pattern</button>
                      <span className="sm-hint">Double-click the waveform to cut</span>
                    </>}>
                    {(place) => (
                      <>
                        {mine.map((p) => { const a = place.left(p.start), b = place.left(p.end); return b < 0 || a > 100 ? null : <div key={p.note} className={`sm-slice ${p.note === selected ? 'selected' : ''} ${notes.lit.has(p.note) ? 'lit' : ''}`} style={{ left: `${a}%`, width: `${b - a}%` }} aria-hidden><span className="mono">{p.note - PAD_BASE + 1}</span></div>; })}
                        {markers.map((m, i) => {
                          const own = m.starts.includes(selected) || m.ends.includes(selected);
                          // While a cut is dragged it is drawn at the pointer, but it is still the same cut. So it is known by its order.
                          return <WaveHandle key={i} at={m.at} label={`Cut ${i + 1}`} seconds={seconds} place={place} selected={own} tab={own}
                            onFocus={() => { if (m.starts.length && !m.starts.includes(selected)) select(m.starts[0]); }}
                            onDraft={(to) => { setDraft((d) => (to === null ? null : { at: d?.at ?? m.at, to })); }}
                            onMove={(to, fine) => edit((p) => moveMarker(p, ref, draft?.at ?? m.at, fine ? to : snapTo(to), least), fine ? `cut-${i}` : undefined)}
                            onRemove={() => { edit((p) => removeMarker(p, ref, m.at)); }} />;
                        })}
                      </>
                    )}
                  </WaveView>
                </>
              )}
          <PadPanel key={selected} note={selected} pad={pad} onEdit={editPad} onPick={(id) => onPad(selected, { assetId: id })} onFiles={(f) => onPad(selected, { files: f })} onRemove={() => edit((p) => dropPad(p, selected))}
            onAll={() => { if (!pad) return; const { pitch, gain, pan, attack, release, tone, oneShot, reverse, choke } = pad; edit((p) => ({ ...p, pads: p.pads.map((x) => ({ ...x, pitch, gain, pan, attack, release, tone, oneShot, reverse, choke })) })); toast('All pads have these settings now'); }}
            onExport={() => void exportPiece()} onKeep={() => void keepPiece()} ready={!!sound.buffer && !saving} />
        </div>
      </div>
    </div>
  );
}


interface PanelProps { note: number; pad: Pad | null; ready: boolean; onEdit: (change: Partial<Pad>, key?: string) => void; onPick: (id: string) => void; onFiles: (f: File[]) => void; onRemove: () => void; onAll: () => void; onExport: () => void; onKeep: () => void }

function PadPanel({ note, pad, ready, onEdit, onPick, onFiles, onRemove, onAll, onExport, onKeep }: PanelProps) {
  const number = note - PAD_BASE + 1;
  if (!pad) return <section className="sm-panel" aria-label={`Pad ${number}`}><p className="sm-empty">Pad {number} is empty.</p><div className="sm-row"><SoundSelect label="Put a sound on it" onPick={onPick} /><FileButton label="Choose a file" onFiles={onFiles} multiple /></div></section>;
  return (
    <section className="sm-panel" aria-label={`Pad ${number}`}>
      <div className="sm-row">
        <span className="sm-pad-title mono">Pad {number}</span>
        <input className="input" aria-label="Name of the pad" maxLength={40} defaultValue={pad.name} key={pad.name} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={(e) => { const name = e.target.value.trim(); if (name !== pad.name) onEdit({ name }); }} />
        <Toggle on={pad.oneShot} label="One shot" title="Play the slice to its end, however short the pad is pressed" onChange={(oneShot) => onEdit({ oneShot })} />
        <Toggle on={pad.reverse} label="Reverse" onChange={(reverse) => onEdit({ reverse })} />
        <span className="sm-field"><span>Choke group</span><NumberField value={pad.choke} min={0} max={16} label="Choke group: pads in the same group cut each other off" format={(v) => (v ? String(v) : 'None')} parse={(t) => (/^none$/i.test(t.trim()) ? 0 : /^\d+$/.test(t.trim()) ? Number(t) : null)} onChange={(choke, key) => onEdit({ choke }, key)} /></span>
      </div>
      <div className="sm-dials">
        <Dial def={PITCH} value={pad.pitch} onChange={(pitch, k) => onEdit({ pitch }, k)} />
        <Dial def={LEVEL} value={Math.max(LEVEL.min, gainToDb(pad.gain))} format={(v) => (v <= LEVEL.min ? 'Silent' : formatParam(LEVEL, v))} onChange={(v, k) => onEdit({ gain: v <= LEVEL.min ? 0 : 10 ** (v / 20) }, k)} />
        <Dial def={PAN} value={pad.pan} format={panName} onChange={(pan, k) => onEdit({ pan }, k)} />
        <Dial def={ATTACK} value={pad.attack} onChange={(attack, k) => onEdit({ attack }, k)} />
        <Dial def={RELEASE} value={pad.release} onChange={(release, k) => onEdit({ release }, k)} />
        <Dial def={TONE} value={pad.tone} format={(v) => (v >= 19999 ? 'Open' : formatParam(TONE, v))} onChange={(tone, k) => onEdit({ tone }, k)} />
      </div>
      <div className="sm-row">
        <button type="button" className="btn" disabled={!ready} onClick={onExport}>Export as WAV</button>
        <button type="button" className="btn" disabled={!ready} onClick={onKeep}>Save as a new sound</button>
        <button type="button" className="btn ghost" onClick={onAll}>Use these settings on all pads</button>
        <span className="sm-gap" />
        <button type="button" className="btn ghost" onClick={onRemove}><IconTrash size={15} />Clear pad</button>
      </div>
    </section>
  );
}
