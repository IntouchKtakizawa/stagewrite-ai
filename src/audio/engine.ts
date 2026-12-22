// Web Audio engine: lazy-loaded multisamples, drum kit, metronome and a lookahead scheduler.
import { pianoVoicing, findShapes, shapeNotes, bassNote } from '../music/voicings';
import type { Chord } from '../music/theory';
import {
  DRUM_FILES, DRUM_VOICES, INSTRUMENTS, SAMPLE_MAPS, STEPS_PER_BAR,
  type BassStyle, type ChordInstrument, type CompStyle, type DrumPattern, type DrumVoice, type InstrumentId, type PlayEvent,
} from './presets';

export * from './presets';

export const SAMPLE_BASE = import.meta.env.BASE_URL + 'samples/';

export interface TransportOptions {
  bpm: number;
  instrument: ChordInstrument;
  comp: CompStyle;
  bass: BassStyle;
  drums: DrumPattern | null;
  swing: number; // 0..1
  humanize: boolean;
  metronome: boolean;
  countIn: boolean;
  loop: boolean;
  mix: { chords: number; bass: number; drums: number; click: number };
}

export interface Position { sectionIndex: number; chordIndex: number; beat: number; step: number; countIn: boolean }

/** Result of preparing sounds: how many sample files could not be loaded. */
export interface LoadResult { failed: number }

type Listener = (p: Position | null) => void;

// How far ahead to schedule. Hidden tabs run timers about once a second, so schedule further ahead there.
const LOOKAHEAD_VISIBLE = 0.12;
const LOOKAHEAD_HIDDEN = 1.6;

class Engine {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private buses!: Record<'chords' | 'bass' | 'drums' | 'click', GainNode>;
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private decoded = new Map<string, AudioBuffer>();
  private timer: number | null = null;
  private raf = 0;
  private listeners = new Set<Listener>();
  private queue: { time: number; pos: Position }[] = [];
  private voices = new Set<AudioScheduledSourceNode>();
  /** Increments on every start/stop so an in-flight start can tell it was cancelled. */
  private session = 0;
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
      this.master.gain.value = 0.9;
      this.master.connect(comp).connect(ctx.destination);
      const mk = () => { const g = ctx.createGain(); g.connect(this.master); return g; };
      this.buses = { chords: mk(), bass: mk(), drums: mk(), click: mk() };
      this.ctx = ctx;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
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

  async preload(instrument: InstrumentId, drums = false): Promise<LoadResult> {
    const jobs = Object.values(SAMPLE_MAPS[instrument]).map((p) => this.load(p));
    if (drums) Object.values(DRUM_FILES).flat().forEach((p) => jobs.push(this.load(p)));
    if (instrument !== 'bass') jobs.push(...Object.values(SAMPLE_MAPS.bass).map((p) => this.load(p)));
    const results = await Promise.allSettled(jobs);
    return { failed: results.filter((r) => r.status === 'rejected').length };
  }

  setMix(mix: TransportOptions['mix']) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    (Object.keys(mix) as (keyof typeof mix)[]).forEach((k) => this.buses[k].gain.setTargetAtTime(mix[k], t, 0.03));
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

  playNote(instrument: InstrumentId, midi: number, time: number, dur: number, vel = 0.8, bus: 'chords' | 'bass' = 'chords') {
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
    src.connect(g).connect(this.buses[bus]);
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
    src.connect(g).connect(this.buses.drums);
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
    osc.connect(g).connect(this.buses.click);
    osc.start(time);
    osc.stop(time + 0.08);
    this.track(osc);
  }

  /** Audition a single chord immediately. */
  async audition(chord: Chord, instrument: ChordInstrument): Promise<LoadResult> {
    const ctx = this.ensure();
    const res = await this.preload(instrument);
    const t = ctx.currentTime + 0.03;
    const notes = this.voicingFor(chord, instrument);
    const strum = INSTRUMENTS[instrument].kind === 'keys' ? 0.004 : 0.022;
    notes.forEach((n, i) => this.playNote(instrument, n, t + i * strum, 1.6, 0.75));
    this.playNote('bass', bassNote(chord), t, 1.4, 0.6, 'bass');
    return res;
  }

  private lastVoicing: number[] | undefined;
  voicingFor(chord: Chord, instrument: ChordInstrument): number[] {
    const kind = INSTRUMENTS[instrument].kind;
    if (kind === 'keys') return (this.lastVoicing = pianoVoicing(chord, this.lastVoicing));
    const shape = findShapes(chord, kind === 'ukulele' ? 'ukulele' : 'guitar')[0];
    return shape ? shapeNotes(shape, kind === 'ukulele' ? 'ukulele' : 'guitar') : pianoVoicing(chord);
  }

  subscribe(l: Listener) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  private emit(p: Position | null) { this.listeners.forEach((l) => l(p)); }

