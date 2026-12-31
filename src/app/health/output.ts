// Which loudspeakers or headphones play the song. Kept on this device. Only some browsers let a page
// choose; in the others the system decides, and the interface says so.
import { useSyncExternalStore } from 'react';
import { engine } from '../../audio/engine';
import { getRecording, playThrough } from '../recording';

type Sinking = AudioContext & { sinkId?: string | { type: string }; setSinkId?: (id: string) => Promise<void> };
export const canChooseOutput = typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;

export interface Device { id: string; name: string }
interface State {
  /** The chosen device, or null for the one of the system. */
  chosen: Device | null;
  devices: Device[];
  /** The browser gives names only after the microphone was allowed once. */
  named: boolean;
  /** The chosen device is not there, so the one of the system plays. */
  away: boolean;
}
const KEY = 'sw5:output';
function saved(): Device | null {
  try { const x = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Device> | null; return typeof x?.id === 'string' && x.id && typeof x.name === 'string' ? { id: x.id, name: x.name } : null; } catch { return null; }
}
let state: State = { chosen: saved(), devices: [], named: false, away: false };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const useOutput = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state);
export const getOutput = () => state;

let turn = 0;
/** Send the sound where it was asked to go. When that is not possible, it goes where the system says. */
async function route(ctx: Sinking | null = engine.ctx): Promise<void> {
  await lead(ctx);
  playThrough(state.away ? null : state.chosen?.name ?? null);
}
async function lead(ctx: Sinking | null): Promise<void> {
  if (!ctx?.setSinkId || ctx.state === 'closed') return;
  const mine = ++turn, want = state.chosen?.id ?? '';
  try {
    if ((ctx.sinkId ?? '') !== want) await ctx.setSinkId(want);
    if (mine === turn && state.away) set({ away: false });
  } catch {
    if (mine !== turn || !want) return;
    set({ away: true });
    if (ctx.sinkId) await ctx.setSinkId('').catch(() => { /* it stays silent only if the system has no output at all */ });
  }
}

export async function listOutputs(): Promise<void> {
  try {
    const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
    // The entry called "default" is the system's own choice, which is offered anyway.
    const devices = all.filter((d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications' && d.label).map((d) => ({ id: d.deviceId, name: d.label }));
    set({ devices, named: all.some((d) => d.label) });
  } catch { /* the list stays as it was */ }
}
/** Ask for the microphone, which is what makes the browser name the outputs. Nothing is recorded. */
export async function nameOutputs(): Promise<boolean> {
  try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop()); } catch { return false; }
  await listOutputs();
  return true;
}
export async function chooseOutput(id: string | null): Promise<void> {
  const { status } = getRecording();
  if (status === 'recording' || status === 'saving' || (state.chosen?.id ?? null) === id) return;
  const chosen = id === null ? null : state.devices.find((d) => d.id === id) ?? null;
  set({ chosen, away: false });
  try { if (chosen) localStorage.setItem(KEY, JSON.stringify(chosen)); else localStorage.removeItem(KEY); } catch { /* kept until the page closes */ }
  await route();
}

if (canChooseOutput) {
  engine.onOpen((ctx) => void route(ctx));
  // Unplugged, or plugged in again.
  navigator.mediaDevices?.addEventListener?.('devicechange', () => { void listOutputs(); if (state.chosen && engine.ctx) { turn++; void replug(); } });
}
async function replug() {
  const ctx = engine.ctx as Sinking | null, { chosen } = state;
  if (!ctx || !chosen) return;
  const there = await navigator.mediaDevices.enumerateDevices().then((l) => l.some((d) => d.kind === 'audiooutput' && d.deviceId === chosen.id), () => true);
  if (there) { await route(ctx); return; }
  set({ away: true });
  if (ctx.sinkId) await ctx.setSinkId?.('').catch(() => { /* as above */ });
}
