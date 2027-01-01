// Web Audio engine: live playback of a rendered Arrangement with a lookahead scheduler.
// The audio clock is the only clock: the playhead is derived from it. How notes sound is in
// voices.ts, and how they are mixed is in player.ts, both shared with audio export.
import { getQuality, maxVoices } from './quality';
import { onAssets } from '../state/assets';
import { bassNote } from '../music/voicings';
import type { Chord } from '../music/theory';
import { clicksIn, countInOf, metreAt, type Click } from '../music/metre';
import { barTicks, COMMON_TIME, pulseTicks, STEP_TICKS, type TimeSignature } from '../music/timing';
import { TempoMap } from '../music/tempo';
import type { AudioClip, Insert, Patch } from '../state/daw';
import type { Track } from '../state/schema';
import type { Performance } from '../state/performance';
import { loadShapes, readySound } from './clips/buffers';
import { DRUM_KEYS, recordedFor } from './library/assign';
import { infoOf } from './library/catalogue';
import { loadNote, prepareLibrary, releaseLines } from './library/load';
import { byHand, performed } from './performance';
import { isOfApp, loadPatches, prepareNotes } from './instruments';
import type { PatchNote } from './instruments/types';
import type { DeskSpec } from './mix';
import { NO_LEVEL, type Level } from './desk';
import { MasterTap, type MasterListener } from './metering/tap';
import { chordSpanAt, firstAt, segmentAt, voicingFor, type Arrangement, type RenderedNote } from './arrange';
import { Player, type ChannelMix } from './player';
import { drumPaths, instrumentPaths, loadSamples, nearestSamples, pathsFor, type LoadResult } from './samples';
import { INSTRUMENTS, isSampled, type ChordInstrument, type DrumVoice, type InstrumentId } from './presets';

export * from './presets';
export { SAMPLE_BASE, type LoadResult } from './samples';
export type { ChannelMix } from './player';

export interface TransportOptions {
  bpm: number;
  /** Tempo changes of the song. Without it the tempo is `bpm` throughout. */
  tempo?: TempoMap;
  /** Effects, buses, master and automation. */
  desk?: DeskSpec;
  /** Carry on past the end of the song, for recording. */
  open?: boolean;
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

type Listener = (p: Position | null) => void;

// How far ahead to schedule. Hidden tabs run timers about once a second, so schedule further ahead there.
const LOOKAHEAD_VISIBLE = 0.14;
const LOOKAHEAD_HIDDEN = 1.6;
const START_DELAY = 0.08;
/** After a stall longer than this, skip what was missed instead of playing it all at once. */
const STALL = 0.1;
/** Do not restart a held note for less than this. */
const MIN_CHASE = 0.06;
const RESUME_TIMEOUT_MS = 1500;

/** From `time` on, the song runs from `tick` as `tempo` says. A new one starts at every loop, seek and tempo change. */
export interface Anchor { time: number; tick: number; tempo: TempoMap }
/** End of a song that is being recorded onto. */
const FAR = 1e9;

/** 20 dB down. */
const DIM = 0.1;

/** Longest a live key can sound; released well before that in practice. */
const HOLD_SECONDS = 60;

class Engine {
  ctx: AudioContext | null = null;
  private player: Player | null = null;
  /** Taps the output, for displays. */
  analyser: AnalyserNode | null = null;
  /** How loud this device plays. Comes after everything, so it is not part of the song or of an export. */
  private monitor: GainNode | null = null;
  // Also between the song and this device only: the song itself, which gives way to a reference; both
  // sides made one; and turned down for a moment.
  private song: GainNode | null = null;
  private fold: GainNode | null = null;
  private dimmer: GainNode | null = null;
  private songLevel = 1;
  private mono = false;
  private dim = false;
  private masterTap = new MasterTap();
  private reopened = new Set<() => void>();
  private opened = new Set<(ctx: AudioContext) => void>();
  private timer: number | null = null;
  private raf = 0;
  private listeners = new Set<Listener>();
  /** Increments on every start/stop so an in-flight start can tell it was cancelled. */
  private session = 0;
  private anchors: Anchor[] = [];
  /** Every anchor since the start, for placing what was recorded meanwhile. */
  private trail: Anchor[] = [];
  private cursor = 0;
  private countInEnd = 0;
  private countInSpt = 1;
  private endAt = Infinity;
  private restTick = 0;
  private lastPos: Position | null = null;
  private monitorLevel = 1;
  private mix: Record<string, ChannelMix> = {};
  playing = false;

  /**
   * The first `new AudioContext()` waits, with the page frozen, for the browser to start its audio
   * service: 300 ms at best and well over a second on a busy machine. Listing the devices starts the
   * same service in the background. It asks for no permission and the answer is not used.
   */
  warm() {
    if (this.ctx || typeof navigator === 'undefined') return;
    navigator.mediaDevices?.enumerateDevices?.().catch(() => { /* the first sound will start it instead */ });
  }

