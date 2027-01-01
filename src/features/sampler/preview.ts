// Listening to a sound on its own, beside the song: as it is, or in the time of the song.
import { useSyncExternalStore } from 'react';
import { loadAsset } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import { drift, nextStart } from '../../audio/loops/fit';
import { cut } from '../../audio/loops/stretchWhole';
import type { Metres } from '../../music/metre';
import type { TempoMap } from '../../music/tempo';

export interface Preview { id: string | null; state: 'off' | 'loading' | 'waiting' | 'playing'; /** 0..1 */ level: number; /** Sounds follow the tempo and key of the song. */ inTime: boolean }
const KEY = 'sw3:sound-level', TIME_KEY = 'sw5:preview-in-time';
const kept = () => { try { const v = parseFloat(localStorage.getItem(KEY) ?? ''); return v >= 0 && v <= 1 ? v : 0.8; } catch { return 0.8; } };
const keptTime = () => { try { return localStorage.getItem(TIME_KEY) !== 'off'; } catch { return true; } };
let now: Preview = { id: null, state: 'off', level: kept(), inTime: keptTime() };
interface Sounding { source: AudioBufferSourceNode; gain: GainNode }
/** `before` is still heard until `playing` takes over. */
let playing: Sounding | null = null, before: Sounding | null = null, turn = 0;
const listeners = new Set<() => void>();
const set = (p: Partial<Preview>) => { now = { ...now, ...p }; listeners.forEach((l) => l()); };
export const getPreview = () => now;

function silence() {
  const both = [playing, before];
  playing = before = null;
  both.forEach(fade);
}
function fade(p: Sounding | null) {
  if (!p) return;
  const t = p.gain.context.currentTime;
  p.gain.gain.cancelScheduledValues(t);
  p.gain.gain.setTargetAtTime(0, t, 0.008);
  p.source.onended = () => p.gain.disconnect();
  p.source.stop(t + 0.06);
}
export function stopPreview() { turn++; leave(); silence(); if (now.state !== 'off') set({ id: null, state: 'off' }); }

function begin(buffer: AudioBuffer, from = 0, seconds?: number, at = 0, loop = false) {
  const ctx = engine.ensure(), source = ctx.createBufferSource(), gain = ctx.createGain();
  source.buffer = buffer; source.loop = loop;
  gain.gain.value = now.level;
  source.connect(gain).connect(engine.channelInput('preview'));
  source.onended = () => { gain.disconnect(); if (playing?.source === source) { playing = null; leave(); set({ id: null, state: 'off' }); } };
  source.start(at, from, seconds);
  playing = { source, gain };
  set({ state: at > ctx.currentTime + 0.05 ? 'waiting' : 'playing' });
}
/** Play part of a sound that is ready, under a name of its own. */
export function playBuffer(id: string, buffer: AudioBuffer, from: number, seconds: number) {
  turn++;
  leave(); silence();
  set({ id });
  begin(buffer, from, seconds);
}

/** Say that a sound is on its way, before anything slow happens. What it gives tells whether it is still wanted. */
export function claim(id: string): () => boolean {
  const mine = ++turn;
  leave(); silence();
  set({ id, state: 'loading' });
  return () => mine === turn;
}
/** False when the sound cannot be played. */
export async function playPreview(id: string): Promise<boolean> {
  const wanted = claim(id), ctx = engine.ensure();
  const buffer = await loadAsset(id, ctx.sampleRate).catch(() => null);
  if (!wanted()) return true;
  if (!buffer) { set({ id: null, state: 'off' }); return false; }
  begin(buffer);
  return true;
}

// ---------- in the time of the song ----------

/** Where the song is and how it runs, asked for again whenever it matters. */
export type SongTime = () => { metres: Metres; tempo: TempoMap };
export interface InTime {
  /** The sound at a tempo. Null when it cannot be played. */
  make: (bpm: number, rate: number) => Promise<AudioBuffer | null>;
  /** Beats of one round, or null when it is played once. */
  beats: number | null;
}
interface Going { id: string; sound: InTime; song: SongTime; bpm: number; buffer: AudioBuffer; /** Where it came in, or null while the song stands still. */ start: { time: number; tick: number } | null }
let going: Going | null = null, unwatch: (() => void) | null = null;
function leave() { going = null; unwatch?.(); unwatch = null; }

/** Exactly as long as its beats, so that it does not creep away from the song. */
const trimmed = (b: AudioBuffer, seconds: number) => cut(b, 0, Math.max(1, Math.round(seconds * b.sampleRate)));

