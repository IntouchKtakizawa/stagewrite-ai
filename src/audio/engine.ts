// Web Audio engine: lazy-loaded multisamples, per-channel mixing and a lookahead scheduler that
// plays a rendered Arrangement. The audio clock is the only clock: the playhead is derived from it.
import { bassNote } from '../music/voicings';
import type { Chord } from '../music/theory';
import { barTicks, COMMON_TIME, PPQ, pulseTicks, STEP_TICKS, type TimeSignature } from '../music/timing';
import { firstAt, segmentAt, voicingFor, type Arrangement, type RenderedNote } from './arrange';
import { DRUM_FILES, INSTRUMENTS, SAMPLE_MAPS, type ChordInstrument, type DrumVoice, type InstrumentId } from './presets';

export * from './presets';

export const SAMPLE_BASE = import.meta.env.BASE_URL + 'samples/';

export interface ChannelMix { gain: number; pan: number }

export interface TransportOptions {
  bpm: number;
  humanize: boolean;
  metronome: boolean;
  countIn: boolean;
  /** Region to repeat, in ticks, or null to play through once. */
  loop: { start: number; end: number } | null;
  /** Final level per channel, with mute and solo already applied. */
  mix: Record<string, ChannelMix>;
}

/** What is sounding now. Published only when it changes, so it is cheap to subscribe to. */
export interface Position { sectionIndex: number; chordIndex: number; pass: number; bar: number; beat: number; step: number; countIn: boolean }

/** Result of preparing sounds: how many sample files could not be loaded. */
export interface LoadResult { failed: number }

type Listener = (p: Position | null) => void;

// How far ahead to schedule. Hidden tabs run timers about once a second, so schedule further ahead there.
const LOOKAHEAD_VISIBLE = 0.14;
const LOOKAHEAD_HIDDEN = 1.6;
const START_DELAY = 0.08;

/** From `time` on, the song runs from `tick` at `spt` seconds per tick. A new one starts at every loop, seek and tempo change. */
interface Anchor { time: number; tick: number; spt: number }

