// What every patch voice shares: its envelope, its ending, and the memory of a channel that lets notes
// cut each other off. All of it is worked out from note times, never from the order of the calls, so
// live playback and export agree.
import type { Bendable } from '../perform';
import type { Voice } from '../voices';
import type { Led } from './types';

/** Filters that a line moves stand here, and everything that moves them is added up in cents. */
export const CENTRE_HZ = 1000;

export interface Shape { attack: number; decay: number; /** 0..1 */ sustain: number; release: number }

/** Shortest attack and release. Anything faster is heard as a click. */
export const EDGE = 0.0015;
/** Time constants in a release: it ends 69 dB down. */
const FALL = 8;

/** Level of attack, decay and sustain `t` seconds after the start of a note. */
export const levelAt = (e: Shape, t: number): number => {
  const a = Math.max(EDGE, e.attack);
  return t < a ? t / a : e.sustain + (1 - e.sustain) * Math.exp(-(t - a) / Math.max(0.001, e.decay / 3));
};

/** Attack, decay and sustain, written on a parameter that stands at 0. A note that is joined half way starts at the level it has by then. */
export function rise(p: AudioParam, t: number, e: Shape, offset: number, depth = 1) {
  const a = Math.max(EDGE, e.attack);
  p.setValueAtTime(0, t);
  // Joining in the middle still takes a moment, or it would click.
  const soon = offset > 0 ? 0.008 : 0, left = Math.max(a - offset, soon);
  if (soon >= a - offset) p.linearRampToValueAtTime(levelAt(e, offset) * depth, t + soon);
  else { if (soon) p.linearRampToValueAtTime(levelAt(e, offset + soon) * depth, t + soon); p.linearRampToValueAtTime(depth, t + left); }
  if (e.sustain < 1) p.setTargetAtTime(e.sustain * depth, t + left, Math.max(0.001, e.decay / 3));
}

/** What the voice of one note hangs on. Let go of when it is over, or it would be kept for as long as the song is open. */
export class Ties {
  private led: Led | undefined;
  private ends: (() => void)[] = [];
  constructor(led?: Led) { this.led = led; }
  has(id: string): boolean { return !!this.led?.ids.has(id); }
  /** Lean parameters on a knob, each on `by` times its signal. Nothing happens, and it says so, when no line moves the knob. */
  tie(id: string, by: number, ...to: AudioParam[]): boolean {
    if (!this.led?.ids.has(id)) return false;
    const from = this.led.signal(id), g = from.context.createGain();
    g.gain.value = by;
    from.connect(g);
    to.forEach((p) => g.connect(p));
    this.ends.push(() => { try { from.disconnect(g); } catch { /* the channel is gone already */ } });
    return true;
  }
  /** Put a level that a line moves behind `from`. */
  level(from: AudioNode): AudioNode {
    if (!this.has('gain')) return from;
    const g = from.context.createGain();
    g.gain.value = 0;
    this.tie('gain', 1, g.gain);
    from.connect(g);
    return g;
  }
  readonly untie = () => { this.ends.forEach((end) => end()); this.ends = []; };
}

/** A voice that knows when its key goes up. */
export interface Built {
  /** Last node before the level of the voice. */
  tail: AudioNode;
  sources: AudioScheduledSourceNode[];
  /** Gains that stand at 1 until the key goes up, with the seconds they take to close. The first is the loudness, and says when the voice is over. */
  gates: { gain: AudioParam; release: number }[];
  /** When it is over by itself, however long the key is held. */
  end: number;
  /** A one-shot does not hear the key go up. */
  oneShot?: boolean;
  /** What to start, where a plain start(time) is not right. */
  begin?: (s: AudioScheduledSourceNode, time: number) => void;
  bends?: Bendable;
  /** What it hangs on, to be let go of at the end. */
  ties?: Ties;
}

/** Close a gain from 1, whatever was planned for it before. */
function close(p: AudioParam, at: number, release: number) {
  p.cancelScheduledValues(0);
  p.setValueAtTime(1, at);
  p.setTargetAtTime(0, at, Math.max(EDGE, release) / FALL);
}

export function makePatchVoice(ctx: BaseAudioContext, dest: AudioNode, b: Built, time: number, off: number, level: number, pan = 0): Voice {
  const out = ctx.createGain();
  out.gain.value = level;
  b.tail.connect(out);
  let last: AudioNode = out;
  if (pan) { const p = ctx.createStereoPanner(); p.pan.value = pan; out.connect(p); last = p; }
  last.connect(dest);
  const length = Math.max(EDGE, b.gates[0]?.release ?? 0);
  const voice: Voice = {
    start: time, end: b.end, onended: null, bends: b.bends,
    stop(at, fade = 0.03) {
      const t = Math.max(at, 0);
      if (t + fade >= voice.end) return;
      voice.end = t + fade;
      out.gain.cancelScheduledValues(0);
      out.gain.setValueAtTime(level, t);
      out.gain.linearRampToValueAtTime(0, t + fade);
      for (const s of b.sources) try { s.stop(t + fade + 0.005); } catch { /* already finished */ }
    },
    release(at) {
      if (b.oneShot) return;
      const t = Math.max(at, time);
      if (t >= voice.end) return;
      voice.end = Math.min(voice.end, t + length);
      for (const g of b.gates) close(g.gain, t, g.release);
      for (const s of b.sources) try { s.stop(voice.end); } catch { /* already finished */ }
    },
  };
  for (const s of b.sources) { if (b.begin) b.begin(s, time); else s.start(time); s.stop(b.end); }
  voice.release!(off);
  // The voice is over when the last of its sources is: some, such as the strike of a bell, end early.
  let going = b.sources.length;
  for (const s of b.sources) s.onended = () => { if (--going) return; last.disconnect(); b.ties?.untie(); voice.onended?.(); };
  return voice;
}

// ---------- notes of one channel that affect each other ----------

interface Entry { voice: Voice; pitch: number; group: number }
/** By the node a channel plays into. Desks keep one per channel, so this is one memory for each channel of each desk. */
const channels = new WeakMap<AudioNode, Entry[]>();

const at = (dest: AudioNode, time: number): Entry[] => {
  const all = channels.get(dest) ?? [], alive = all.filter((e) => e.voice.end > time - 0.5);
  channels.set(dest, alive);
  return alive;
};
const sounding = (e: Entry, time: number) => e.voice.start <= time && e.voice.end > time;

/** Pitch to glide from: that of the latest note that still sounds at `time`. */
export function glideFrom(dest: AudioNode, time: number): number | null {
  let best: Entry | null = null;
  for (const e of at(dest, time)) if (e.voice.start < time && e.voice.end > time && (!best || e.voice.start >= best.voice.start)) best = e;
  return best?.pitch ?? null;
}

/**
 * Take a new voice in: notes over the limit end, the longest-sounding first, and voices of the same
 * choke group silence each other.
 */
export function admit(dest: AudioNode, voice: Voice, pitch: number, limit: number, group = 0) {
  const all = at(dest, voice.start), t = voice.start;
  if (group) for (const e of all) {
    if (e.group !== group || e.voice === voice) continue;
    if (e.voice.start <= t) e.voice.stop(t, 0.006);
    // Planned already, but heard later: it is this one that gives way.
    else voice.stop(e.voice.start, 0.006);
  }
  if (Number.isFinite(limit)) {
    const now = all.filter((e) => sounding(e, t)).sort((a, b) => a.voice.start - b.voice.start);
    for (let i = 0; i <= now.length - limit; i++) now[i].voice.stop(t, 0.008);
  }
  all.push({ voice, pitch, group });
}