  private unwatch: (() => void) | null = null;
  /** Begin again with another setting for quality. The next sound opens the new path. */
  reopen() {
    const { ctx } = this;
    if (!ctx) return;
    this.stop();
    ctx.removeEventListener('statechange', this.onContextState);
    this.player = null; this.analyser = null; this.monitor = null; this.song = null; this.fold = null; this.dimmer = null; this.ctx = null;
    // Whatever stood in for the song went with the old output.
    this.songLevel = 1;
    this.masterTap.attach(null, null);
    this.reopened.forEach((l) => l());
    void ctx.close().catch(() => { /* it is gone either way */ });
  }

  ensure(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      // iOS: play through the silent switch like a music app.
      const nav = navigator as Navigator & { audioSession?: { type: string } };
      if (nav.audioSession) try { nav.audioSession.type = 'playback'; } catch { /* unsupported */ }
      const ctx = new AudioContext({ latencyHint: getQuality().buffer });
      this.player = new Player(ctx, { maxVoices: maxVoices(), desk: this.opts?.desk, mix: this.mix });
      // A file that was missing may be there now.
      this.unwatch?.();
      this.unwatch = onAssets(() => this.player?.desk.retry());
      this.player.desk.onFailure = (insert, message) => { this.failures.forEach((l) => l(insert, message)); };
      this.monitor = ctx.createGain();
      this.monitor.gain.value = this.monitorLevel;
      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.song = ctx.createGain(); this.fold = ctx.createGain(); this.dimmer = ctx.createGain();
      this.song.gain.value = this.songLevel;
      this.dimmer.gain.value = this.dim ? DIM : 1;
      this.foldSides();
      this.player.out.connect(this.analyser).connect(this.song).connect(this.fold).connect(this.dimmer).connect(this.monitor).connect(ctx.destination);
      this.masterTap.attach(ctx, this.player.out);
      ctx.addEventListener('statechange', this.onContextState);
      this.ctx = ctx;
      this.opened.forEach((l) => l(ctx));
    }
    this.resume();
    return this.ctx;
  }

  /** iOS reports 'interrupted' during a call or Siri, which TypeScript does not know about. */
  private resume() {
    if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') return this.ctx.resume().catch(() => {});
    return Promise.resolve();
  }

  /**
   * A call, an alarm or another app took the audio away. The audio clock stops with it, so the
   * playhead waits in place and nothing is missed; ask for the audio back as soon as it is allowed.
   */
  private onContextState = () => { if (this.playing) void this.resume(); };

  private get desk(): Player { this.ensure(); return this.player!; }

  /** Volume of this device's output. */
  setMonitor(level: number) {
    this.monitorLevel = level;
    if (this.ctx) this.monitor?.gain.setTargetAtTime(level, this.ctx.currentTime, 0.02);
  }

  /** Turn this device down for a moment, to talk or to hear the balance quietly. */
  setDim(on: boolean) { this.dim = on; if (this.ctx) this.dimmer?.gain.setTargetAtTime(on ? DIM : 1, this.ctx.currentTime, 0.02); }
  /** Hear both sides added up, as on a phone or in a shop. */
  setMono(on: boolean) { this.mono = on; this.foldSides(); }
  private foldSides() { if (this.fold) { this.fold.channelCount = this.mono ? 1 : 2; this.fold.channelCountMode = this.mono ? 'explicit' : 'max'; } }
  /** How much of the song this device plays, while another sound is compared with it. */
  setSongLevel(level: number) { this.songLevel = level; if (this.ctx) this.song?.gain.setTargetAtTime(level, this.ctx.currentTime, 0.01); }
  /** Where a sound goes in that is heard on this device and is no part of the song. */
  get aside(): AudioNode { this.ensure(); return this.fold!; }
  /** Told when the output was closed, and everything that sounded with it. */
  onReopen(l: () => void) { this.reopened.add(l); return () => { this.reopened.delete(l); }; }
  /** Told when an output is opened, before anything sounds. */
  onOpen(l: (ctx: AudioContext) => void) { this.opened.add(l); return () => { this.opened.delete(l); }; }
  /** Readings of the finished song, before anything that belongs to this device. Costs nothing while nobody listens. */
  listenMaster(l: MasterListener): () => void { return this.masterTap.listen(l); }
  spectrum(out: Float32Array) { return this.masterTap.spectrum(out); }

  private failures = new Set<(insert: string, message: string) => void>();
  /** Told when an effect had to be taken out of the path. */
  onEffectFailure(l: (insert: string, message: string) => void) { this.failures.add(l); return () => { this.failures.delete(l); }; }

  effectFailure(insert: string): string | undefined { return this.player?.desk.failureOf(insert); }
  /** Try again with the effects that were taken out. */
  retryEffects() { this.player?.desk.retry(); }

  /** Readings of an effect, such as gain reduction, while it is on the page. */
  watchEffect(channel: string, insert: Insert, fn: (value: number) => void): () => void { return this.player?.desk.watch(channel, insert.id, fn) ?? (() => {}); }
  /** The nodes of an effect, for displays that need more than a reading. */
  effectNode(channel: string, insert: string) { return this.player?.desk.node(channel, insert); }
  /** Where to take sound off a channel after its effects, or feed sound into it. */
  channelInput(id: string): AudioNode { return this.desk.desk.stereo(id); }

