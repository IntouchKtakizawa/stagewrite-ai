import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { setUi, useShows, useStudio, useUi } from '../../app/studio';
import { soundingRegions, toMono } from '../../audio/analysis';
import { analyse } from '../../audio/analysis/run';
import { shapedSeconds } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import type { ParamDef, Unit } from '../../audio/fx/types';
import { Seg } from '../../components/ui';
import { NumberField } from '../../components/NumberField';
import { tempoOf } from '../../music/tempo';
import { addMarker, clearMarkers, cutSilence, heardTime, moveMarker, quantiseClip, removeMarker, speedForTempo } from '../../state/clipTiming';
import { reverseClip, stretchClips, updateClips } from '../../state/clips';
import { dragEnd, dragStart, heardAt, isWaiting, lanesOf, swapTake, takeNumber } from '../../state/takes';
import { takeOf } from '../takes/useTakes';
import type { AudioClip } from '../../state/daw';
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
import { useShaped } from './useShaped';

const def = (id: string, name: string, min: number, max: number, usual: number, unit: Unit, step?: number, scale?: 'log'): ParamDef => ({ id, name, min, max, def: usual, unit, step, scale });
const LEVEL = def('level', 'Level', -36, 18, 0, 'dB', 0.1), PITCH = def('pitch', 'Pitch', -24, 24, 0, 'st', 1), FINE = def('fine', 'Fine', -50, 50, 0, 'ct', 1), SPEED = def('speed', 'Speed', 25, 400, 100, '%', 0.1, 'log');
const GRIDS = [['1/4', 480], ['1/8', 240], ['1/8 triplet', 160], ['1/16', 120], ['1/16 triplet', 80]] as const;
const db = (gain: number) => (gain > 0.001 ? 20 * Math.log10(gain) : -36);

/** What was looked at last. Another recording opens the same way. */
let lastView: 'sound' | 'notes' = 'sound';

/** Everything about the recording that is selected on the timeline. The file itself is never changed. */
export function AudioEditor() {
  const { project: p } = useStudio(), actions = useClipActions(), ids = useUi((s) => s.clipIds), trackId = useUi((s) => s.trackId);
  const mine = p.clips.filter((c) => ids.has(c.id)), clip = mine[0] ?? null;
  if (clip && mine.length === 1) return <ClipEditor key={clip.id} clip={clip} />;
  const near = p.clips.filter((c) => c.trackId === trackId && !isWaiting(c)).sort((a, b) => a.start - b.start)[0];
  return (
    <div className="sm-start">
      <h2>{mine.length ? `${mine.length} recordings are selected` : 'No recording is selected'}</h2>
      <p>{mine.length ? 'Choose one of them to edit it here. The Edit menu works on all of them.' : 'Choose a recording on the timeline to trim, stretch, tune and tidy it here.'}</p>
      <div className="sm-row">
        {near && !mine.length && <button type="button" className="btn primary" onClick={() => setUi({ clipIds: new Set([near.id]) })}>Edit {near.name}</button>}
        {!mine.length && <button type="button" className="btn" onClick={actions.pick}>Import audio…</button>}
      </div>
    </div>
  );
}

