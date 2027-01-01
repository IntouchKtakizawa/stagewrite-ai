import { useCallback, useMemo, useState } from 'react';
import { useStudio } from '../../app/studio';
import { fillParams, formatParam } from '../../audio/fx/types';
import { NumberField } from '../../components/NumberField';
import type { SamplerPatch } from '../../state/daw';
import type { Track } from '../../state/project';
import { parsePitch } from '../inspector/song';
import { pitchName } from '../pianoroll/names';
import { chopSample } from './actions';
import { Dial, Toggle } from './Dial';
import { Keyboard } from './Keyboard';
import { fileSays, importSounds, touchSound } from './library';
import { LEAST } from './make';
import { MicButton } from './MicButton';
import { panName, paramDef, paramsFrom, SAMPLER_PARAMS, saysParams, withParams } from './params';
import { hasTrack, sayImport, setPatch } from './patch';
import { Head, MissingSound } from './shared';
import { useNotes } from './useNotes';
import { useSoundDrop } from './useSoundDrop';
import { assetIn, useSnap, useWave } from './useWave';
import { WaveHandle, WaveView, type View } from './WaveView';

const GROUPS = ['Pitch', 'Envelope', 'Filter', 'Output'];
const HANDLES = [['start', 'Start', 'start'], ['end', 'End', 'end'], ['loopStart', 'Loop start', 'loop'], ['loopEnd', 'Loop end', 'loop']] as const;