  /** Peak level of a channel after its fader, 0..1, for meters. 'master' is the whole mix. Cheap enough for every frame. */
  channelLevel(id: string): number {
    return Math.min(1, this.levels(id).peak);
  }
  /** Both sides, and not cut off at 1, so that too loud can be told from loud. */
  levels(id: string, seconds?: number): Level { return this.player?.desk.level(id, seconds) ?? NO_LEVEL; }
  /** Nobody looks at the meter of this channel any more. */
  unmeter(id: string) { this.player?.desk.unmeter(id); }

  /** A hand moves a control, whatever its line or the song says. `value` is 0..1 as lines are kept. */
  grip(channel: string, target: string, value: number) { this.player?.desk.hold(channel, target, value); this.relead(); }
  letGo(channel: string, target: string) {
    this.player?.desk.letGo(channel, target);
    if (!this.ctx) return;
    if (this.playing) this.refitLines(); else this.rest();
  }

  preload(instrument: InstrumentId, drums = false): Promise<LoadResult> {
    return loadSamples([...instrumentPaths(instrument), ...instrumentPaths('bass'), ...(drums ? drumPaths() : [])], this.ensure());
  }

  /** Load only the sample files these notes will use. */
  preloadNotes(notes: readonly RenderedNote[], patches?: Arrangement['patches']): Promise<LoadResult> {
    return loadSamples(pathsFor(notes, patches), this.ensure());
  }

  setMix(mix: TransportOptions['mix']) {
    this.mix = mix;
    this.player?.setMix(mix);
  }

  playNote(instrument: InstrumentId, midi: number, time: number, dur: number, vel = 0.8, channel = 'chords') {
    this.desk.note({ instrument, pitch: midi, time, dur, vel }, channel);
  }

  playDrum(voice: DrumVoice | 'crash', time: number, vel = 0.9) {
    const kit = recordedFor(this.performance, 'drums', 'drums'), pitch = DRUM_KEYS[voice][0];
    if (!kit) { this.desk.drum(voice, time, vel); return; }
    void this.ready(kit, pitch, vel).then((ok) => { if (ok) this.byHand(kit, { pitch, time: Math.max(time, this.ensure().currentTime), dur: 0.5, vel }, 'drums'); });
  }

  click(time: number, level: Click) { this.desk.click(time, level); }

  /** How the open song is performed: it decides which recordings play what has no sound of its own. */
  performance: Performance | undefined;
  /** What plays a track, also when it is not the one that the track names itself. */
  soundOf(t: Pick<Track, 'id' | 'patch' | 'instrument' | 'kind'>): Patch | null { return t.patch ?? (t.kind === 'instrument' ? recordedFor(this.performance, t.id, t.instrument) : null); }
  private async ready(patch: Patch, pitch: number, vel: number): Promise<boolean> {
    if (patch.type === 'samples' && infoOf(patch.set)) return loadNote(patch.set, { pitch, vel }, this.ensure());
    return !(await loadPatches([patch], this.ensure())).length;
  }
  /** A note that no song plays: its recordings take turns by themselves. */
  private byHand(patch: Patch, n: PatchNote, channel: string) {
    return this.desk.patchNote(patch, patch.type === 'samples' && !n.play && infoOf(patch.set) ? { ...n, play: byHand(channel, n.pitch) } : n, channel);
  }

  /** Audition a single chord immediately. */
  async audition(chord: Chord, instrument: ChordInstrument): Promise<LoadResult & { /** Recorded instruments that did not all arrive. */ instruments?: string[] }> {
    const ctx = this.ensure();
    const res = { ...await this.preload(instrument) }, missing: string[] = [];
    const t = ctx.currentTime + 0.03;
    const notes = voicingFor(chord, instrument), chords = recordedFor(this.performance, 'chords', instrument), bass = recordedFor(this.performance, 'bass', 'bass');
    const kind = INSTRUMENTS[instrument].kind;
    const strum = kind === 'guitar' || kind === 'ukulele' ? 0.022 : 0.004;
    if (chords) { const ok = await Promise.all(notes.map((n) => this.ready(chords, n, 0.6))), at = ctx.currentTime + 0.03; notes.forEach((n, i) => this.byHand(chords, { pitch: n, time: at + i * strum, dur: 1.6, vel: 0.6 }, 'chords')); if (ok.includes(false)) { res.failed++; missing.push(chords.set); } }
    else notes.forEach((n, i) => this.playNote(instrument, n, t + i * strum, 1.6, 0.75));
    if (bass) { if (!await this.ready(bass, bassNote(chord), 0.5)) { res.failed++; missing.push(bass.set); } else this.byHand(bass, { pitch: bassNote(chord), time: Math.max(t, ctx.currentTime + 0.01), dur: 1.4, vel: 0.5 }, 'bass'); }
    else this.playNote('bass', bassNote(chord), t, 1.4, 0.6, 'bass');
    return missing.length ? { ...res, instruments: missing } : res;
  }