  stop(notify = true) {
    this.session++;
    this.playing = false;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    cancelAnimationFrame(this.raf);
    this.queue = [];
    document.removeEventListener('visibilitychange', this.onVisibility);
    if (this.ctx) {
      const t = this.ctx.currentTime;
      this.voices.forEach((v) => { try { v.stop(t + 0.05); } catch { /* already stopped */ } });
    }
    this.voices.clear();
    if (notify) this.emit(null);
  }

  /** Live-updatable options during playback. */
  private opts!: TransportOptions;
  private events: PlayEvent[] = [];
  update(opts: Partial<TransportOptions>, events?: PlayEvent[]) {
    if (!this.opts) return;
    this.opts = { ...this.opts, ...opts };
    if (events) this.events = events;
    if (opts.mix) this.setMix(opts.mix);
  }

  private lookahead = LOOKAHEAD_VISIBLE;
  private tickFn: (() => void) | null = null;
  private onVisibility = () => {
    this.lookahead = document.hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD_VISIBLE;
    this.tickFn?.();
  };

  /**
   * Start playback. Resolves with `started: false` if stop() was called while sounds were loading,
   * so a Stop pressed during "Loading sounds…" is always honoured.
   */
  async start(events: PlayEvent[], opts: TransportOptions): Promise<LoadResult & { started: boolean }> {
    this.stop(false);
    const session = this.session;
    if (!events.length) return { started: false, failed: 0 };
    const ctx = this.ensure();
    this.opts = opts;
    this.events = events;
    this.setMix(opts.mix);
    this.lastVoicing = undefined;
    const loaded = await this.preload(opts.instrument, !!opts.drums);
    if (session !== this.session) return { started: false, ...loaded };
    this.playing = true;

    const totalBeats = () => this.events.reduce((m, e) => Math.max(m, e.startBeat + e.chord.beats), 0);
    let step = opts.countIn ? -STEPS_PER_BAR : 0; // 16th-note steps
    let nextTime = ctx.currentTime + 0.12;
    let arpIndex = 0;

    const scheduleStep = (s: number, time: number) => {
      const o = this.opts;
      const sixteenth = 60 / o.bpm / 4;
      const beatInBar = ((s % STEPS_PER_BAR) + STEPS_PER_BAR) % STEPS_PER_BAR;
      if (s < 0) {
        if (beatInBar % 4 === 0) this.click(time, beatInBar === 0);
        this.queue.push({ time, pos: { sectionIndex: -1, chordIndex: -1, beat: Math.floor(beatInBar / 4), step: beatInBar, countIn: true } });
        return;
      }
      const beat = s / 4;
      const ev = this.events.find((e) => beat >= e.startBeat && beat < e.startBeat + e.chord.beats);
      if (!ev) return;
      const h = o.humanize ? () => (Math.random() - 0.5) * 0.014 : () => 0;
      const vh = o.humanize ? () => 0.85 + Math.random() * 0.15 : () => 1;
      const swung = beatInBar % 2 === 1 ? time + o.swing * sixteenth * 0.66 : time;
      const t = Math.max(ctx.currentTime, swung + h());
      const stepInChord = s - ev.startBeat * 4;
      const chordSteps = ev.chord.beats * 4;
      const isChordStart = stepInChord === 0;
      const isFirstOfSection = isChordStart && ev.chordIndex === 0;

      this.queue.push({ time, pos: { sectionIndex: ev.sectionIndex, chordIndex: ev.chordIndex, beat: Math.floor(beatInBar / 4), step: beatInBar, countIn: false } });

      if (o.metronome && beatInBar % 4 === 0) this.click(time, beatInBar === 0);

      // Chords
      const kind = INSTRUMENTS[o.instrument].kind;
      const voicing = isChordStart || !this.currentVoicing ? (this.currentVoicing = this.voicingFor(ev.chord, o.instrument)) : this.currentVoicing;
      const strumGap = kind === 'keys' ? 0.003 : 0.016;
      const playChord = (len: number, vel: number, up = false) => {
        const notes = up ? [...voicing].reverse() : voicing;
        notes.forEach((n, i) => this.playNote(o.instrument, n, t + i * strumGap, len, vel * vh()));
      };
      switch (o.comp) {
        case 'sustain':
          if (isChordStart) playChord(chordSteps * sixteenth * 0.98, 0.7);
          else if (beatInBar === 0 && stepInChord > 0) playChord(Math.min(16, chordSteps - stepInChord) * sixteenth, 0.6);
          break;
        case 'pulse':
          if (stepInChord % 4 === 0) playChord(sixteenth * 3, stepInChord % 8 === 0 ? 0.75 : 0.6);
          else if (stepInChord % 4 === 2 && kind === 'keys') playChord(sixteenth * 1.5, 0.45);
          break;
        case 'strum': {
          const pat: Record<number, [boolean, number]> = { 0: [false, 0.8], 4: [false, 0.6], 6: [true, 0.45], 10: [true, 0.5], 12: [false, 0.6], 14: [true, 0.45] };
          const hit = pat[stepInChord % 16];
          if (hit) playChord(sixteenth * 4, hit[1], hit[0]);
          break;
        }
        case 'arp':
          if (stepInChord % 2 === 0) {
            const seq = [...voicing, ...voicing.slice(1, -1).reverse()];
            const n = seq[arpIndex++ % seq.length];
            this.playNote(o.instrument, n, t, sixteenth * 3, 0.6 * vh());
          }
          break;
        case 'offbeat':
          if (stepInChord % 8 === 4) playChord(sixteenth * 1.6, 0.6);
          break;
      }

      // Bass
      const root = bassNote(ev.chord);
      const nextEv = this.events.find((e) => e.startBeat === ev.startBeat + ev.chord.beats) ?? this.events[0];
      switch (o.bass) {
        case 'root':
          if (isChordStart) this.playNote('bass', root, t, Math.min(8, chordSteps) * sixteenth * 0.9, 0.8 * vh(), 'bass');
          else if (stepInChord % 16 === 8 && chordSteps > 8) this.playNote('bass', root, t, sixteenth * 7, 0.65 * vh(), 'bass');
          break;
        case 'eighths':
          if (stepInChord % 2 === 0) this.playNote('bass', root, t, sixteenth * 1.7, (stepInChord % 4 === 0 ? 0.8 : 0.6) * vh(), 'bass');
          break;
        case 'fifths':
          if (stepInChord % 8 === 0) this.playNote('bass', root, t, sixteenth * 3.5, 0.8 * vh(), 'bass');
          else if (stepInChord % 8 === 4) this.playNote('bass', root + 7, t, sixteenth * 3.5, 0.65 * vh(), 'bass');
          break;
        case 'walk':
          if (stepInChord % 4 === 0) {
            const q = stepInChord / 4;
            const last = q === ev.chord.beats - 1;
            const third = ev.chord.quality.startsWith('m') && !ev.chord.quality.startsWith('maj') ? 3 : 4;
            const target = bassNote(nextEv.chord);
            const n = last ? target + (target > root ? -1 : 1) : [root, root + third, root + 7, root + 12][q % 4];
            this.playNote('bass', n, t, sixteenth * 3.6, 0.75 * vh(), 'bass');
          }
          break;
      }

      // Drums
      if (o.drums) {
        const sectionEnd = this.events.filter((e) => e.sectionIndex === ev.sectionIndex).reduce((m, e) => Math.max(m, e.startBeat + e.chord.beats), 0);
        const isLastBarOfSection = beat >= sectionEnd - 4;
        if (isFirstOfSection && beatInBar === 0) this.playDrum('crash', t, 0.8);
        if (isLastBarOfSection && beatInBar >= 12) {
          // simple tom fill on the last beat of a section
          this.playDrum(beatInBar % 2 === 0 ? 'tom' : 'snare', t, 0.75 * vh());
        } else {
          for (const v of DRUM_VOICES) {
            if (o.drums[v]?.[beatInBar]) {
              if (isFirstOfSection && beatInBar === 0 && (v === 'hat' || v === 'ride')) continue;
              this.playDrum(v, t, (beatInBar % 4 === 0 ? 1 : 0.78) * vh());
            }
          }
        }
      }
    };

    const tick = () => {
      if (!this.playing || session !== this.session) return;
      const o = this.opts;
      const sixteenth = 60 / o.bpm / 4;
      while (nextTime < ctx.currentTime + this.lookahead) {
        const total = totalBeats() * 4;
        if (step >= total) {
          if (o.loop) step = 0;
          else {
            const endAt = nextTime;
            window.setTimeout(() => { if (session === this.session && ctx.currentTime >= endAt - 0.05) this.stop(); }, (endAt - ctx.currentTime) * 1000 + 600);
            this.playing = false;
            if (this.timer !== null) clearInterval(this.timer);
            this.timer = null;
            return;
          }
        }
        scheduleStep(step, nextTime);
        step++;
        nextTime += sixteenth;
      }
    };
    this.currentVoicing = undefined;
    this.tickFn = tick;
    this.lookahead = document.hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD_VISIBLE;
    document.addEventListener('visibilitychange', this.onVisibility);
    this.timer = window.setInterval(tick, 25);
    tick();

    const frame = () => {
      const now = ctx.currentTime;
      let latest: Position | null = null;
      while (this.queue.length && this.queue[0].time <= now) latest = this.queue.shift()!.pos;
      if (latest) this.emit(latest);
      if (this.playing || this.queue.length) this.raf = requestAnimationFrame(frame);
      else if (!this.playing) this.emit(null);
    };
    this.raf = requestAnimationFrame(frame);
    return { started: true, ...loaded };
  }
  private currentVoicing: number[] | undefined;
}

export const engine = new Engine();

if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __engine: Engine }).__engine = engine;
