import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { setUi, useShows, useStudio, useUi } from '../../app/studio';
import { soundingRegions, toMono } from '../../audio/analysis';
import { analyse } from '../../audio/analysis/run';
import { isSliced, loadAsset, shapedSeconds } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import { isArmed, useRecording } from '../../app/recording';
import type { ParamDef, Unit } from '../../audio/fx/types';
import { Seg } from '../../components/ui';
import { NumberField } from '../../components/NumberField';
import { tempoOf } from '../../music/tempo';
import { addMarker, clearMarkers, cutSilence, heardTime, moveMarker, quantiseClip, removeMarker, setCharacter, speedForTempo } from '../../state/clipTiming';
import { reverseClip, stretchClips, updateClips } from '../../state/clips';
import { dragEnd, dragStart, heardAt, isWaiting, lanesOf, swapTake, takeNumber } from '../../state/takes';
import { takeOf } from '../takes/useTakes';
import type { AudioClip, Character } from '../../state/daw';
import { addHit, clearHits, foundHits, hitsIn, moveHit, removeHit } from '../../state/hits';
import type { Project } from '../../state/project';
import { audioFile, useAudioFiles } from '../arrange/useAudioFiles';
import { useClipActions } from '../arrange/useClipActions';
import { analyseAsset, chopSample, openInSampler, type SoundFacts } from '../sampler/actions';
import { Dial, Toggle } from '../sampler/Dial';
import { changeSound } from '../sampler/library';
import '../sampler/sampler.css';
import { keyName } from '../sampler/patch';
import { WaveHandle, WaveView, type View } from '../sampler/WaveView';
import './audio.css';
import { NotesView } from './NotesView';
import { GRIDS } from './grids';
import { heardTempo } from './heardTempo';
import { RecordHere } from './RecordHere';
import { VocalPresetButton } from '../mixer/VocalPresets';
import { Together } from './Together';
import { useShaped } from './useShaped';
import { useSpectrum } from './useSpectrum';
import { BreathPanel } from './BreathPanel';

const def = (id: string, name: string, min: number, max: number, usual: number, unit: Unit, step?: number, scale?: 'log'): ParamDef => ({ id, name, min, max, def: usual, unit, step, scale });
const LEVEL = def('level', 'Level', -36, 18, 0, 'dB', 0.1), PITCH = def('pitch', 'Pitch', -24, 24, 0, 'st', 1), FINE = def('fine', 'Fine', -50, 50, 0, 'ct', 1), SPEED = def('speed', 'Speed', 25, 400, 100, '%', 0.1, 'log');
const FORMANT = def('formants', 'Formants', -12, 12, 0, 'st', 0.1);
const CHARACTERS: readonly [Character | 'mix', string, string][] = [
  ['mix', 'Full mix', ''], ['voice', 'Voice', 'For one voice without a backing track. With Keep formants on, only what has a clear pitch is moved.'],
  ['drums', 'Drums', 'Cut at the markers and never stretched, so each hit stays as it was played. Long notes are cut short or repeated.'],
];
/** More hits than this in view are drawn as ticks only. */
const MANY = 300;
const db = (gain: number) => (gain > 0.001 ? 20 * Math.log10(gain) : -36);

/** What was looked at last. Another recording opens the same way. */
let lastView: 'sound' | 'notes' | 'spectrum' = 'sound';

/** Everything about the recording that is selected on the timeline. The file itself is never changed. */
export function AudioEditor() {
  const { project: p, track } = useStudio(), actions = useClipActions(), ids = useUi((s) => s.clipIds), trackId = useUi((s) => s.trackId);
  const recording = useRecording((s) => s.status === 'recording' && !!track && isArmed(s, track.id));
  const mine = p.clips.filter((c) => ids.has(c.id)), clip = mine[0] ?? null;
  if (clip && mine.length === 1) return <ClipEditor key={clip.id} clip={clip} />;
  if (clip) return <Together clips={mine} />;
  const near = p.clips.filter((c) => c.trackId === trackId && !isWaiting(c)).sort((a, b) => a.start - b.start)[0];
  if (track?.kind === 'audio' && (recording || ((!trackId || trackId === track.id) && !p.clips.some((c) => c.trackId === track.id)))) return <RecordHere track={track} />;
  return (
    <div className="sm-start">
      <h2>No recording is selected</h2>
      <p>Choose a recording on the timeline to trim, stretch, tune and tidy it here.</p>
      <div className="sm-row">
        {near && <button type="button" className="btn primary" onClick={() => setUi({ clipIds: new Set([near.id]) })}>Edit {near.name}</button>}
        <button type="button" className="btn" onClick={actions.pick}>Import audio…</button>
      </div>
    </div>
  );
}