  /** Sound one written note, for feedback while editing. */
  async preview(instrument: InstrumentId, pitch: number, vel = 0.75, channel = 'preview', seconds = 0.35, patch: Patch | null = null) {
    const ctx = this.ensure();
    if (patch) { await this.ready(patch, pitch, vel); this.byHand(patch, { pitch, time: ctx.currentTime + 0.01, dur: seconds, vel }, channel); return; }
    if (isSampled(instrument)) await loadSamples([nearestSamples(instrument, pitch)[0].path], ctx);
    this.playNote(instrument, pitch, ctx.currentTime + 0.01, seconds, vel, channel);
  }

  /** Start a note that sounds until the returned function is called, for playing live from a keyboard. */
  hold(instrument: InstrumentId, pitch: number, vel = 0.8, channel = 'preview', patch: Patch | null = null, bend?: number): () => void {
    const ctx = this.ensure();
    // Given how far it bends, the note follows the wheels of a keyboard: see `wheel`.
    if (bend !== undefined) this.desk.performer(channel, bend);
    if (patch) {
      void this.ready(patch, pitch, vel);
      const voices = this.byHand(patch, { pitch, time: ctx.currentTime, dur: HOLD_SECONDS, vel }, channel);
      return () => voices.forEach((v) => (v.release ? v.release(ctx.currentTime) : v.stop(ctx.currentTime, 0.06)));
    }
    // Not waiting for a sample still loading: a late note is worse than a missing one.
    if (isSampled(instrument)) void loadSamples([nearestSamples(instrument, pitch)[0].path], ctx);
    const voice = this.desk.note({ instrument, pitch, time: ctx.currentTime, dur: HOLD_SECONDS, vel }, channel);
    return () => voice?.stop(ctx.currentTime, 0.14);
  }

  /** One note of a patch at a moment of the audio clock, for repeats that have to be even. */
  strike(channel: string, patch: Patch, n: PatchNote) {
    void this.ready(patch, n.pitch, n.vel);
    this.byHand(patch, n, channel);
  }

  /** Move a wheel under what is played by hand. */
  wheel(control: number, value: number, bend: number, channel = 'preview') {
    if (this.ctx) this.desk.performer(channel, bend).set(control, value, this.ctx.currentTime);
  }

  subscribe(l: Listener) { this.listeners.add(l); return () => { this.listeners.delete(l); }; }
  private emit(p: Position | null) { this.lastPos = p; this.listeners.forEach((l) => l(p)); }

  // ---------- transport ----------

  /** Told how much of the recorded instruments has arrived while playback waits for them, 0..1. */
  onloading: ((share: number) => void) | null = null;
  /** Told which recorded instruments an edit asked for that could not all be loaded. What `start` misses it says itself. */
  onmissing: ((sets: string[]) => void) | null = null;
  /** Ask once more for the recordings of the song. Returns the instruments that are still not all here. */
  async fetchAgain(): Promise<string[]> { return this.opts ? (await prepareLibrary(this.arr, this.tempo, this.ensure(), this)).missing : []; }

  private opts!: TransportOptions;
  private arr: Arrangement = { notes: [], segments: [], chords: [], total: 0, timeSig: COMMON_TIME, metres: [{ tick: 0, ts: COMMON_TIME, bar: 0 }] };
  private lookahead = LOOKAHEAD_VISIBLE;

  /** Playhead in ticks, as heard: output latency is taken off so the picture matches the sound. */
  get tick(): number {
    if (!this.playing || !this.ctx) return this.restTick;
    return this.tickAt(this.heardTime());
  }

  private tickAt(time: number): number {
    let a = this.anchors[0];
    for (const x of this.anchors) if (x.time <= time) a = x;
    return Math.max(a.tick, a.tempo.after(a.tick, time - a.time));
  }