/** Time to get a source going before it is due. */
const LEAD = 0.03;
/** How long before the song goes round the next round is made ready. News of the song comes once a sixteenth. */
const AHEAD = 0.6;
/** A round may be this many ticks beside the song before it is put right: about 40 ms at 120. */
const LOOSE = 40;

function enter(g: Going) {
  silence();
  const ctx = engine.ensure(), running = engine.playing && engine.journey.length > 0;
  g.start = running ? nextStart({ anchors: engine.journey, metres: g.song().metres, round: engine.round }, ctx.currentTime + LEAD) : null;
  begin(g.buffer, 0, undefined, g.start?.time ?? 0, g.sound.beats !== null);
}
/** The song may start, stop, jump, go round or change its tempo while the sound plays. */
function follow() {
  const g = going, ctx = engine.ctx;
  if (!g || !ctx || !playing) return;
  if (!engine.playing) { g.start = null; if (now.state === 'waiting') enter(g); return; }
  if (!engine.journey.length) return;
  if (!g.start) { if (g.sound.beats !== null) void again(g); return; }
  const time = ctx.currentTime;
  if (time < g.start.time) {
    // The bar it waits for is somewhere else now.
    const due = nextStart({ anchors: engine.journey, metres: g.song().metres, round: engine.round }, time + LEAD);
    if (Math.abs(due.time - g.start.time) > 0.02 && g.start.time - time > LEAD) enter(g);
    return;
  }
  if (now.state === 'waiting') set({ state: 'playing' });
  const { beats } = g.sound;
  if (beats === null) return;
  if (Math.abs(drift(g.start, beats, g.bpm, time, engine.tickHeardAt(time))) > LOOSE) { void again(g); return; }
  // Where the song goes round before the sound does, the sound begins again with it.
  const due = engine.round && nextStart({ anchors: engine.journey, metres: g.song().metres, round: engine.round }, time + LEAD);
  if (!due || due.tick !== engine.round!.start || due.time - time > AHEAD || Math.abs(drift(g.start, beats, g.bpm, due.time, due.tick)) <= LOOSE) return;
  const old = playing;
  old.source.onended = () => { old.gain.disconnect(); if (before === old) before = null; };
  old.source.stop(due.time);
  begin(g.buffer, 0, undefined, due.time, true);
  before = old; g.start = due;
  set({ state: 'playing' });
}
const tempoNow = (song: SongTime) => song().tempo.bpmAt(engine.tickHeardAt(engine.ctx?.currentTime ?? 0));
let renewing = false;
/** Come in once more, at the tempo that holds now. */
async function again(g: Going) {
  if (renewing) return;
  renewing = true;
  silence();
  try {
    const mine = turn, bpm = tempoNow(g.song);
    if (Math.abs(bpm - g.bpm) > 0.01) {
      const b = await g.sound.make(bpm, engine.ensure().sampleRate).catch(() => null);
      if (mine !== turn || going !== g) return;
      if (!b) { stopPreview(); return; }
      g.bpm = bpm; g.buffer = g.sound.beats === null ? b : trimmed(b, (g.sound.beats * 60) / bpm);
    }
    enter(g);
  } finally { renewing = false; }
}

/** Play a sound in the tempo of the song: from its next bar on when it plays, at once when it stands still. False when it cannot be played. */
export async function playInTime(id: string, sound: InTime, song: SongTime): Promise<boolean> {
  const wanted = claim(id), ctx = engine.ensure();
  const bpm = tempoNow(song), buffer = await sound.make(bpm, ctx.sampleRate).catch(() => null);
  if (!wanted()) return true;
  if (!buffer) { set({ id: null, state: 'off' }); return false; }
  going = { id, sound, song, bpm, buffer: sound.beats === null ? buffer : trimmed(buffer, (sound.beats * 60) / bpm), start: null };
  unwatch = engine.subscribe(follow);
  enter(going);
  return true;
}

export function setInTime(inTime: boolean) {
  try { localStorage.setItem(TIME_KEY, inTime ? 'on' : 'off'); } catch { /* not essential */ }
  stopPreview();
  set({ inTime });
}
export function setPreviewLevel(level: number) {
  playing?.gain.gain.setTargetAtTime(level, playing.gain.context.currentTime, 0.01);
  try { localStorage.setItem(KEY, String(level)); } catch { /* not essential */ }
  set({ level });
}
export const usePreview = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => now);
