// A finished recording to compare the song with. It is held in memory only, plays past the whole mixer
// straight to this device, and is no part of the song, of what is saved or of an export.
import { useSyncExternalStore } from 'react';
import { decode } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import { matchTrim } from '../mixer/loudness';

interface Measured { integrated: number; truePeak: number; range: number }
export interface Reference extends Measured { name: string; buffer: AudioBuffer }
interface State { phase: 'none' | 'loading' | 'ready'; message: string; file: Reference | null; /** Heard in place of the song. */ on: boolean; match: boolean; /** What the song measures, for the match. Null while nobody knows. */ song: number | null }
/** Longer files would fill the memory of a small computer. */
const LONGEST = 15 * 60;

let state: State = { phase: 'none', message: '', file: null, on: false, match: true, song: null };
const listeners = new Set<() => void>();
export const getReference = () => state;
export const useReference = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, getReference);
function set(patch: Partial<State>) { state = { ...state, ...patch }; listeners.forEach((l) => l()); }

/** What each is turned down by, so that both are equally loud. Neither is ever turned up. */
export function trims(s: Pick<State, 'file' | 'match' | 'song'>): { reference: number; song: number } {
  if (!s.match || !s.file || s.song === null) return { reference: 1, song: 1 };
  return { reference: matchTrim(s.file.integrated, s.song), song: matchTrim(s.song, s.file.integrated) };
}

let source: AudioBufferSourceNode | null = null, gain: GainNode | null = null;
let began = 0, from = 0, token = 0;
export function referencePlace(): number { const { file, on } = state; return !file ? 0 : on && source ? (from + source.context.currentTime - began) % file.buffer.duration : from; }

function silence(fade = true) {
  if (!source || !gain) return;
  const s = source, g = gain, ctx = g.context;
  source = null; gain = null;
  if (fade && ctx.state === 'running') { g.gain.setTargetAtTime(0, ctx.currentTime, 0.01); s.stop(ctx.currentTime + 0.06); s.onended = () => g.disconnect(); } else { try { s.stop(); } catch { /* it had ended */ } g.disconnect(); }
}
function sound() {
  const { file } = state;
  if (!file) return;
  const out = engine.aside, ctx = out.context;
  silence();
  source = ctx.createBufferSource(); gain = ctx.createGain();
  source.buffer = file.buffer; source.loop = true;
  gain.gain.value = 0; gain.gain.setTargetAtTime(trims(state).reference, ctx.currentTime, 0.01);
  source.connect(gain).connect(out);
  began = ctx.currentTime;
  source.start(0, from);
}
/** Bring what this device plays in line with the state. */
function level() {
  const t = trims(state);
  engine.setSongLevel(state.on ? 0 : t.song);
  if (gain && state.on) gain.gain.setTargetAtTime(t.reference, gain.context.currentTime, 0.02);
}

export function hearReference(on: boolean) {
  if (on === state.on || (on && !state.file)) return;
  if (!on) { from = referencePlace(); silence(); set({ on }); } else { set({ on }); sound(); }
  level();
}
export function moveReference(seconds: number) { if (!state.file) return; from = Math.min(Math.max(0, seconds), Math.max(0, state.file.buffer.duration - 0.05)); if (state.on) sound(); set({}); }
export function setMatch(match: boolean) { set({ match }); level(); }
/** Tell how loud the song is, once that is known. */
export function songMeasures(song: number | null) { if (song === state.song) return; set({ song }); if (state.file) level(); }
export function dropReference() { token++; hearReference(false); from = 0; set({ phase: 'none', file: null, message: '' }); level(); }
/** Places that show it. The mixer and the Mastering page can be open side by side. */
let shown = 0;
/** When nobody can see it any more, it must not go on sounding, nor keep the song turned down. */
export function leaveReference() { if (--shown > 0) return; hearReference(false); set({ song: null }); engine.setSongLevel(1); }
export const enterReference = () => { shown++; level(); };

const measure = (b: AudioBuffer) => new Promise<Measured>((ok, no) => {
  const w = new Worker(new URL('./measureWorker.ts', import.meta.url), { type: 'module' }), channels = Array.from({ length: Math.min(2, b.numberOfChannels) }, (_, i) => b.getChannelData(i).slice());
  // A mono file comes out of both sides, so it is measured that way.
  if (channels.length === 1) channels.push(channels[0].slice());
  w.onmessage = (e: MessageEvent<Measured>) => { ok(e.data); w.terminate(); };
  w.onerror = () => { no(new Error('It could not be measured.')); w.terminate(); };
  w.postMessage({ channels, rate: b.sampleRate }, channels.map((c) => c.buffer));
});

export async function loadReference(f: File) {
  const mine = ++token;
  hearReference(false);
  set({ phase: 'loading', message: '' });
  const refuse = (message: string) => { if (mine === token) set({ phase: state.file ? 'ready' : 'none', message }); };
  try {
    const buffer = await decode(await f.arrayBuffer(), engine.ensure().sampleRate);
    if (buffer.duration > LONGEST) { refuse('This file is longer than 15 minutes. Choose a shorter one.'); return; }
    const m = await measure(buffer);
    if (mine !== token) return;
    from = 0;
    set({ phase: 'ready', file: { name: f.name.replace(/\.[^.]+$/, ''), buffer, ...m } });
    level();
  } catch { refuse('This file could not be read as sound.'); }
}

// Stop is for everything that sounds.
let playing = false;
engine.subscribe(() => { if (playing && !engine.playing) hearReference(false); playing = engine.playing; });
// The output was closed under it.
engine.onReopen(() => { if (!state.on) return; source = null; gain = null; set({ on: false }); });