function ClipEditor({ clip: c }: { clip: AudioClip }) {
  const { api, project: p, toast, flats } = useStudio(), sound = useShaped(c);
  useAudioFiles([c.asset]);
  const file = audioFile(c.asset), seconds = file.info?.seconds ?? 0, total = seconds ? shapedSeconds(seconds, c) : 0;
  const [draft, setDraft] = useState<{ id: string; at: number } | null>(null), [marker, setMarker] = useState<number | null>(null);
  const [hits, setHits] = useState<{ of: AudioBuffer; at: number[] } | null>(null), [busy, setBusy] = useState(false);
  const [sense, setSense] = useState(0.5), [grid, setGrid] = useState(120), [strength, setStrength] = useState(100), [floor, setFloor] = useState(-48);
  const [facts, setFacts] = useState<{ asset: string; facts: SoundFacts } | null>(null);
  const [chosenView, setView] = useState(lastView), studio = useShows('studio'), advanced = useShows('advanced'), view = advanced ? chosenView : 'sound';
  const known = facts?.asset === c.asset ? facts.facts : null, bpm = known?.tempo?.bpm ?? null;
  const edit = (f: (now: Project) => Project, key?: string) => api.update(f, key ? { key: `${c.id}-${key}` } : undefined);
  const patch = (x: Partial<AudioClip>, key?: string) => edit((now) => updateClips(now, [c.id], x), key);

  // ---------- where things are ----------
  const long = c.loopLength || c.length, end = c.offset + long;
  const at = (id: string, heard: number) => (draft?.id === id ? draft.at : total ? Math.min(1, heard / total) : 0);
  const from = at('start', c.offset), to = at('end', end), fadeIn = at('fadeIn', c.offset + c.fadeIn), fadeOut = at('fadeOut', c.offset + c.length - c.fadeOut);
  const lines = useMemo(() => (hits && hits.of === sound.buffer ? hits.at : []), [hits, sound.buffer]);
  const paint = useCallback((view: View) => (ctx: CanvasRenderingContext2D, w: number, h: number, token: (n: string) => string) => {
    const x = (s: number) => ((s - view.from) / (view.to - view.from)) * w;
    ctx.globalAlpha = 0.72; ctx.fillStyle = token('--paper');
    ctx.fillRect(0, 0, Math.max(0, x(from)), h); ctx.fillRect(Math.min(w, x(to)), 0, w, h);
    ctx.globalAlpha = 1; ctx.strokeStyle = token('--accent'); ctx.lineWidth = 1.5; ctx.beginPath();
    if (fadeIn > from) { ctx.moveTo(x(from), h); ctx.lineTo(x(fadeIn), 0); }
    if (fadeOut < to && !c.loopLength) { ctx.moveTo(x(fadeOut), 0); ctx.lineTo(x(to), h); }
    ctx.stroke();
    ctx.globalAlpha = 0.6; ctx.lineWidth = 1; ctx.beginPath();
    for (const s of lines) if (s >= view.from && s <= view.to) { ctx.moveTo(x(s), 0); ctx.lineTo(x(s), 10); }
    ctx.stroke(); ctx.globalAlpha = 1;
  }, [from, to, fadeIn, fadeOut, lines, c.loopLength]);

  const move = (id: string, share: number) => {
    const heard = share * total;
    if (id === 'fadeIn') { patch({ fadeIn: Math.max(0, Math.min(c.length - c.fadeOut, heard - c.offset)) }, 'fade'); return; }
    if (id === 'fadeOut') { patch({ fadeOut: Math.max(0, Math.min(c.length - c.fadeIn, c.offset + c.length - heard)) }, 'fade'); return; }
    if (id === 'end' && c.loopLength) { patch({ loopLength: Math.max(0.02, heard - c.offset) }, 'trim'); return; }
    edit((now) => { const tick = tempoOf(now).after(c.start, heard - c.offset); return id === 'start' ? dragStart(now, c.id, tick) : dragEnd(now, c.id, tick, total); }, 'trim');
  };
  const handle = (id: string, label: string, share: number, kind: 'start' | 'end' | 'cut', text: string) => ({ at: share, label, kind, text, onDraft: (v: number | null) => setDraft(v === null ? null : { id, at: v }), onMove: (v: number) => move(id, v) });

  // ---------- things that listen to the sound ----------
  const find = async (): Promise<number[]> => {
    if (!sound.buffer) return [];
    setBusy(true);
    try {
      const found = (await analyse(sound.buffer, { kind: 'attacks', sensitivity: sense })).map((a) => a.at).filter((a) => a * total >= c.offset - 0.001 && a * total < end);
      setHits({ of: sound.buffer, at: found });
      if (!found.length) toast('No hits were found. Try a higher sensitivity.');
      return found;
    } catch { toast('The sound could not be analysed.', undefined, true); return []; } finally { setBusy(false); }
  };
  const quantise = async () => {
    const list = (lines.length ? lines : await find()).map((s) => s * total);
    if (!list.length) return;
    const before = api.current(), after = quantiseClip(before, c.id, seconds, list, grid, strength / 100);
    if (after === before) { toast('There is nothing to move in this recording.'); return; }
    edit((now) => (now === before ? after : quantiseClip(now, c.id, seconds, list, grid, strength / 100)));
  };
  const markHits = async () => {
    const list = lines.length ? lines : await find();
    if (list.length) edit((now) => list.reduce((x, s) => addMarker(x, c.id, seconds, s * total), now));
  };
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
    api.update(() => r.project);
    setUi({ clipIds: new Set(r.ids) });
    toast(`Kept ${r.ids.length} ${r.ids.length === 1 ? 'part' : 'parts'} with sound`, { label: 'Undo', run: () => { api.undoIfLatest(r.project); } });
  };

  const takes = lanesOf(p, c.takes);
  const songBpm = tempoOf(p).bpmAt(c.start), semis = Math.round(c.pitch), ready = sound.state === 'ready' && !!sound.buffer && !!total, off = !ready || busy || sound.working;
  if (sound.state === 'missing' || file.state === 'missing') return <div className="sm-start"><h2>{c.name}</h2><p>The file of this recording is not on this device. Import it again to edit and hear it.</p></div>;
  if (sound.state === 'broken') return <div className="sm-start"><h2>{c.name}</h2><p>This browser cannot read the file of this recording.</p></div>;
  return (
    <div className="sm" role="region" aria-label="Audio editor" tabIndex={-1}>
      <header className="sm-head">
        <h2 className="ae-name">{c.name}</h2>
        <span className="sm-facts"><span>{c.length.toFixed(2)} s</span>{file.info && <span>{file.info.channels === 1 ? 'Mono' : 'Stereo'}, {(file.info.sampleRate / 1000).toFixed(1)} kHz</span>}{known?.key && <span>{keyName(known.key, flats)}{known.key.estimated ? ' (estimate)' : ''}</span>}</span>
        {advanced && <Seg label="View" value={view} options={[{ value: 'sound', label: 'Sound' }, { value: 'notes', label: 'Notes' }]} onChange={(v) => { lastView = v; setView(v); }} />}
        <span role="status" className="ae-status">{sound.working || busy ? 'Working…' : ''}</span>
        <span className="sm-gap" />
        {takes.length > 1 && <label className="ae-takes">Take <select className="select" value={takeOf(p, c)?.id} onChange={(e) => { const id = e.target.value; const next = swapTake(api.current(), c.id, id), now = heardAt(next, c.takes, c.start + 1); edit(() => next); if (now) setUi({ clipIds: new Set([now.id]) }); }}>{takes.map((x) => <option key={x.id} value={x.id}>Take {takeNumber(takes, x)}, {x.length.toFixed(1)} s</option>)}</select></label>}
        {studio && <><button type="button" className="btn" onClick={() => openInSampler(c.asset)}>Open in sampler</button>
        <button type="button" className="btn" onClick={() => chopSample(c.asset)}>Chop</button></>}
      </header>
      <div className="sm-body"><div className="sm-main">
        {view === 'notes' && seconds ? <NotesView clip={c} seconds={seconds} sound={sound.state === 'ready' && !sound.working ? sound.buffer : null} /> : <>
        {sound.wave && total ? (
          <WaveView wave={sound.wave} label={`Waveform of ${c.name}. Double-click to add a timing marker`} over={paint} onDouble={(s) => { if (!off) edit((now) => addMarker(now, c.id, seconds, s * total)); }}
            tools={<>
              <Toggle on={c.reverse} label="Reverse" onChange={() => edit((now) => reverseClip(now, c.id, total))} />
              <Toggle on={!!c.loopLength} label="Loop" title="Repeat the part between the two edges for as long as the clip lasts" onChange={() => patch({ loopLength: c.loopLength ? 0 : c.length })} />
              <Toggle on={c.mono} label="Mono" onChange={(mono) => patch({ mono })} />
              <Toggle on={c.mute} label="Mute" onChange={(mute) => patch({ mute })} />
            </>}>
            {(place) => <>
              <WaveHandle {...handle('start', 'Start', from, 'start', 'Start')} seconds={total} place={place} />
              <WaveHandle {...handle('end', c.loopLength ? 'Loop end' : 'End', to, 'end', c.loopLength ? 'Loop end' : 'End')} seconds={total} place={place} />
              {!c.loopLength && <><WaveHandle {...handle('fadeIn', 'Fade in', fadeIn, 'cut', c.fadeIn ? 'Fade in' : '')} seconds={total} place={place} /><WaveHandle {...handle('fadeOut', 'Fade out', fadeOut, 'cut', c.fadeOut ? 'Fade out' : '')} seconds={total} place={place} /></>}
              {c.warp.map((w, i) => (w.src > seconds - 0.001 ? null : (
                <WaveHandle key={w.src} at={at(`w${i}`, heardTime(seconds, c, w.src))} label={`Timing marker ${i + 1}`} seconds={total} place={place} selected={marker === i} onFocus={() => setMarker(i)} tab={marker === i || (marker === null && !i)}
                  onDraft={(v) => setDraft(v === null ? null : { id: `w${i}`, at: v })} onMove={(v) => edit((now) => moveMarker(now, c.id, i, v * total), 'marker')} onRemove={() => { edit((now) => removeMarker(now, c.id, i)); setMarker(null); }} />
              )))}
              <Playhead clip={c} long={long} total={total} left={place.left} />
            </>}
          </WaveView>
        ) : <div className="ae-loading" role="status">Loading the sound…</div>}
        <div className="sm-groups">
          <section className="sm-panel"><h3>Sound</h3><div className="sm-dials">
            <Dial def={LEVEL} value={Math.max(-36, db(c.gain))} onChange={(v, key) => patch({ gain: 10 ** (v / 20) }, key ?? 'gain')} />
            <Dial def={PITCH} value={semis} onChange={(v, key) => patch({ pitch: v + (c.pitch - semis) }, key ?? 'pitch')} />
            <Dial def={FINE} value={Math.round((c.pitch - semis) * 100)} onChange={(v, key) => patch({ pitch: semis + Math.max(-49, Math.min(49, v)) / 100 }, key ?? 'fine')} />
            <Dial def={SPEED} value={100 / c.stretch} onChange={(v, key) => edit((now) => stretchClips(now, [c.id], 100 / v), key ?? 'speed')} />
          </div></section>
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
              <label className="sm-field"><span>Sensitivity</span><input type="range" min={0} max={1} step={0.05} value={sense} aria-label="Sensitivity of finding hits" onChange={(e) => { setSense(Number(e.target.value)); setHits(null); }} /></label>
              <label className="sm-field"><span>Grid</span><select className="select" aria-label="Grid to fit to" value={grid} onChange={(e) => setGrid(Number(e.target.value))}>{GRIDS.map(([n, v]) => <option key={v} value={v}>{n}</option>)}</select></label>
              <label className="sm-field"><span>Strength</span><NumberField label="Strength" value={strength} min={5} max={100} coarse={5} onChange={setStrength} format={(v) => `${v}%`} /></label>
            </div>
            <div className="sm-row">
              <button type="button" className="btn" disabled={off} onClick={() => void quantise()}>Fit to the beat</button>
              <button type="button" className="btn ghost" disabled={off} onClick={() => void find()}>{lines.length ? `${lines.length} hits` : 'Find hits'}</button>
              <button type="button" className="btn ghost" disabled={off} onClick={() => void markHits()}>Mark hits</button>
              <button type="button" className="btn ghost" disabled={!c.warp.length} title={c.warp.length ? undefined : 'There are no timing markers'} onClick={() => { edit((now) => clearMarkers(now, c.id, seconds)); setMarker(null); }}>Clear markers</button>
            </div>
          </section>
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