/** One sound played over the keyboard. */
export function KeysEditor({ track, patch }: { track: Track; patch: SamplerPatch }) {
  const studio = useStudio(), { toast, api, flats } = studio, assetId = assetIn(patch.sound), sound = useWave(assetId);
  const [snap, setSnap] = useState(true), [draft, setDraft] = useState<Record<string, number> | null>(null);
  const snapTo = useSnap(sound.buffer, snap), notes = useNotes(patch), seconds = sound.info?.seconds ?? 0, least = seconds ? Math.min(0.5, LEAST / seconds) : 0.0005;
  const p = useMemo(() => fillParams(SAMPLER_PARAMS, (draft ? withParams(patch, draft, least) : patch).params), [patch, draft, least]);
  const set = (change: Record<string, number>, key?: string) => setPatch(studio, track.id, (x) => (x.type === 'sampler' ? withParams(x, change, least) : x), key);

  const change = async (id: string) => {
    const said = await fileSays(id).catch(() => ({}));
    if (!hasTrack(studio, track.id)) return;
    const after = setPatch(studio, track.id, (x) => (x.type === 'sampler' ? withParams({ ...x, sound: `asset:${id}` }, { start: 0, end: 1, loopStart: 0, loopEnd: 1, ...paramsFrom(said) }) : x));
    void touchSound(id);
    toast(`Changed the sound of this instrument${saysParams(said)}`, { label: 'Undo', run: () => { api.undoIfLatest(after); } });
  };
  const files = async (list: File[]) => { const r = await importSounds(list.slice(0, 1)); sayImport(toast, r); const got = r.added[0] ?? r.known[0]; if (got) await change(got.id); };
  const { on: over, drop } = useSoundDrop((d) => { if (d.assetId) void change(d.assetId); else if (d.files) void files(d.files); });
  const { start, end, loop, loopStart, loopEnd } = p;
  // What does not play is covered, and the part that repeats is marked.
  const paint = useCallback((view: View) => (ctx: CanvasRenderingContext2D, w: number, h: number, token: (n: string) => string) => {
    const x = (s: number) => ((s - view.from) / (view.to - view.from)) * w;
    ctx.globalAlpha = 0.72; ctx.fillStyle = token('--paper');
    ctx.fillRect(0, 0, Math.max(0, x(start)), h); ctx.fillRect(Math.min(w, x(end)), 0, w, h);
    ctx.globalAlpha = 1;
    if (loop >= 0.5) { ctx.fillStyle = token('--accent-soft'); ctx.fillRect(x(loopStart), 0, x(loopEnd) - x(loopStart), h); }
  }, [start, end, loop, loopStart, loopEnd]);

  const dial = (id: string) => {
    const def = paramDef(id);
    return <Dial key={id} def={def} value={p[id]} onChange={(v, key) => set({ [id]: v }, key)} format={id === 'pan' ? panName : id === 'voices' ? (v) => String(Math.round(v)) : id === 'sustain' || id === 'velocity' ? (v) => `${Math.round(v * 100)}%` : id === 'lowpass' ? (v) => (v >= 19999 ? 'Open' : formatParam(def, v)) : id === 'highpass' ? (v) => (v <= 20.5 ? 'Off' : formatParam(def, v)) : undefined} />;
  };
  return (
    <div className="sm" tabIndex={-1} aria-label="Sampler editor" role="region">
      <Head track={track} patch={patch} assetId={assetId} items={[{ id: 'chop', label: 'Cut this sound into pads', hint: 'New track', rule: true, disabled: sound.state !== 'ready', run: () => { if (assetId) chopSample(assetId); } }]} />
      <div className={`sm-body keys ${over ? 'over' : ''}`} {...drop}>
        <div className="sm-main">
          {!assetId || sound.state === 'missing' ? <MissingSound name={sound.info?.name ?? null} onPick={(id) => void change(id)} onFiles={(f) => void files(f)} /> : !sound.wave ? <div className="pane-loading" role="status">Loading the sound…</div> : (
            <WaveView key={assetId} wave={sound.wave} label="Sound" over={paint}
              tools={<>
                <Toggle on={p.loop >= 0.5} label="Loop" title="Repeat the marked part for as long as the key is down" onChange={(on) => set({ loop: on ? 1 : 0 })} />
                <Toggle on={p.oneShot >= 0.5} label="One shot" title="Play to the end, however short the key is pressed" onChange={(on) => set({ oneShot: on ? 1 : 0 })} />
                <Toggle on={p.reverse >= 0.5} label="Reverse" onChange={(on) => set({ reverse: on ? 1 : 0 })} />
                <Toggle on={snap} label="Snap to zero" title="Put handles where the wave crosses zero, so they do not click" onChange={setSnap} />
              </>}>
              {(place) => HANDLES.filter(([id]) => !id.startsWith('loop') || p.loop >= 0.5).map(([id, label, kind]) => (
                <WaveHandle key={id} at={p[id]} label={label} kind={kind} text={label} seconds={seconds} place={place} onDraft={(to) => setDraft(to === null ? null : { [id]: to })} onMove={(to, fine) => set({ [id]: fine ? to : snapTo(to) }, fine ? `handle-${id}` : undefined)} />
              ))}
            </WaveView>
          )}
          <MicButton owner={`keys ${track.id}`} label="Record a new sound" title="Record the microphone and play it over the keyboard" onTake={({ sound: s }) => { if (hasTrack(studio, track.id)) void change(s.id); else toast(`“${s.name}” is stored in My Sounds. Its track is not in the open song.`, undefined, true); }}
            replaces={assetId ? { title: 'Record a new sound', text: 'The recording takes the place of the sound of this instrument. The old sound is not deleted.' } : null} />
          <Keyboard key={track.id} notes={notes} root={Math.round(p.root)} flats={flats} />
          <div className="sm-groups">
            {GROUPS.map((g) => (
              <section key={g} className="sm-panel" aria-label={g}>
                <h3>{g}</h3>
                <div className="sm-dials">
                  {g === 'Pitch' && <span className="sm-field root"><span>Root note</span><NumberField value={Math.round(p.root)} min={0} max={127} label="Root note: the key that plays the sound as it is" format={(v) => pitchName(v, flats)} parse={parsePitch} onChange={(root, key) => set({ root }, key)} /></span>}
                  {SAMPLER_PARAMS.filter((d) => d.group === g && d.id !== 'root').map((d) => dial(d.id))}
                  {g === 'Pitch' && p.loop >= 0.5 && dial('xfade')}
                </div>
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