class Engine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  /** Taps the output after the limiter, for meters. */
  analyser: AnalyserNode | null = null;
  private channels = new Map<string, { gain: GainNode; pan: StereoPannerNode }>();
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private decoded = new Map<string, AudioBuffer>();
  private timer: number | null = null;
  private raf = 0;
  private listeners = new Set<Listener>();
  private voices = new Set<AudioScheduledSourceNode>();
  /** Increments on every start/stop so an in-flight start can tell it was cancelled. */
  private session = 0;
  private anchors: Anchor[] = [];
  private cursor = 0;
  private countInEnd = 0;
  private endAt = Infinity;
  private restTick = 0;
  private lastPos: Position | null = null;
  private masterLevel = 0.9;
  playing = false;

  ensure(): AudioContext {
    if (!this.ctx) {
      // iOS: play through the silent switch like a music app.
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) try { nav.audioSession.type = 'playback'; } catch { /* unsupported */ }
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 3;
      this.master = ctx.createGain();
      this.master.gain.value = this.masterLevel;
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.master.connect(comp).connect(this.analyser).connect(ctx.destination);
      this.ctx = ctx;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private channel(id: string) {
    let c = this.channels.get(id);
    if (!c) {
      const ctx = this.ensure();
      c = { gain: ctx.createGain(), pan: ctx.createStereoPanner() };
      c.gain.connect(c.pan).connect(this.master);
      this.channels.set(id, c);
    }
    return c;
  }

  setMaster(level: number) {
    this.masterLevel = level;
    if (this.ctx) this.master.gain.setTargetAtTime(level, this.ctx.currentTime, 0.02);
  }

  private load(path: string): Promise<AudioBuffer> {
    let p = this.buffers.get(path);
    if (!p) {
      const ctx = this.ensure();
      p = fetch(SAMPLE_BASE + path)
        .then((r) => { if (!r.ok) throw new Error(`Sample ${path} failed`); return r.arrayBuffer(); })
        .then((b) => ctx.decodeAudioData(b))
        .then((buf) => { this.decoded.set(path, buf); return buf; });
      p.catch(() => this.buffers.delete(path));
      this.buffers.set(path, p);
    }
    return p;
  }

  private async settle(jobs: Promise<unknown>[]): Promise<LoadResult> {
    const results = await Promise.allSettled(jobs);
    return { failed: results.filter((r) => r.status === 'rejected').length };
  }

  preload(instrument: InstrumentId, drums = false): Promise<LoadResult> {
    return this.settle([
      ...Object.values(SAMPLE_MAPS[instrument]).map((p) => this.load(p)),
      ...(drums ? Object.values(DRUM_FILES).flat().map((p) => this.load(p)) : []),
      ...(instrument !== 'bass' ? Object.values(SAMPLE_MAPS.bass).map((p) => this.load(p)) : []),
    ]);
  }

  /** Load only the sample files these notes will use. */
  preloadNotes(notes: readonly RenderedNote[]): Promise<LoadResult> {
    const paths = new Set<string>();
    for (const n of notes) {
      if (n.instrument === 'drums') DRUM_FILES[n.drum!].forEach((p) => paths.add(p));
      else paths.add(this.nearest(n.instrument, n.pitch).path);
    }
    return this.settle([...paths].map((p) => this.load(p)));
  }

  setMix(mix: TransportOptions['mix']) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const [id, m] of Object.entries(mix)) {
      const c = this.channel(id);
      c.gain.gain.setTargetAtTime(m.gain, t, 0.02);
      c.pan.pan.setTargetAtTime(m.pan, t, 0.02);
    }
  }

  private nearest(instrument: InstrumentId, midi: number) {
    const map = SAMPLE_MAPS[instrument];
    let best = 0, bestD = Infinity;
    for (const k of Object.keys(map).map(Number)) {
      const d = Math.abs(k - midi);
      if (d < bestD) { best = k; bestD = d; }
    }
    return { sampleMidi: best, path: map[best] };
  }

  private track(src: AudioScheduledSourceNode) {
    this.voices.add(src);
    src.onended = () => this.voices.delete(src);
  }

  playNote(instrument: InstrumentId, midi: number, time: number, dur: number, vel = 0.8, channel = 'chords') {
    const ctx = this.ensure();
    const { sampleMidi, path } = this.nearest(instrument, midi);
    const buf = this.decoded.get(path);
    if (!buf) { void this.load(path).catch(() => {}); return; }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = Math.pow(2, (midi - sampleMidi) / 12);
    const g = ctx.createGain();
    const peak = vel * (instrument.includes('distortion') || instrument.includes('overdrive') ? 0.35 : 0.55);
    g.gain.setValueAtTime(0, time);
    g.gain.linearRampToValueAtTime(peak, time + 0.006);
    const release = instrument === 'bass' ? 0.08 : 0.35;
    g.gain.setValueAtTime(peak, time + Math.max(0.02, dur));
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur + release);
    src.connect(g).connect(this.channel(channel).gain);
    src.start(time);
    src.stop(time + dur + release + 0.05);
    this.track(src);
  }

  playDrum(voice: DrumVoice | 'crash', time: number, vel = 0.9) {
    const ctx = this.ensure();
    const files = DRUM_FILES[voice];
    const path = files[Math.floor(Math.random() * files.length)];
    const buf = this.decoded.get(path);
    if (!buf) { void this.load(path).catch(() => {}); return; }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = vel * (voice === 'hat' ? 0.45 : voice === 'ride' || voice === 'crash' ? 0.4 : 0.85);
    src.connect(g).connect(this.channel('drums').gain);
    src.start(time);
    this.track(src);
  }

  click(time: number, accent: boolean) {
    const ctx = this.ensure();
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.frequency.value = accent ? 1760 : 1175;
    g.gain.setValueAtTime(0.0001, time);
    g.gain.exponentialRampToValueAtTime(0.5, time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.06);
    osc.connect(g).connect(this.channel('click').gain);
    osc.start(time);
    osc.stop(time + 0.08);
    this.track(osc);
  }

  /** Audition a single chord immediately. */
  async audition(chord: Chord, instrument: ChordInstrument): Promise<LoadResult> {
    const ctx = this.ensure();
    const res = await this.preload(instrument);
    const t = ctx.currentTime + 0.03;
    const notes = voicingFor(chord, instrument);
    const kind = INSTRUMENTS[instrument].kind;
    const strum = kind === 'guitar' || kind === 'ukulele' ? 0.022 : 0.004;
    notes.forEach((n, i) => this.playNote(instrument, n, t + i * strum, 1.6, 0.75));
    this.playNote('bass', bassNote(chord), t, 1.4, 0.6, 'bass');
    return res;
  }

  /** Sound one written note, for feedback while editing. */
  async preview(instrument: InstrumentId, pitch: number, vel = 0.75, channel = 'preview', seconds = 0.35) {
    const ctx = this.ensure();
    await this.load(this.nearest(instrument, pitch).path).catch(() => {});
    this.playNote(instrument, pitch, ctx.currentTime + 0.01, seconds, vel, channel);
  }

  /** Start a note that sounds until the returned function is called, for playing live from a keyboard. */
  hold(instrument: InstrumentId, pitch: number, vel = 0.8, channel = 'preview'): () => void {
    const ctx = this.ensure();
    const { sampleMidi, path } = this.nearest(instrument, pitch);
    const buf = this.decoded.get(path);
    if (!buf) { void this.load(path).catch(() => {}); return () => {}; }
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buf;
    src.playbackRate.value = Math.pow(2, (pitch - sampleMidi) / 12);
    g.gain.value = vel * 0.55;
    src.connect(g).connect(this.channel(channel).gain);
    src.start();
    this.track(src);
    return () => { g.gain.setTargetAtTime(0, ctx.currentTime, 0.07); src.stop(ctx.currentTime + 0.5); };
  }

  subscribe(l: Listener) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  private emit(p: Position | null) { this.lastPos = p; this.listeners.forEach((l) => l(p)); }

  // ---------- transport ----------

  private opts!: TransportOptions;
  private arr: Arrangement = { notes: [], segments: [], chords: [], total: 0, timeSig: COMMON_TIME };
  private lookahead = LOOKAHEAD_VISIBLE;

  /** Playhead in ticks, as heard: output latency is taken off so the picture matches the sound. */
  get tick(): number {
    if (!this.playing || !this.ctx) return this.restTick;
    const now = this.heardTime();
    let a = this.anchors[0];
    for (const x of this.anchors) if (x.time <= now) a = x;
    return Math.max(a.tick, a.tick + (now - a.time) / a.spt);
  }

  private heardTime() {
    const ctx = this.ctx!;
    return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  }

  /** Move the playhead. While playing, the music jumps there at once. */
  seek(tick: number) {
    this.restTick = Math.max(0, tick);
    if (this.playing && this.ctx) {
      this.silence();
      this.anchorAt(this.restTick, this.ctx.currentTime + START_DELAY);
      this.schedule();
    }
    this.publish(true);
  }

  private spt() { return 60 / this.opts.bpm / PPQ; }

  private anchorAt(tick: number, time: number) {
    this.anchors = [{ time, tick, spt: this.spt() }];
    this.cursor = tick;
    this.countInEnd = 0;
    this.endAt = Infinity;
  }

  private timeOf(tick: number) {
    const a = this.anchors[this.anchors.length - 1];
    return a.time + (tick - a.tick) * a.spt;
  }

  /** Change the song or the settings without interrupting playback. */
  update(opts: Partial<TransportOptions>, arr?: Arrangement) {
    if (arr) this.arr = arr;
    if (!this.opts) return;
    const bpmChanged = opts.bpm !== undefined && opts.bpm !== this.opts.bpm;
    const time = bpmChanged && this.playing ? this.timeOf(this.cursor) : 0;
    this.opts = { ...this.opts, ...opts };
    if (bpmChanged && this.playing) this.anchors.push({ time, tick: this.cursor, spt: this.spt() });
    if (opts.mix) this.setMix(opts.mix);
    if (arr && this.playing) void this.preloadNotes(arr.notes);
  }

  private silence() {
    if (this.ctx) {
      const t = this.ctx.currentTime;
      this.voices.forEach((v) => { try { v.stop(t + 0.04); } catch { /* already stopped */ } });
    }
    this.voices.clear();
  }

  /** Stop, leaving the playhead where it was heard. */
  stop() {
    this.session++;
    this.restTick = this.tick;
    this.playing = false;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    cancelAnimationFrame(this.raf);
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    this.silence();
    this.emit(null);
  }

  private onVisibility = () => {
    this.lookahead = document.hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD_VISIBLE;
    this.schedule();
  };

  /**
   * Start playback from a tick. Resolves with `started: false` if stop() was called while sounds
   * were loading, so a Stop pressed during "Loading sounds" is always honoured.
   */
  async start(arr: Arrangement, opts: TransportOptions, from = this.restTick): Promise<LoadResult & { started: boolean }> {
    if (this.playing) this.stop();
    const session = ++this.session;
    const ctx = this.ensure();
    this.opts = opts;
    this.arr = arr;
    if (arr.total <= 0) return { started: false, failed: 0 };
    this.setMix(opts.mix);
    const loaded = await this.preloadNotes(arr.notes);
    if (session !== this.session) return { started: false, ...loaded };

    const end = opts.loop ? opts.loop.end : this.arr.total;
    const tick = from >= end || from < 0 ? opts.loop?.start ?? 0 : from;
    this.restTick = tick;
    let t0 = ctx.currentTime + START_DELAY;
    if (opts.countIn) {
      const pulse = pulseTicks(arr.timeSig), bar = barTicks(arr.timeSig), spt = 60 / opts.bpm / PPQ;
      for (let k = 0; k < bar; k += pulse) this.click(t0 + k * spt, k === 0);
      t0 += bar * spt;
    }
    this.anchorAt(tick, t0);
    this.countInEnd = opts.countIn ? t0 : 0;
    this.playing = true;
    this.lookahead = document.hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD_VISIBLE;
    document.addEventListener('visibilitychange', this.onVisibility);
    this.timer = window.setInterval(this.schedule, 25);
    this.schedule();
    const frame = () => {
      if (!this.playing || session !== this.session) return;
      if (this.heardTime() >= this.endAt) { this.finish(); return; }
      this.publish();
      this.raf = requestAnimationFrame(frame);
    };
    this.raf = requestAnimationFrame(frame);
    return { started: true, ...loaded };
  }

  /** Reached the end of the song: go back to the start, ready to play again. */
  private finish() {
    this.stop();
    this.restTick = 0;
    this.publish(true);
  }

  private schedule = () => {
    if (!this.playing || !this.ctx || this.endAt < Infinity) {
      // With the page hidden there are no animation frames, so the end has to be noticed here.
      if (this.playing && this.ctx && this.heardTime() >= this.endAt) this.finish();
      return;
    }
    const now = this.ctx.currentTime;
    const horizon = now + this.lookahead;
    for (let guard = 0; guard < 64; guard++) {
      const { loop } = this.opts;
      const inLoop = loop && loop.end - loop.start >= STEP_TICKS && this.cursor < loop.end;
      const end = Math.min(inLoop ? loop.end : this.arr.total, this.arr.total);
      const a = this.anchors[this.anchors.length - 1];
      const to = Math.min(end, a.tick + (horizon - a.time) / a.spt);
      if (to > this.cursor) { this.scheduleRange(this.cursor, to, now); this.cursor = to; }
      if (this.cursor < end) break;
      const time = this.timeOf(Math.max(end, this.cursor));
      if (!inLoop) { this.endAt = time; break; }
      this.anchors.push({ time, tick: loop.start, spt: this.spt() });
      this.cursor = loop.start;
    }
    // Anchors that can no longer be heard are not needed.
    const heard = this.heardTime();
    while (this.anchors.length > 1 && this.anchors[1].time < heard - 1) this.anchors.shift();
  };

  private scheduleRange(from: number, to: number, now: number) {
    const { notes, timeSig } = this.arr;
    const { humanize, metronome } = this.opts;
    const spt = this.spt();
    for (let i = firstAt(notes, from); i < notes.length && notes[i].tick < to; i++) {
      const n = notes[i];
      // Written notes stay exactly where they were put; only the band is loosened up.
      const band = humanize && (n.channel === 'chords' || n.channel === 'bass' || n.channel === 'drums');
      const t = Math.max(now, this.timeOf(n.tick) + (n.delay ?? 0) + (band ? (Math.random() - 0.5) * 0.014 : 0));
      const vel = band ? n.vel * (0.85 + Math.random() * 0.15) : n.vel;
      if (n.instrument === 'drums') this.playDrum(n.drum!, t, vel);
      else this.playNote(n.instrument, n.pitch, t, n.dur * spt, vel, n.channel);
    }
    if (!metronome) return;
    const pulse = pulseTicks(timeSig), bar = barTicks(timeSig);
    let seg = segmentAt(this.arr, from);
    while (seg && seg.start < to) {
      for (let k = Math.max(0, Math.ceil((from - seg.start) / pulse)) * pulse; k < seg.length && seg.start + k < to; k += pulse) this.click(this.timeOf(seg.start + k), k % bar === 0);
      seg = this.arr.segments[this.arr.segments.indexOf(seg) + 1];
    }
  }

  private publish(force = false) {
    const ts = this.arr.timeSig;
    let next: Position | null = null;
    if (this.playing && this.ctx) {
      const left = this.countInEnd - this.heardTime();
      if (left > 0) {
        const at = barTicks(ts) - left / this.spt();
        next = { sectionIndex: -1, chordIndex: -1, pass: 0, bar: 0, beat: Math.max(0, Math.floor(at / pulseTicks(ts))), step: 0, countIn: true };
      } else {
        const tick = this.tick;
        const seg = segmentAt(this.arr, tick);
        if (seg) {
          const local = tick - seg.start;
          const chord = this.arr.chords.findLast((c) => c.start <= tick);
          const inBar = local % barTicks(ts);
          next = {
            sectionIndex: seg.sectionIndex, pass: seg.pass, countIn: false,
            chordIndex: chord && chord.start >= seg.start && tick < chord.start + chord.length ? chord.chordIndex : -1,
            bar: Math.floor(local / barTicks(ts)), beat: Math.floor(inBar / pulseTicks(ts)), step: Math.floor(inBar / STEP_TICKS),
          };
        }
      }
    }
    const p = this.lastPos;
    const same = p && next && p.sectionIndex === next.sectionIndex && p.chordIndex === next.chordIndex && p.pass === next.pass && p.bar === next.bar && p.step === next.step && p.beat === next.beat && p.countIn === next.countIn;
    if (force || (!same && p !== next)) this.emit(next);
  }
}

export type { TimeSignature };
export const engine = new Engine();

if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __engine: Engine }).__engine = engine;