  private heardTime() {
    const ctx = this.ctx!;
    return ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0) - (this.player?.desk.latency ?? 0);
  }
  /** Place in the song that leaves the speakers at a moment of the audio clock. */
  tickHeardAt(time: number): number { return this.playing ? this.tickAt(time) : this.restTick; }
  /** Seconds between a sound being scheduled and being heard. */
  get outputLatency(): number { return this.ctx ? this.ctx.currentTime - this.heardTime() : 0; }

  /** How the song has run against the audio clock since playback started: every loop, jump and tempo change. */
  get journey(): readonly Anchor[] { return this.trail; }
  /** Time of the audio clock whose sound was heard at a moment of the page clock, in milliseconds. */
  heardAt(ms: number): number { return this.ctx ? this.heardTime() - (performance.now() - ms) / 1000 : 0; }

  /** Move the playhead. While playing, the music jumps there at once. */
  seek(tick: number) {
    this.restTick = Math.max(0, tick);
    if (this.playing && this.ctx) this.jump(this.restTick); else this.rest();
    this.publish(true);
  }

  /** While nothing plays, automated controls stand where their lines are at the playhead. */
  private rest() { if (this.ctx && this.player) this.player.prime(this.restTick, this.ctx.currentTime); }

  /** Drop everything that is sounding or due, and carry on from `tick`. */
  private jump(tick: number) {
    const time = this.ctx!.currentTime + START_DELAY;
    this.player!.silence();
    this.anchorAt(tick, time);
    this.player!.prime(tick, time);
    this.chase(tick, time);
    this.schedule();
  }

  private flat = new TempoMap(120);
  private get tempo(): TempoMap {
    if (this.opts.tempo) return this.opts.tempo;
    if (this.flat.bpm !== this.opts.bpm) this.flat = new TempoMap(this.opts.bpm);
    return this.flat;
  }

  private anchorAt(tick: number, time: number) {
    this.anchors = [];
    this.anchor(tick, time);
    this.cursor = tick;
    this.countInEnd = 0;
    this.endAt = Infinity;
  }

  private anchor(tick: number, time: number) {
    const a = { time, tick, tempo: this.tempo };
    this.anchors.push(a);
    this.trail.push(a);
  }

  private timeOf(tick: number) {
    const a = this.anchors[this.anchors.length - 1];
    return a.time + a.tempo.between(a.tick, tick);
  }

  /** What playback goes round at the moment, or null when it goes straight on. */
  get round(): { start: number; end: number } | null { return this.opts ? this.boundary().loop : null; }

  /** The loop as it can be played now: a region that has fallen off the end of a shorter song is ignored. */
  private loop(): { start: number; end: number } | null {
    const l = this.opts.loop;
    if (!l) return null;
    if (this.opts.open) return l.end - l.start >= STEP_TICKS ? l : null;
    const end = Math.min(l.end, this.arr.total);
    return end - l.start >= STEP_TICKS ? { start: l.start, end } : this.arr.total >= STEP_TICKS ? { start: 0, end: this.arr.total } : null;
  }

  /** Where the music that is being scheduled now has to turn round or stop. */
  private boundary() {
    const loop = this.loop();
    const inLoop = !!loop && (this.cursor < loop.end || this.cursor >= this.last);
    return { loop: inLoop ? loop : null, end: inLoop ? loop.end : this.last };
  }

  /** Where the music ends if nothing repeats it. */
  private get last() { return this.opts.open ? FAR : this.arr.total; }

  /** Change the song or the settings without interrupting playback. */
  update(opts: Partial<TransportOptions>, written?: Arrangement) {
    const arr = written && performed(written);
    const changed = !!arr && arr !== this.arr;
    const looping = this.playing && this.boundary().loop !== null;
    const moves = changed && arr.moves !== this.arr.moves;
    const before = this.arr.clips, wasFrozen = this.arr.frozen ?? [];
    if (arr) this.arr = arr;
    if (opts.mix) this.setMix(opts.mix);
    if (!this.opts) { if (opts.desk && opts.bpm !== undefined) this.opts = opts as TransportOptions; return; }
    const was = this.tempo, desk = opts.desk && opts.desk !== this.opts.desk ? opts.desk : null, lanes = (desk && desk.lanes !== this.opts.desk?.lanes) || moves;
    this.opts = { ...this.opts, ...opts };
    const tempoChanged = !this.tempo.same(was);
    if (this.player) { this.player.patches = this.arr.patches ?? {}; if (moves) this.player.setMoves(this.arr.moves); }
    if (desk) this.player?.desk.apply(desk);
    if (!this.playing || !this.ctx) { if (lanes) this.rest(); return; }
    if (tempoChanged) {
      // The new tempo starts where nothing has been scheduled yet. Recordings keep their own speed, so
      // from there on they sound at other places of the song and have to be started again.
      const time = this.timeOf(this.cursor);
      this.anchor(this.cursor, time);
      this.player!.dropClips(new Set(), time);
      this.chaseClips(this.cursor, time);
    }
    const loaded = !changed ? null : Promise.all([this.preloadNotes(this.arr.notes, this.arr.patches), prepareLibrary(arr, this.tempo, this.ctx, this, { longer: releaseLines(this.opts.desk?.lanes) }).then((r) => { if (r.missing.length && this.arr === arr && this.playing) this.onmissing?.(r.missing); }), loadPatches(Object.values(this.arr.patches ?? {}), this.ctx), prepareNotes(this.arr.patches ?? {}, this.arr.notes, this.cursor, 0, this.ctx.sampleRate)]);
    const frozen = this.arr.frozen ?? [], thawed = wasFrozen.filter((id) => !frozen.includes(id));
    for (const id of frozen) if (!wasFrozen.includes(id)) this.freezing.add(id);
    for (const id of thawed) this.freezing.delete(id);
    if (this.arr.clips !== before) this.refitClips();
    if (loaded && thawed.length) this.rejoin(thawed, loaded);
    if (lanes) this.refitLines();
    this.relead();
    this.refit(looping);
  }

  /** Channels whose notes still sound while the recording that takes their place is being loaded. */
  private freezing = new Set<string>();
  /** Channels that play their notes again: pick up those that are held now, and those the scheduler has passed already. */
  private rejoin(thawed: readonly string[], loaded: Promise<unknown>) {
    const until = this.cursor, anchor = this.anchors[this.anchors.length - 1], { session } = this;
    void loaded.then(() => {
      // A jump or a new round of the loop has picked them up by itself.
      if (!this.playing || session !== this.session || anchor !== this.anchors[this.anchors.length - 1]) return;
      this.again(new Set(thawed.filter((id) => !this.arr.frozen?.includes(id))), until, this.ctx!.currentTime + 0.01);
    }, () => { /* sounds that cannot be loaded are reported when playback starts */ });
  }

  /** Start the notes of some channels that sound at `time`, and those the scheduler has passed already on its way to `until`. */
  private again(ids: ReadonlySet<string>, until: number, time: number) {
    const tick = this.tickAt(time), { end } = this.boundary(), { tempo } = this;
    this.chaseNotes(Math.min(tick, until), time, ids);
    for (const n of this.arr.notes) if (n.tick >= tick && n.tick < until && ids.has(n.channel)) this.player!.perform(n, this.timeOf(n.tick), { seconds: tempo.between(n.tick, Math.min(n.tick + n.dur, end)), humanize: this.opts.humanize, earliest: time });
  }
  /** A line or a hand has taken a knob that moves notes while they sound. Those that began before do not follow it, so they are taken up again from where they are. */
  private relead() {
    const ids = this.player?.desk.joined();
    if (!ids?.size || !this.playing || !this.ctx) return;
    const time = this.ctx.currentTime + 0.01;
    this.player!.silenceChannels(ids, time, true);
    this.again(ids, this.cursor, time);
  }

  /** After an edit of the recordings: restart what is sounding differently now, and start what should be sounding. */
  private refitClips() {
    const arr = this.arr, clips = arr.clips ?? [];
    this.player!.dropClips(new Set(clips));
    const join = () => {
      if (!this.playing || this.arr !== arr) return;
      const time = this.ctx!.currentTime + 0.01, tick = this.tickAt(time), going = this.player!.playing();
      this.player!.silenceChannels(this.freezing, time);
      this.freezing.clear();
      this.chaseClips(tick, time, going);
      // What starts between here and the cursor has been passed by the scheduler already.
      if (tick < this.cursor) this.scheduleClips(tick, this.cursor, time, this.boundary().end, going);
    };
    void loadShapes(clips, this.ctx!.sampleRate).then(join);
  }

  /** After an edit of the automation: follow the new lines from here. */
  private refitLines() {
    const now = this.ctx!.currentTime + 0.005, tick = this.tickAt(now), player = this.player!;
    player.prime(Math.min(tick, this.cursor), now);
    if (tick < this.cursor) player.automate(tick, this.cursor, (t) => this.timeOf(t));
  }

  /** After an edit: the end may have moved past the playhead, or to behind it. */
  private refit(wasLooping: boolean) {
    if (this.last <= 0) { this.stop(); this.restTick = 0; return; }
    // The end was already on its way. Look again: the song may be longer now, or looping.
    this.endAt = Infinity;
    // Playing on past a loop is allowed, but music that was inside the loop must not fall out of it.
    const loop = wasLooping ? this.loop() : this.boundary().loop;
    const end = loop ? loop.end : this.last;
    if (this.cursor <= end) return;
    const at = this.timeOf(end);
    if (at <= this.ctx!.currentTime + 0.02) {
      if (loop) this.jump(loop.start);
      return;
    }
    // The new end has not been heard yet: take back what was scheduled after it and turn there.
    this.player!.cancelFrom(at);
    this.cursor = end;
    if (loop) this.wrap(loop.start, at);
  }

  /** Continue from the start of the loop at `time`. */
  private wrap(start: number, time: number) {
    this.anchor(start, time);
    this.cursor = start;
    this.player!.prime(start, time);
    this.chase(start, Math.max(time, this.ctx!.currentTime));
  }

  /** Stop, leaving the playhead where it was heard. */
  stop() {
    this.session++;
    this.restTick = this.playing ? Math.min(this.tick, this.last) : this.restTick;
    this.playing = false;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    cancelAnimationFrame(this.raf);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibility);
      document.removeEventListener('pointerdown', this.onContextState, true);
      document.removeEventListener('pointerup', this.onContextState, true);
    }
    this.player?.silence();
    this.rest();
    this.emit(null);
  }

  private onVisibility = () => {
    this.lookahead = document.hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD_VISIBLE;
    if (!document.hidden) this.onContextState();
    this.schedule();
  };

  /**
   * Start playback from a tick. Resolves with `started: false` if stop() was called while sounds
   * were loading, so a Stop pressed during "Loading sounds" is always honoured.
   */
  async start(written: Arrangement, opts: TransportOptions, from = this.restTick): Promise<LoadResult & { started: boolean; missing?: string[]; /** Recorded instruments of which something did not load. They are counted in `failed` too. */ instruments?: string[] }> {
    const arr = performed(written);
    if (this.playing) this.stop();
    const session = ++this.session;
    const ctx = this.ensure();
    this.opts = opts;
    this.arr = arr;
    this.freezing.clear();
    if (this.last <= 0) return { started: false, failed: 0 };
    this.player!.prune(opts.mix);
    this.player!.patches = arr.patches ?? {};
    this.player!.setMoves(arr.moves);
    // The levels go first: the desk connects an effect only to a channel it knows.
    this.setMix(opts.mix);
    if (opts.desk) this.player!.desk.apply(opts.desk);
    this.player!.desk.joined();
    this.restTick = from;
    const [library, notes, clips, patches] = await Promise.all([
      prepareLibrary(arr, this.tempo, ctx, this, { longer: releaseLines(opts.desk?.lanes), onProgress: (done, of) => { if (session === this.session) this.onloading?.(done / of); } }),
      this.preloadNotes(arr.notes, arr.patches), loadShapes(arr.clips ?? [], ctx.sampleRate), loadPatches(Object.values(arr.patches ?? {}), ctx), prepareNotes(arr.patches ?? {}, arr.notes, from, STEP_TICKS * 32, ctx.sampleRate),
      // An effect that cannot be loaded is reported by the desk; the song plays without it.
      this.player!.desk.prepare().catch(() => {}), this.resumeOrGiveUp(),
    ]);
    const loaded = { failed: notes.failed + patches.filter(isOfApp).length + library.missing.length, missing: [...new Set([...clips, ...patches])], instruments: library.missing };
    if (session !== this.session) return { started: false, ...loaded };
    if ((ctx.state as string) !== 'running') throw new Error('The audio device is not available');

    // An instrument that was chosen meanwhile has its own sounds to wait for.
    for (let got = arr; got !== this.arr && session === this.session;) {
      got = this.arr;
      const [more] = await Promise.all([prepareLibrary(got, this.tempo, ctx, this, { longer: releaseLines(this.opts.desk?.lanes) }), this.preloadNotes(got.notes, got.patches), loadPatches(Object.values(got.patches ?? {}), ctx)]);
      const late = more.missing.filter((id) => !loaded.instruments.includes(id));
      loaded.instruments = [...loaded.instruments, ...late];
      loaded.failed += late.length;
    }
    if (session !== this.session) return { started: false, ...loaded };
    // Settings, the song and the playhead may all have changed while the sounds were loading.
    const loop = this.loop();
    const end = loop ? loop.end : this.last;
    if (end <= 0) return { started: false, ...loaded };
    const at = this.restTick;
    const tick = at >= end || at < 0 ? loop?.start ?? 0 : at;
    this.restTick = tick;
    let t0 = ctx.currentTime + START_DELAY;
    const { countIn } = this.opts;
    if (countIn) {
      const count = countInOf(this.arr.metres, tick), spt = this.tempo.spt(tick);
      for (const c of count.clicks) this.click(t0 + c.at * spt, c.level);
      t0 += count.ticks * spt;
    }
    this.trail = [];
    this.anchorAt(tick, t0);
    this.countInEnd = countIn ? t0 : 0;
    this.countInSpt = this.tempo.spt(tick);
    this.player!.prime(tick, Math.max(ctx.currentTime, t0 - 0.01));
    this.playing = true;
    this.lookahead = document.hidden ? LOOKAHEAD_HIDDEN : LOOKAHEAD_VISIBLE;
    document.addEventListener('visibilitychange', this.onVisibility);
    // iOS may only hand the audio back after a touch, and that counts when the finger is lifted.
    document.addEventListener('pointerdown', this.onContextState, true);
    document.addEventListener('pointerup', this.onContextState, true);
    this.timer = window.setInterval(this.schedule, 25);
    this.chase(tick, t0);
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

  /** resume() never settles on some systems while another app holds the audio, so do not wait for ever. */
  private resumeOrGiveUp() {
    if (this.ctx!.state === 'running') return Promise.resolve();
    return Promise.race([this.resume(), new Promise<void>((r) => { setTimeout(r, RESUME_TIMEOUT_MS); })]);
  }

  /** Reached the end of the song: go back to the start, ready to play again. */
  private finish() {
    this.stop();
    this.restTick = 0;
    this.publish(true);
  }

  /** Start notes that began before `tick` and are still held there, from the middle. */
  private chase(tick: number, time: number) {
    if (tick <= 0) return;
    this.chaseClips(tick, time);
    this.chaseNotes(tick, time);
  }
  /** `since` leaves out what began before it. */
  private chaseNotes(tick: number, time: number, only?: ReadonlySet<string>, since = 0) {
    const { notes } = this.arr, { tempo } = this, { end } = this.boundary();
    for (let i = 0; i < notes.length && notes[i].tick < tick; i++) {
      const n = notes[i];
      if (n.tick < since || n.instrument === 'drums' || (only && !only.has(n.channel))) continue;
      const left = tempo.between(tick, Math.min(n.tick + n.dur, end));
      if (left < MIN_CHASE) continue;
      this.player!.perform(n, time, { seconds: left, humanize: false, earliest: time, offset: tempo.between(n.tick, tick) });
    }
  }

  /** Start recordings that began before `tick` and go on past it, from the middle. */
  private chaseClips(tick: number, time: number, going?: ReadonlySet<AudioClip>) {
    const { end } = this.boundary(), { tempo } = this;
    for (const c of this.arr.clips ?? []) {
      if (c.start >= tick) break;
      const into = tempo.between(c.start, tick);
      if (into < c.length - 0.003 && !going?.has(c)) this.startClip(c, time, into, tempo.between(tick, end));
    }
  }
  private scheduleClips(from: number, to: number, now: number, end: number, going?: ReadonlySet<AudioClip>) {
    for (const c of this.arr.clips ?? []) {
      if (c.start >= to) break;
      if (c.start < from || going?.has(c)) continue;
      const at = this.timeOf(c.start), late = Math.max(0, now - at);
      this.startClip(c, at + late, late, this.tempo.between(c.start, end) - late);
    }
  }
  private startClip(c: AudioClip, time: number, into: number, seconds: number) {
    const buffer = readySound(c, this.ctx!.sampleRate);
    if (buffer) this.player!.clip(c, buffer, time, into, seconds);
  }

  private schedule = () => {
    if (!this.playing || !this.ctx || !this.player) return;
    if (this.endAt < Infinity) {
      // With the page hidden there are no animation frames, so the end has to be noticed here.
      if (this.heardTime() >= this.endAt) this.finish();
      return;
    }
    const now = this.ctx.currentTime;
    // The page was frozen for a while. Joining in at the right place beats a burst of late notes.
    if (this.timeOf(this.cursor) < now - STALL) this.catchUp(now);
    const horizon = now + this.lookahead;
    for (let guard = 0; guard < 64; guard++) {
      const { loop, end } = this.boundary();
      const a = this.anchors[this.anchors.length - 1];
      const to = Math.min(end, a.tempo.after(a.tick, horizon - a.time));
      if (to > this.cursor) { this.scheduleRange(this.cursor, to, now, end); this.cursor = to; }
      if (this.cursor < end) break;
      const time = this.timeOf(Math.max(end, this.cursor));
      if (!loop) { this.endAt = time; break; }
      this.wrap(loop.start, time);
    }
    // Anchors that can no longer be heard are not needed.
    const heard = this.heardTime();
    while (this.anchors.length > 1 && this.anchors[1].time < heard - 1) this.anchors.shift();
  };

  /** Move the cursor to where the music should be by now, going round the loop as often as needed. */
  private catchUp(now: number) {
    const { loop, end } = this.boundary(), was = this.cursor;
    let tick = this.tempo.after(this.cursor, now - this.timeOf(this.cursor));
    const round = tick >= end;
    if (round) {
      if (!loop) { this.cursor = end; return; }
      tick = loop.start + ((tick - end) % (loop.end - loop.start));
    }
    this.anchor(tick, now);
    this.cursor = tick;
    this.player!.prime(tick, now);
    if (round) { this.player!.dropClips(new Set()); this.chase(tick, now); return; }
    // What had been started goes on sounding while the page is held up. Started again, it would be heard twice.
    this.chaseClips(tick, now, this.player!.playing());
    this.chaseNotes(tick, now, undefined, was);
  }

  private scheduleRange(from: number, to: number, now: number, end: number) {
    const { notes, metres } = this.arr;
    const { humanize, metronome } = this.opts;
    const { tempo } = this;
    this.player!.automate(from, to, (t) => this.timeOf(t));
    this.scheduleClips(from, to, now, end);
    for (let i = firstAt(notes, from); i < notes.length && notes[i].tick < to; i++) {
      const n = notes[i];
      // A note held past the end of the loop stops there: the next round starts it again if it should sound.
      this.player!.perform(n, this.timeOf(n.tick), { seconds: tempo.between(n.tick, Math.min(n.tick + n.dur, end)), humanize, earliest: now });
    }
    if (!metronome) return;
    let seg = segmentAt(this.arr, from);
    while (seg && seg.start < to) {
      const { start, length } = seg;
      for (const c of clicksIn(metreAt(metres, start).ts, from - start, Math.min(length, to - start))) this.click(Math.max(now, this.timeOf(start + c.at)), c.level);
      seg = this.arr.segments[this.arr.segments.indexOf(seg) + 1];
    }
    // After the last section there may still be recordings, and bars to record into.
    const { segments } = this.arr, tail = segments.length ? segments[segments.length - 1].start + segments[segments.length - 1].length : 0;
    for (const c of clicksIn(metreAt(metres, tail).ts, from - tail, to - tail)) this.click(Math.max(now, this.timeOf(tail + c.at)), c.level);
  }

  private publish(force = false) {
    let next: Position | null = null;
    if (this.playing && this.ctx) {
      const left = this.countInEnd - this.heardTime();
      if (left > 0) {
        const { ts, ticks } = countInOf(this.arr.metres, this.restTick);
        const at = Math.max(0, ticks - left / this.countInSpt) % barTicks(ts);
        next = { sectionIndex: -1, chordIndex: -1, pass: 0, bar: 0, beat: Math.floor(at / pulseTicks(ts)), step: 0, countIn: true };
      } else {
        const tick = this.tick;
        const seg = segmentAt(this.arr, tick);
        if (seg) {
          const local = tick - seg.start, { ts } = metreAt(this.arr.metres, seg.start);
          const chord = chordSpanAt(this.arr, tick);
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
