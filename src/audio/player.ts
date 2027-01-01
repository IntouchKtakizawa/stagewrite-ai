// The mixing desk and the band of voices on it. The engine owns one for live playback and audio
// export makes one on an offline context, so both share every level, limit and habit.
import type { PerformedNote } from './performance/types';
import { infoOf } from './library/catalogue';
import type { Click } from '../music/metre';
import { startClick, startDrum, startNote, type NoteSpec, type Voice } from './voices';
import type { DrumVoice } from './presets';
import { Desk, type Level } from './desk';
import type { ChannelMix } from './master';
import type { DeskSpec } from './mix';
import { startClip } from './clips/play';
import type { LongSound } from './clips/long';
import type { AudioClip, Patch } from '../state/daw';
import { startPatch, type PatchNote } from './instruments';
import { BEND_RANGE, type ControlLine, type Moves } from './controls';
import { leadVoice, Performer } from './perform';

export { buildMaster, MASTER_LATENCY, type ChannelMix } from './master';

interface Live { voice: Voice; channel: string; /** A note of the song, and not one that is played by hand. */ written?: boolean; tag: DrumVoice | 'crash' | null }
interface LiveClip { voice: Voice; clip: AudioClip }

/** Repeatable randomness, so exporting the same song twice gives the same file. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Player {
  readonly ctx: BaseAudioContext;
  readonly desk: Desk;
  readonly out: AudioNode;
  /** Sounds of tracks that do not use a built-in instrument. */
  patches: Readonly<Record<string, Patch>> = {};
  /** Pedals and wheels of the song, by channel, and how far each channel bends. */
  private lines: Readonly<Record<string, readonly ControlLine[]>> = {};
  private performers = new Map<string, Performer>();
  private mix: Record<string, ChannelMix> = {};
  private live = new Set<Live>();
  private clips = new Set<LiveClip>();
  private maxVoices: number;
  private random: () => number;
  /** Recordings that it may use, when that is not for this device to say. */
  private tier: 1 | 2 | 3 | undefined;

  constructor(ctx: BaseAudioContext, opts: { maxVoices: number; random?: () => number; tier?: 1 | 2 | 3; desk?: DeskSpec; mix?: Record<string, ChannelMix> }) {
    this.ctx = ctx;
    this.maxVoices = opts.maxVoices;
    this.tier = opts.tier;
    this.random = opts.random ?? Math.random;
    this.mix = opts.mix ?? {};
    this.desk = new Desk(ctx, opts.desk, this.mix);
    this.out = this.desk.out;
  }

  setMix(mix: Record<string, ChannelMix>) { this.mix = { ...this.mix, ...mix }; this.desk.setMix(mix); }
  /** Forget channels of deleted tracks. Call while nothing is sounding. */
  prune(keep: Record<string, ChannelMix>) {
    this.desk.prune(keep);
    this.mix = { ...keep };
    for (const [id, p] of this.performers) if (!(id in keep)) { p.dispose(); this.performers.delete(id); }
  }

  // ---------- pedals and wheels ----------

  /** What moves a channel. Made when it is first needed: a channel without wheels has nothing in its path. */
  performer(channel: string, range?: number): Performer {
    let p = this.performers.get(channel);
    if (!p) this.performers.set(channel, p = new Performer(this.ctx));
    if (range !== undefined) p.setRange(range);
    return p;
  }
  setMoves(moves?: Moves) {
    // One that has nothing to follow any more is told so once, and then rests.
    const gone = Object.keys(this.lines).filter((id) => !moves?.controls[id]);
    this.lines = moves?.controls ?? {};
    for (const id of Object.keys(this.lines)) this.performer(id, moves!.bends[id] ?? BEND_RANGE);
    for (const id of gone) this.performers.get(id)?.prime([], 0, this.ctx.currentTime);
  }
  /** Put everything that lines move where it is at `tick`, from `time` on. */
  prime(tick: number, time: number) {
    this.desk.prime(tick, time);
    for (const id of Object.keys(this.lines)) this.performers.get(id)?.prime(this.lines[id], tick, time);
  }
  /** Follow all lines from one place to the next. Stretches must be given in order and without gaps. */
  automate(from: number, to: number, timeOf: (tick: number) => number) {
    this.desk.automate(from, to, timeOf);
    for (const id of Object.keys(this.lines)) this.performers.get(id)?.follow(this.lines[id], from, to, timeOf);
  }
  level(id: string): Level { return this.desk.level(id); }

  private add(voice: Voice | null, channel: string, tag: Live['tag'] = null, written = false): Voice | null {
    if (!voice) return null;
    const entry: Live = { voice, channel, tag, written };
    this.live.add(entry);
    voice.onended = () => { this.live.delete(entry); };
    const lead = this.performers.get(channel);
    if (lead) leadVoice(lead, voice);
    return voice;
  }

  /** Make room at `time`: voices nobody hears go first, then the ones that have sounded longest. */
  private makeRoom(time: number) {
    if (this.live.size < this.maxVoices) return;
    const now = this.ctx.currentTime;
    let count = 0;
    let victim: Live | null = null, best = Infinity;
    for (const l of this.live) {
      const { start, end } = l.voice;
      if (end < now) { this.live.delete(l); continue; }
      if (start > time || end <= time + 0.03) continue;
      count++;
      // Low bass notes and drums carry the song, so they are taken last.
      const score = start + (this.mix[l.channel]?.gain === 0 ? -1e6 : 0) + (l.tag || l.channel === 'bass' || this.isKit(l.channel) ? 1e6 : 0);
      if (score < best) { best = score; victim = l; }
    }
    if (count >= this.maxVoices) victim?.voice.stop(time);
  }

  private isKit(channel: string): boolean { const p = this.patches[channel]; return channel === 'drums' || (p?.type === 'samples' && infoOf(p.set)?.family === 'drums'); }

  /** Null when the instrument's sample has not loaded. */
  note(n: NoteSpec, channel: string): Voice | null {
    this.makeRoom(n.time);
    const p = this.performers.get(channel), dest = this.desk.voices(channel);
    return this.add(startNote(this.ctx, p?.into(dest) ?? dest, n), channel);
  }

  /** Play a note of a patch. More than one voice may answer: an instrument can have layers. */
  patchNote(patch: Patch, n: PatchNote, channel: string, /** Where the note begins in the song, when it is one of its notes. */ tick?: number): Voice[] {
    this.makeRoom(n.time);
    const p = this.performers.get(channel), dest = this.desk.stereo(channel), lines = this.desk.played(channel, patch, tick);
    const voices = startPatch(this.ctx, p?.into(dest) ?? dest, lines?.patch ?? patch, p || lines ? { ...n, ...(p && { slack: p.slack }), ...(lines && { led: lines.led }) } : n);
    for (const v of voices) this.add(v, channel, null, tick !== undefined);
    return voices;
  }

  drum(voice: DrumVoice | 'crash', time: number, vel: number) {
    this.makeRoom(time);
    // Closing the hi-hat silences an open one.
    if (voice === 'hat') for (const l of this.live) if (l.tag === 'open' && l.voice.start < time) l.voice.stop(time, 0.04);
    this.add(startDrum(this.ctx, this.desk.voices('drums'), voice, time, vel, this.random()), 'drums', voice);
  }

  click(time: number, level: Click) {
    this.add(startClick(this.ctx, this.desk.voices('click'), time, level), 'click');
  }

  /**
   * Play a note of an arrangement at `time`. Written notes stay exactly where they were put; with
   * `humanize`, the band is loosened up a little.
   */
  perform(n: PerformedNote, time: number, o: { seconds: number; humanize: boolean; earliest: number; offset?: number }) {
    const patch = this.patches[n.channel], { play } = n;
    if (play?.noise && o.offset) return;
    const band = !play && o.humanize && !o.offset && (n.channel === 'chords' || n.channel === 'bass' || n.channel === 'drums');
    // A note that is performed says itself when it falls. Joined half way, it is already where it is.
    const t = Math.max(o.earliest, time + (o.offset ? 0 : play ? play.shift : n.delay ?? 0) + (band ? (this.random() - 0.5) * 0.014 : 0));
    const vel = band ? n.vel * (0.85 + this.random() * 0.15) : n.vel;
    if (patch) this.patchNote(patch, { pitch: n.pitch, time: t, dur: o.seconds, vel, offset: o.offset, tune: n.tune, pan: n.pan, ...(play && { play }), ...(this.tier && { tier: this.tier }) }, n.channel, n.tick);
    else if (n.instrument === 'drums') this.drum(n.drum!, t, vel);
    else this.note({ instrument: n.instrument, pitch: n.pitch, time: t, dur: o.seconds, vel, offset: o.offset }, n.channel);
  }

  /**
   * Play a recording from `into` seconds after its beginning, for at most `seconds`. Recordings are
   * the song itself, so they do not count towards the voices and are never cut to make room.
   */
  clip(clip: AudioClip, buffer: AudioBuffer | LongSound, time: number, into: number, seconds: number) {
    const voice = startClip(this.ctx, this.desk.stereo(clip.trackId), clip, buffer, time, into, seconds);
    if (!voice) return;
    const entry = { voice, clip };
    this.clips.add(entry);
    voice.onended = () => { this.clips.delete(entry); };
  }

  /** Stop recordings that are no longer in the song as they were when they started. */
  dropClips(keep: ReadonlySet<AudioClip>, at = this.ctx.currentTime) {
    for (const c of this.clips) if (!keep.has(c.clip)) { c.voice.stop(at, 0.01); this.clips.delete(c); }
  }
  /** Recordings that sound now or are about to. */
  playing(): Set<AudioClip> { return new Set([...this.clips].map((c) => c.clip)); }

  /** Fade everything out from `at`, including notes that have not started yet. */
  silence(at = this.ctx.currentTime, fade = 0.03) {
    for (const l of this.live) l.voice.stop(at, fade);
    this.live.clear();
    for (const c of this.clips) c.voice.stop(at, fade);
    this.clips.clear();
  }

  /** Stop the notes of some channels, also those that have not started yet. `written` leaves what is played by hand alone. */
  silenceChannels(ids: ReadonlySet<string>, at: number, written = false) {
    for (const l of this.live) if (ids.has(l.channel) && (l.written || !written)) { l.voice.stop(at, 0.01); this.live.delete(l); }
  }

  /** Cancel notes due at or after `time`, leaving what already sounds alone. */
  cancelFrom(time: number) {
    for (const l of this.live) if (l.voice.start >= time - 0.0005) { l.voice.stop(Math.max(this.ctx.currentTime, 0), 0.005); this.live.delete(l); }
    for (const c of this.clips) if (c.voice.start >= time - 0.0005) { c.voice.stop(Math.max(this.ctx.currentTime, 0), 0.005); this.clips.delete(c); }
  }

  get voiceCount() { return this.live.size; }
}