function ClipEditor({ clip: c }: { clip: AudioClip }) {
  const { api, project: p, toast, flats } = useStudio(), sound = useShaped(c);
  useAudioFiles([c.asset]);
  const file = audioFile(c.asset), seconds = file.info?.seconds ?? 0, total = seconds ? shapedSeconds(seconds, c) : 0;
  const [draft, setDraft] = useState<{ id: string; at: number } | null>(null), [marker, setMarker] = useState<number | null>(null);
  const [editing, setEditing] = useState(false), [hit, setHit] = useState<number | null>(null), [busy, setBusy] = useState(false);
  const [sense, setSense] = useState(0.5), [grid, setGrid] = useState(120), [strength, setStrength] = useState(100), [floor, setFloor] = useState(-48);
  const [facts, setFacts] = useState<{ asset: string; facts: SoundFacts } | null>(null);
  const [chosenView, setView] = useState(lastView), studio = useShows('studio'), advanced = useShows('advanced'), view = advanced ? chosenView : 'sound';
  const spectrum = useSpectrum(sound.buffer ?? null, view === 'spectrum');
  const known = facts?.asset === c.asset ? facts.facts : null, bpm = known?.tempo?.bpm ?? null;
  const edit = (f: (now: Project) => Project, key?: string) => api.update(f, key ? { key: `${c.id}-${key}` } : undefined);
  const patch = (x: Partial<AudioClip>, key?: string) => edit((now) => updateClips(now, [c.id], x), key);

  // ---------- where things are ----------
  const long = c.loopLength || c.length, end = c.offset + long;
  const at = (id: string, heard: number) => (draft?.id === id ? draft.at : total ? Math.min(1, heard / total) : 0);
  const from = at('start', c.offset), to = at('end', end), fadeIn = at('fadeIn', c.offset + c.fadeIn), fadeOut = at('fadeOut', c.offset + c.length - c.fadeOut);
  const lines = useMemo(() => (seconds ? hitsIn(c, seconds) : []), [c, seconds]);
  const beats = useMemo(() => {
    const tempo = tempoOf(p), last = tempo.after(c.start, long), out: { at: number; beat: boolean }[] = [];
    for (let t = Math.ceil(c.start / grid) * grid; t <= last && out.length < 4000; t += grid) out.push({ at: c.offset + tempo.between(c.start, t), beat: t % 480 === 0 });
    return out;
  }, [p, c.start, c.offset, long, grid]);
  const soft = useMemo(() => (seconds ? (c.dips ?? []).filter((d) => d.db < 0).map((d) => [d.start, d.end].map((t) => heardTime(seconds, c, c.reverse ? seconds - t : t)).sort((a, b) => a - b)) : []), [c, seconds]), under = spectrum.draw;
  const paint = useCallback((view: View) => (ctx: CanvasRenderingContext2D, w: number, h: number, token: (n: string) => string) => {
    const x = (s: number) => ((s - view.from) / (view.to - view.from)) * w;
    under?.(view, ctx, w, h, token);
    // The grid that hits are fitted to, once its lines are far enough apart to be told from each other.
    const gap = total ? (w * (beats[1]?.at - beats[0]?.at)) / total / (view.to - view.from) : 0;
    ctx.fillStyle = token('--line-strong');
    if (gap * (480 / grid) >= 7) for (const b of beats) if (b.beat || gap >= 7) { ctx.globalAlpha = b.beat ? 0.9 : 0.45; ctx.fillRect(Math.round(x(b.at / total)), 0, 1, h); }
    ctx.globalAlpha = 0.18; ctx.fillStyle = token('--accent');
    for (const [a, b] of soft) ctx.fillRect(x(a / total), 0, Math.max(1, x(b / total) - x(a / total)), h);
    ctx.globalAlpha = 0.72; ctx.fillStyle = token('--paper');
    ctx.fillRect(0, 0, Math.max(0, x(from)), h); ctx.fillRect(Math.min(w, x(to)), 0, w, h);
    ctx.globalAlpha = 1; ctx.strokeStyle = token('--accent'); ctx.lineWidth = 1.5; ctx.beginPath();
    if (fadeIn > from) { ctx.moveTo(x(from), h); ctx.lineTo(x(fadeIn), 0); }
    if (fadeOut < to && !c.loopLength) { ctx.moveTo(x(fadeOut), 0); ctx.lineTo(x(to), h); }
    ctx.stroke();
    ctx.globalAlpha = 0.6; ctx.lineWidth = 1; ctx.beginPath();
    if (!editing || lines.length > MANY) for (const { heard } of lines) { const s = heard / total; if (s >= view.from && s <= view.to) { ctx.moveTo(x(s), 0); ctx.lineTo(x(s), 10); } }
    ctx.stroke(); ctx.globalAlpha = 1;
  }, [from, to, fadeIn, fadeOut, lines, c.loopLength, beats, grid, total, editing, soft, under]);

  const move = (id: string, share: number) => {
    const heard = share * total;
    if (id === 'fadeIn') { patch({ fadeIn: Math.max(0, Math.min(c.length - c.fadeOut, heard - c.offset)) }, id); return; }
    if (id === 'fadeOut') { patch({ fadeOut: Math.max(0, Math.min(c.length - c.fadeIn, c.offset + c.length - heard)) }, id); return; }
    if (id === 'end' && c.loopLength) { patch({ loopLength: Math.max(0.02, heard - c.offset) }, id); return; }
    edit((now) => { const tick = tempoOf(now).after(c.start, heard - c.offset); return id === 'start' ? dragStart(now, c.id, tick) : dragEnd(now, c.id, tick, total); }, id);
  };
  const handle = (id: string, label: string, share: number, kind: 'start' | 'end' | 'fade', text: string) => ({ at: share, label, kind, text, onDraft: (v: number | null) => setDraft(v === null ? null : { id, at: v }), onMove: (v: number) => move(id, v) });

  // ---------- things that listen to the sound ----------
  /** Looks for hits in the file, in seconds of it. Null when that was not possible. */
  const detect = async (sensitivity = sense): Promise<number[] | null> => {
    setBusy(true);
    try {
      const b = await loadAsset(c.asset, engine.ensure().sampleRate);
      return b && (await analyse(b, { kind: 'attacks', sensitivity })).map((a) => a.at * b.duration);
    } catch { toast('The sound could not be analysed.', undefined, true); return null; } finally { setBusy(false); }
  };
  /** The song with the hits of this recording in it. They are only looked for when nobody has yet. */
  const withHits = async (): Promise<((now: Project) => Project) | null> => {
    if (lines.length) return (now) => now;
    const found = await detect();
    if (!found) return null;
    const put = (now: Project) => foundHits(now, c.id, found);
    if (heardHits(put(api.current())).length) return put;
    toast('No hits were found. Try a higher sensitivity.');
    return null;
  };
  const heardHits = (now: Project) => { const x = now.clips.find((y) => y.id === c.id); return x ? hitsIn(x, seconds).map((h) => h.heard) : []; };
  const find = async (sensitivity?: number) => {
    const found = await detect(sensitivity);
    if (!found) return;
    edit((now) => foundHits(now, c.id, found), 'find');
    setHit(null);
    if (!heardHits(api.current()).length) toast('No hits were found. Try a higher sensitivity.');
  };
  const later = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(later.current), []);
  const again = (sensitivity: number) => { clearTimeout(later.current); later.current = setTimeout(() => void find(sensitivity), 250); };
  const hitAtPlayhead = () => {
    const s = tempoOf(p).between(c.start, engine.tick);
    if (s < 0 || s >= c.length) { toast('Put the playhead inside the recording first.'); return; }
    edit((now) => addHit(now, c.id, seconds, c.offset + (c.loopLength ? s % long : s)));
  };
  const quantise = async () => {
    const put = await withHits();
    if (!put) return;
    const align = (x: Project) => quantiseClip(x, c.id, seconds, heardHits(x), grid, strength / 100), fit = (now: Project) => align(put(now));
    const before = api.current(), ready = put(before), after = align(ready);
    if (after === ready) { toast('There is nothing to move in this recording.'); return; }
    const done = edit((now) => (now === before ? after : fit(now)));
    // Hits of a loop at another tempo land on the wrong lines, which looks like a fault of the fitting.
    const own = await heardTempo(c.asset), song = tempoOf(before).bpmAt(c.start);
    if (!own || [1, 2, 0.5].some((k) => Math.abs((own / c.stretch) * k / song - 1) < 0.02) || api.current() !== done) return;
    toast(`This sounds like ${+(own / c.stretch).toFixed(1)} BPM and the song is at ${+song.toFixed(1)}, so hits may be on the wrong beats.`, { label: 'Match the tempo and fit', run: () => {
      if (!api.undoIfLatest(done)) { toast('The song has been changed since. Match the tempo in the Tempo panel.'); return; }
      edit((now) => fit(stretchClips(put(now), [c.id], speedForTempo(now, c, own))));
    } });
  };
  const markHits = async () => {
    const put = await withHits();
    if (put) edit((now) => { const x = put(now); return heardHits(x).reduce((y, s) => addMarker(y, c.id, seconds, s), x); });
  };
  /** Choosing Voice turns Keep formants on, so leaving it turns that off again unless it was set by hand. */
  const plainFormants = (now: Project): Project => (c.character === 'voice' && c.formants === 0 ? { ...now, clips: now.clips.map((x) => { if (x.id !== c.id) return x; const { formants: _was, ...rest } = x; return rest; }) } : now);
  const choose = async (v: Character | 'mix') => {
    if (v !== 'drums') { edit((now) => { const x = setCharacter(now, c.id, seconds, v === 'mix' ? undefined : v); return v === 'voice' ? (c.formants === undefined ? updateClips(x, [c.id], { formants: 0 }) : x) : plainFormants(x); }); return; }
    const put = await withHits();
    if (put) edit((now) => { const x = put(now); return plainFormants(setCharacter(x, c.id, seconds, 'drums', heardHits(x))); });
  };
  const keep = (formants: number | undefined, key?: string) => edit((now) => ({ ...now, clips: now.clips.map((x) => { if (x.id !== c.id) return x; const { formants: _was, ...rest } = x; return formants === undefined ? rest : { ...rest, formants }; }) }), key);
  const listen = async () => {
    setBusy(true);
    try {
      const f = await analyseAsset(c.asset);
      setFacts({ asset: c.asset, facts: f });
      if (!f.tempo) toast('No steady tempo was found. Type it in if you know it.');
    } catch { toast('The sound could not be analysed.', undefined, true); } finally { setBusy(false); }
  };
  const setBpm = (v: number) => {
    setFacts({ asset: c.asset, facts: { key: known?.key ?? null, tempo: { bpm: v, estimated: false, confidence: 1, alternatives: known?.tempo?.alternatives ?? [], firstBeat: known?.tempo?.firstBeat ?? 0 } } });
    void changeSound(c.asset, () => ({ bpm: v })).catch(() => { /* remembering it is a help, not a need */ });
  };
  const silence = () => {
    if (!sound.buffer) return;
    const b = sound.buffer, x = toMono(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)));
    const r = cutSilence(api.current(), c.id, soundingRegions(x, b.sampleRate, { floor }).map((g) => ({ start: g.start / b.sampleRate, end: g.end / b.sampleRate })));
    if (!r.ids.length) { toast(c.loopLength ? 'Turn the loop off first.' : 'No silence was found at this level.'); return; }
    const done = api.update(() => r.project);
    setUi({ clipIds: new Set(r.ids) });
    toast(`Kept ${r.ids.length} ${r.ids.length === 1 ? 'part' : 'parts'} with sound`, { label: 'Undo', run: () => { api.undoIfLatest(done); } });
  };

  const takes = lanesOf(p, c.takes);
  const songBpm = tempoOf(p).bpmAt(c.start), semis = Math.round(c.pitch), ready = sound.state === 'ready' && !!sound.buffer && !!total, off = !ready || busy || sound.working;
  if (sound.state === 'missing' || file.state === 'missing') return <div className="sm-start"><h2>{c.name}</h2><p>The file of this recording is not on this device. Import it again to edit and hear it.</p></div>;
  if (sound.state === 'broken') return <div className="sm-start"><h2>{c.name}</h2><p>This browser cannot read the file of this recording.</p></div>;
  return (
    <div className="sm ae" role="region" aria-label="Audio editor" tabIndex={-1}>
      <header className="sm-head">
        <h2 className="ae-name">{c.name}</h2>
        <span className="sm-facts"><span>{c.length.toFixed(2)} s</span>{file.info && <span>{file.info.channels === 1 ? 'Mono' : 'Stereo'}, {(file.info.sampleRate / 1000).toFixed(1)} kHz</span>}{known && <span>{known.key ? `${keyName(known.key, flats)}${known.key.estimated ? ' (estimate)' : ''}` : 'No clear key'}</span>}</span>
        {advanced && <Seg label="View" value={view} options={[{ value: 'sound', label: 'Sound' }, { value: 'notes', label: 'Notes' }, { value: 'spectrum', label: 'Spectrum' }]} onChange={(v) => { lastView = v; setView(v); }} />}
        <span role="status" className="ae-status">{sound.working || busy || spectrum.working ? 'Working…' : spectrum.failed ? 'The spectrum could not be worked out.' : ''}</span>
        <span className="sm-gap" />
        <VocalPresetButton channel={c.trackId} />
        {takes.length > 1 && <label className="ae-takes">Take <select className="select" value={takeOf(p, c)?.id} onChange={(e) => { const id = e.target.value; const next = swapTake(api.current(), c.id, id), now = heardAt(next, c.takes, c.start + 1); edit(() => next); if (now) setUi({ clipIds: new Set([now.id]) }); }}>{takes.map((x) => <option key={x.id} value={x.id}>Take {takeNumber(takes, x)}, {x.length.toFixed(1)} s</option>)}</select></label>}
        {studio && <><button type="button" className="btn" onClick={() => openInSampler(c.asset)}>Open in sampler</button>
        <button type="button" className="btn" onClick={() => chopSample(c.asset, c.id)}>Chop</button></>}
      </header>
      <div className="sm-body"><div className="sm-main">
        {view === 'notes' && seconds ? <NotesView clip={c} seconds={seconds} sound={sound.state === 'ready' && !sound.working ? sound.buffer : null} /> : <>
        {sound.wave && total ? (
          <WaveView wave={sound.wave} label={`${view === 'spectrum' ? 'Spectrum' : 'Waveform'} of ${c.name}. Double-click to add a ${editing ? 'hit' : 'timing marker'}`} over={paint} onDouble={(s) => { if (!off) edit((now) => (editing ? addHit : addMarker)(now, c.id, seconds, s * total)); }}
            tools={<>
              <Toggle on={c.reverse} label="Reverse" onChange={() => edit((now) => reverseClip(now, c.id, total))} />
              <Toggle on={!!c.loopLength} label="Loop" title="Repeat the part between the two edges for as long as the clip lasts" onChange={() => patch({ loopLength: c.loopLength ? 0 : c.length })} />
              <Toggle on={c.mono} label="Mono" onChange={(mono) => patch({ mono })} />
              <Toggle on={c.mute} label="Mute" onChange={(mute) => patch({ mute })} />
            </>}>
            {(place) => <>
              <WaveHandle {...handle('start', 'Start', from, 'start', 'Start')} seconds={total} place={place} />
              <WaveHandle {...handle('end', c.loopLength ? 'Loop end' : 'End', to, 'end', c.loopLength ? 'Loop end' : 'End')} seconds={total} place={place} />
              {!c.loopLength && <><WaveHandle {...handle('fadeIn', 'Fade in', fadeIn, 'fade', c.fadeIn ? 'Fade in' : '')} seconds={total} place={place} /><WaveHandle {...handle('fadeOut', 'Fade out', fadeOut, 'fade', c.fadeOut ? 'Fade out' : '')} seconds={total} place={place} /></>}
              {c.warp.map((w, i) => (w.src > seconds - 0.001 ? null : (
                <WaveHandle key={w.src} at={at(`w${i}`, heardTime(seconds, c, w.src))} label={`Timing marker ${i + 1}`} seconds={total} place={place} selected={marker === i} onFocus={() => setMarker(i)} tab={marker === i || (marker === null && !i)}
                  onDraft={(v) => setDraft(v === null ? null : { id: `w${i}`, at: v })} onMove={(v) => edit((now) => moveMarker(now, c.id, i, v * total), 'marker')} onRemove={() => { edit((now) => removeMarker(now, c.id, i)); setMarker(null); }} />
              )))}
              {editing && lines.length <= MANY && lines.map((h, i) => (
                <WaveHandle key={i} at={at(`h${h.index}`, h.heard)} label={`Hit ${i + 1}`} kind="hit" seconds={total} place={place} selected={hit === i} onFocus={() => setHit(i)} tab={hit === i || (hit === null && !i)}
                  onDraft={(v) => setDraft(v === null ? null : { id: `h${h.index}`, at: v })} onMove={(v) => edit((now) => moveHit(now, c.id, seconds, h.index, v * total), `hit${i}`)} onRemove={() => edit((now) => removeHit(now, c.id, h.index))} />
              ))}
              <Playhead clip={c} long={long} total={total} left={place.left} />
            </>}
          </WaveView>
        ) : <div className="ae-loading" role="status">Loading the sound…</div>}
        {view === 'spectrum' && <p className="ae-under">Pitch goes upwards, in Hz. Darker is louder. It is a picture only: parts of it cannot be edited.</p>}
        <div className="sm-groups">
          <section className="sm-panel"><h3>Sound</h3><div className="sm-dials">
            <Dial def={LEVEL} value={Math.max(-36, db(c.gain))} onChange={(v, key) => patch({ gain: 10 ** (v / 20) }, key ?? 'gain')} />
            <Dial def={PITCH} value={semis} onChange={(v, key) => patch({ pitch: v + (c.pitch - semis) }, key ?? 'pitch')} />
            <Dial def={FINE} value={Math.round((c.pitch - semis) * 100)} onChange={(v, key) => patch({ pitch: semis + Math.max(-49, Math.min(49, v)) / 100 }, key ?? 'fine')} />
            <Dial def={SPEED} value={100 / c.stretch} onChange={(v, key) => edit((now) => stretchClips(now, [c.id], 100 / v), key ?? 'speed')} />
          </div></section>
          <section className="sm-panel ae-stretch"><h3>Stretch and pitch</h3>
            <div className="sm-row">
              <label className="sm-field"><span>Made for</span><select className="select" aria-label="What is stretched" value={c.character ?? 'mix'} disabled={busy} onChange={(e) => void choose(e.target.value as Character | 'mix')}>{CHARACTERS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
              <Toggle on={c.formants !== undefined} label="Keep formants" title="A voice stays the same person when its pitch is moved" onChange={(on) => keep(on ? 0 : undefined)} />
              {c.formants !== undefined && <Dial def={FORMANT} value={c.formants} onChange={(v, key) => keep(v, key ?? 'formants')} />}
            </div>
            <p className="ae-note">{c.character === 'drums' && !isSliced(c) ? 'There are no markers to cut at yet, so it is stretched in short pieces.' : CHARACTERS.find(([v]) => v === (c.character ?? 'mix'))![2]}{!isSliced(c) && (c.stretch > 1.5 || c.stretch < 0.75) ? ' Stretching this far can be heard.' : ''}</p>
            {c.formants !== undefined && <p className="ae-note">Keeping formants helps voices up to about A3. Compare higher ones with it off.</p>}
          </section>
          <section className="sm-panel"><h3>Tempo</h3>
            {bpm === null ? <div className="sm-row"><button type="button" className="btn" disabled={busy} onClick={() => void listen()}>Detect tempo and key</button><button type="button" className="btn ghost" onClick={() => setBpm(Math.round(songBpm))}>Type it</button></div> : <>
              <div className="sm-row">
                <label className="sm-field"><span>{known?.tempo?.estimated ? 'Estimate' : 'Tempo'}</span><NumberField label="Tempo of the recording" value={bpm} min={30} max={300} step={0.01} coarse={1} onChange={setBpm} format={(v) => `${+v.toFixed(2)} BPM`} /></label>
                {[bpm / 2, bpm * 2].filter((v) => v >= 40 && v <= 240).map((v) => <button type="button" key={v} className="btn ghost" onClick={() => setBpm(v)}>{+v.toFixed(1)}</button>)}
              </div>
              <button type="button" className="btn" onClick={() => edit((now) => stretchClips(now, [c.id], speedForTempo(now, c, bpm)))}>Match the song, {+songBpm.toFixed(1)} BPM</button>
            </>}
          </section>
          {studio && <><section className="sm-panel"><h3>Timing</h3>
            <div className="sm-row">
              <label className="sm-field"><span>Sensitivity</span><input type="range" min={0} max={1} step={0.05} value={sense} aria-label="Sensitivity of finding hits" onChange={(e) => { const s = Number(e.target.value); setSense(s); if (c.hits) again(s); }} /></label>
              <label className="sm-field"><span>Grid</span><select className="select" aria-label="Grid to fit to" value={grid} onChange={(e) => setGrid(Number(e.target.value))}>{GRIDS.map(([n, v]) => <option key={v} value={v}>{n}</option>)}</select></label>
              <label className="sm-field"><span>Strength</span><NumberField label="Strength" value={strength} min={5} max={100} coarse={5} onChange={setStrength} format={(v) => `${v}%`} /></label>
            </div>
            <div className="sm-row">
              <button type="button" className="btn" disabled={off} onClick={() => void quantise()}>Fit to the beat</button>
              <button type="button" className="btn ghost" disabled={off} onClick={() => void find()}>{lines.length ? `${lines.length} hits` : 'Find hits'}</button>
              <button type="button" className="btn ghost" disabled={off} onClick={() => void markHits()}>Mark hits</button>
              <button type="button" className="btn ghost" disabled={!c.warp.length} title={c.warp.length ? undefined : 'There are no timing markers'} onClick={() => { edit((now) => clearMarkers(now, c.id, seconds)); setMarker(null); }}>Clear markers</button>
            </div>
            <div className="sm-row">
              <Toggle on={editing} label="Edit hits" title="Drag a hit to move it, Delete to take it away, double-click the waveform to add one" onChange={setEditing} />
              {editing && <button type="button" className="btn ghost" disabled={off} onClick={hitAtPlayhead}>Add at playhead</button>}
              {editing && <button type="button" className="btn ghost" disabled={!c.hits} onClick={() => { edit((now) => clearHits(now, c.id)); setHit(null); }}>Clear hits</button>}
            </div>
            {editing && lines.length > MANY && <p className="ae-note">There are too many hits to move one. Lower the sensitivity.</p>}
          </section>
          <BreathPanel clip={c} off={off} />
          <section className="sm-panel"><h3>Silence</h3><div className="sm-row">
            <label className="sm-field"><span>Quieter than</span><NumberField label="Silence is quieter than" value={floor} min={-80} max={-12} onChange={setFloor} format={(v) => `${v} dB`} /></label>
            <button type="button" className="btn" disabled={off || !!c.loopLength} onClick={silence}>Cut out silence</button>
          </div></section></>}
        </div>
        </>}
      </div></div>
    </div>
  );
}

/** Where the song is in this clip. Moved outside React, once per frame while the song plays. */
function Playhead({ clip: c, long, total, left }: { clip: AudioClip; long: number; total: number; left: (share: number) => number }) {
  const ref = useRef<HTMLElement>(null), { project: p } = useStudio();
  useEffect(() => {
    const tempo = tempoOf(p);
    let frame = 0;
    const draw = () => {
      const s = tempo.between(c.start, engine.tick), inside = s >= 0 && s < c.length, x = left((c.offset + (c.loopLength ? s % long : s)) / total);
      if (ref.current) { ref.current.style.left = `${x}%`; ref.current.hidden = !inside || x < 0 || x > 100; }
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  });
  return <i ref={ref} className="ae-playhead" aria-hidden />;
}
