// Listening to a sound on its own, beside the song.
import { useSyncExternalStore } from 'react';
import { loadAsset } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';

export interface Preview { id: string | null; state: 'off' | 'loading' | 'playing'; /** 0..1 */ level: number }
const KEY = 'sw3:sound-level';
const kept = () => { try { const v = parseFloat(localStorage.getItem(KEY) ?? ''); return v >= 0 && v <= 1 ? v : 0.8; } catch { return 0.8; } };
let now: Preview = { id: null, state: 'off', level: kept() };
let playing: { source: AudioBufferSourceNode; gain: GainNode } | null = null, turn = 0;
const listeners = new Set<() => void>();
const set = (p: Partial<Preview>) => { now = { ...now, ...p }; listeners.forEach((l) => l()); };

function silence() {
  const p = playing;
  playing = null;
  if (!p) return;
  const t = p.gain.context.currentTime;
  p.gain.gain.cancelScheduledValues(t);
  p.gain.gain.setTargetAtTime(0, t, 0.008);
  p.source.onended = () => p.gain.disconnect();
  p.source.stop(t + 0.06);
}
export function stopPreview() { turn++; silence(); if (now.state !== 'off') set({ id: null, state: 'off' }); }

function begin(buffer: AudioBuffer, from = 0, seconds?: number) {
  const ctx = engine.ensure(), source = ctx.createBufferSource(), gain = ctx.createGain();
  source.buffer = buffer;
  gain.gain.value = now.level;
  source.connect(gain).connect(engine.channelInput('preview'));
  source.onended = () => { gain.disconnect(); if (playing?.source === source) { playing = null; set({ id: null, state: 'off' }); } };
  source.start(0, from, seconds);
  playing = { source, gain };
  set({ state: 'playing' });
}
/** Play part of a sound that is ready, under a name of its own. */
export function playBuffer(id: string, buffer: AudioBuffer, from: number, seconds: number) {
  turn++;
  silence();
  set({ id });
  begin(buffer, from, seconds);
}

/** False when the sound cannot be played. */
export async function playPreview(id: string): Promise<boolean> {
  const mine = ++turn, ctx = engine.ensure();
  silence();
  set({ id, state: 'loading' });
  const buffer = await loadAsset(id, ctx.sampleRate).catch(() => null);
  if (mine !== turn) return true;
  if (!buffer) { set({ id: null, state: 'off' }); return false; }
  begin(buffer);
  return true;
}
export function setPreviewLevel(level: number) {
  playing?.gain.gain.setTargetAtTime(level, playing.gain.context.currentTime, 0.01);
  try { localStorage.setItem(KEY, String(level)); } catch { /* not essential */ }
  set({ level });
}
export const usePreview = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => now);
