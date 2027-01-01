// One note of a recorded instrument: one or two layers of it, what bends and shakes it, its end, and the sound of
// letting go. Everything is worked out from times that are given, never from the order of the calls.
import type { SamplesPatch } from '../../state/daw';
import { fillParams } from '../fx/types';
import { CENTRE_HZ, EDGE, Ties } from '../instruments/voice';
import type { PatchNote } from '../instruments/types';
import type { NotePlay } from '../performance/types';
import { liveTier } from '../quality';
import type { Voice } from '../voices';
import { infoOf } from './catalogue';
import { askFor, fetchLate, LIFT_SECONDS, loadZones, ringOf, soundFor, zonesOf, type Sound } from './load';
import { LIBRARY_PARAMS } from './params';
import { resonanceFor } from './resonance';
import { pick, placeIn, speedOf, type Ask, type Pick } from './select';
import type { LibraryInfo, LibraryZone } from './types';

const db = (x: number) => 10 ** (x / 20);
/** How loud a note is against one with full strength. */
export const touchGain = (vel: number, sense: number, dynamics = 1) => Math.max(0.0001, Math.min(1, vel)) ** ((sense * dynamics) / 20);
const TAU = 7;
/** Seconds in which a note gives way to another on its string, or on its key. */
const YIELD = 0.018, AGAIN = 0.07;
/** Points for each second of a bend. */
const CURVE_HZ = 50;

interface Found extends Sound { pick: Pick; /** How much faster than it was recorded it sounds, whoever made it so. */ real: number }
/** Recordings of a note that are ready, for so many seconds. One that is missing is replaced by the nearest that is there, and asked for. */
function ready(info: LibraryInfo, list: readonly LibraryZone[], ask: Ask, rate: number, tune: number | undefined, seconds: number, live: boolean): Found[] {
  const find = (p: Pick): Found | null => { const real = speedOf(p.zone, ask.pitch, tune), s = soundFor(info.id, p.zone, rate, real, seconds, live); return s && { ...s, pick: p, real }; };
  const wanted = pick(list, ask), here = wanted.flatMap((p) => { const s = find(p); if (!s) fetchLate(info.id, p.zone.file, rate); return s ?? []; });
  if (here.length === wanted.length && here.length) return here;
  if (here.length) return [{ ...here[0], pick: { ...here[0].pick, gain: 1 } }];
  if (ask.art === 'release' || ask.art === 'fret' || ask.art === 'slide' || ask.art === 'pedal-down' || ask.art === 'pedal-up') return [];
  const near = list.filter((z) => (z.art ?? 'sustain') === (wanted[0]?.zone.art ?? 'sustain')).sort((a, b) => Math.abs(a.root - ask.pitch) - Math.abs(b.root - ask.pitch));
  for (const zone of near) { if (Math.abs(zone.root - ask.pitch) > 7) break; const s = find({ zone, gain: 1 }); if (s) return [s]; }
  return [];
}

/** Semitones away from the pitch of the note, `t` seconds after it began: how it is reached, and its bends. */
export function bentAt(play: NotePlay | undefined, pitch: number, t: number): number {
  let out = 0;
  const from = play?.from;
  if (from && from.glide > 0 && t < from.glide) { const x = t / from.glide; out += (from.pitch - pitch) * (1 - x * x * (3 - 2 * x)); }
  const bend = play?.bend;
  if (bend?.length) {
    let i = 0;
    while (i < bend.length && bend[i][0] <= t) i++;
    if (!i) out += bend[0][1]; else if (i === bend.length) out += bend[i - 1][1];
    else { const [t0, a] = bend[i - 1], [t1, b] = bend[i], x = (t - t0) / Math.max(1e-6, t1 - t0); out += a + (b - a) * x * x * (3 - 2 * x); }
  }
  return out;
}
/** When the pitch has come to rest, in seconds after the start. */
const restsAt = (play: NotePlay | undefined) => Math.max(play?.from?.glide ?? 0, play?.bend?.at(-1)?.[0] ?? 0);
const swellAt = (swell: NonNullable<NotePlay['swell']>, x: number) => {
  let i = 0;
  while (i < swell.length && swell[i][0] <= x) i++;
  if (!i) return swell[0][1];
  if (i === swell.length) return swell[i - 1][1];
  const [a, u] = swell[i - 1], [b, v] = swell[i];
  return u + ((v - u) * (x - a)) / Math.max(1e-6, b - a);
};

interface Entry { voice: LibraryVoice; pitch: number; group: number}
/** By the node a channel plays into, as in instruments/voice.ts. */
const channels = new WeakMap<AudioNode, Entry[]>();

class LibraryVoice implements Voice {
  start: number; end: number;
  onended: (() => void) | null = null;
  bends: Voice['bends'];
  sources: AudioBufferSourceNode[] = [];
  out: GainNode;
  /** Stands at 1 until a fade has to be quicker than it was begun. */
  private hurry: GainNode;
  private hurried = false;
  /** Level that `out` stands at. */
  level: number;
  onrelease: ((at: number) => void) | null = null;
  private going = 0;
  private done: () => void;
  /** The way down it is on, or will be: levels as shares of `level`, with straight lines between them. */
  down: [at: number, share: number][] = [];
  constructor(out: GainNode, hurry: GainNode, level: number, start: number, end: number, done: () => void) { this.out = out; this.hurry = hurry; this.level = level; this.start = start; this.end = end; this.done = done; }
  add(s: AudioBufferSourceNode) {
    this.sources.push(s);
    this.going++;
    s.onended = () => { if (--this.going) return; this.done(); this.onended?.(); };
  }
  stop(at: number, fade = 0.03) {
    const now = this.out.context.currentTime, t = Math.max(at, now), { down } = this, begun = down[0]?.[0] < now;
    if (t + fade >= this.end || this.hurried) return;
    this.end = t + fade;
    if (begun) {
      // A fade that is being heard cannot be drawn anew: Chrome lets one sample through at full level. So another goes on top of it.
      this.hurried = true;
      this.hurry.gain.setValueAtTime(1, t);
      this.hurry.gain.linearRampToValueAtTime(0, t + fade);
    } else {
      // Silenced twice ahead of time, the second goes on from where the first will have brought it. Jumping back up would click.
      const i = down.findIndex((d) => d[0] > t), [t0, a] = down[i - 1] ?? [t, 1], [t1, z] = down[i] ?? [t, a];
      this.down = [...down.filter((d) => d[0] < t), [t, i > 0 ? a + ((z - a) * (t - t0)) / (t1 - t0) : 1], [t + fade, 0]];
      const { gain } = this.out;
      gain.cancelScheduledValues(0);
      this.down.forEach(([at, share], k) => { if (k) gain.linearRampToValueAtTime(this.level * share, at); else gain.setValueAtTime(this.level * share, at); });
    }
    for (const s of this.sources) try { s.stop(t + fade + 0.005); } catch { /* already finished */ }
  }
  release(at: number) { this.onrelease?.(at); }
}

/** Notes that cannot sound together: on one string, on one key, or of pads that silence each other. One that was called off before it began is no longer among them. */
function admit(dest: AudioNode, voice: LibraryVoice, pitch: number, info: LibraryInfo, group: number, slur: boolean) {
  const t = voice.start, all = (channels.get(dest) ?? []).filter((e) => e.voice.end > t - 0.5 && e.voice.end > e.voice.start);
  channels.set(dest, all);
  for (const e of all) {
    const own = group > 0 && e.group === group, key = !own && e.pitch === pitch && info.family !== 'drums' && info.family !== 'percussion';
    if (!own && !key) continue;
    if (e.voice.start <= t) e.voice.stop(t, info.family === 'drums' ? 0.02 : own ? (slur ? Math.max(0.03, info.sound.legato?.[1] ?? 0.04) : YIELD) : AGAIN);
    // Planned already, but heard later: it is this one that gives way.
    else voice.stop(e.voice.start, YIELD);
  }
  const now = all.filter((e) => e.voice.start <= t && e.voice.end > t).sort((a, b) => a.voice.start - b.voice.start);
  for (let i = 0; i <= now.length - info.sound.voices; i++) now[i].voice.stop(t, 0.03);
  all.push({ voice, pitch, group });
}

/** Empty when nothing of it is ready. */
export function startLibrary(ctx: BaseAudioContext, dest: AudioNode, patch: SamplesPatch, n: PatchNote): Voice[] {
  const info = infoOf(patch.set), list = zonesOf(patch.set);
  // Its list was not loaded when playback began. The notes after this one will have it.
  if (info && !list) void loadZones(info.id);
  if (!info || !list || !(n.vel > 0)) return [];
  const { sound } = info, p = fillParams(LIBRARY_PARAMS, patch.params), play = n.play, offset = n.offset ?? 0, rate = ctx.sampleRate;
  // A source that begins between two samples is interpolated from there on, which dulls it.
  const onFrame = (t: number) => Math.round(t * rate) / rate, start = onFrame(n.time);
  const tier = n.tier ?? liveTier(), noise = play?.noise, live = n.tier === undefined;
  const ask = askFor(info, n, tier), heard = offset + n.dur + ringOf(info, n) * (p.release / 100);
  if (noise && p.noise <= 0) return [];
  const found = ready(info, list, ask, rate, n.tune, heard, live);
  if (!found.length) return [];
  const drum = info.family === 'drums';
  const slurred = !!play?.from && !offset, [skip, fadeIn] = sound.legato ?? [0.06, 0.04];
  const ties = new Ties(n.led);

  const out = ctx.createGain(), amp = ctx.createGain(), gate = ctx.createGain(), hurry = ctx.createGain();
  const level = touchGain(n.vel, sound.sense, p.dynamics / 100) * db(sound.level + p.gain) * (noise ? p.noise / 100 : 1);
  out.gain.value = level;
  // The sound of letting go comes in after the note has been closed, and passes the same filters, level and place as the note.
  amp.connect(gate).connect(hurry).connect(out);
  const close = ctx.createGain();
  out.connect(close);
  let head: AudioNode = close;
  for (const [id, type, open] of [['lowpass', 'lowpass', p.lowpass >= 19999], ['highpass', 'highpass', p.highpass <= 20.5]] as const) {
    if (open && !ties.has(id)) continue;
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = -3;
    if (ties.has(id)) { f.frequency.value = CENTRE_HZ; ties.tie(id, 1, f.detune); } else f.frequency.value = Math.min(p[id], rate * 0.45);
    head.connect(f); head = f;
  }
  let last: AudioNode = ties.level(head);
  const pan = Math.min(1, Math.max(-1, p.pan + (play?.pan ?? n.pan ?? 0) + (found[0].pick.zone.pan ?? 0)));
  if (pan) { const s = ctx.createStereoPanner(); s.pan.value = pan; last.connect(s); last = s; }
  last.connect(dest);
  const room = play?.pedal && sound.resonance ? resonanceFor(ctx, dest) : null;
  if (room) { const send = ctx.createGain(); send.gain.value = db(sound.resonance!) * play!.pedal!; last.connect(send).connect(room); }

  // ---------- the recordings ----------
  const sources: { src: AudioBufferSourceNode; speed: number; into: number; length: number; loop: boolean }[] = [];
  const shaky = restsAt(play), vib = play?.vibrato, far = n.slack ?? 1;
  let longest = 0;
  for (const { pick: { zone, gain }, buffer, speed, loop, real } of found) {
    // Seconds of the recording as it was made, and from there those of the buffer: a note starts at the same place of either.
    const skipped = play?.from ? Math.min(skip, (buffer.duration * real) / speed / 3) : 0;
    let into = ((skipped + offset * real) / real) * speed;
    if (loop) { if (into >= loop[1]) into = loop[0] + ((into - loop[0]) % (loop[1] - loop[0])); } else if (into >= buffer.duration - 0.005) continue;
    into = onFrame(into);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    if (loop) { src.loop = true; src.loopStart = loop[0]; src.loopEnd = loop[1]; }
    const g = ctx.createGain();
    g.gain.value = gain * db(zone.gain ?? 0);
    let from: AudioNode = src;
    if (sound.dark) {
      const low = sound.dark * 440 * 2 ** ((n.pitch - 69) / 12), hz = low * (20000 / Math.min(19000, low)) ** placeIn(zone, ask.vel);
      if (hz < Math.min(17000, rate * 0.42)) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = hz; f.Q.value = -3; src.connect(f); from = f; }
    }
    from.connect(g).connect(amp);
    const r = src.playbackRate;
    r.value = speed;
    if (offset < shaky) {
      const steps = Math.max(2, Math.ceil((shaky - offset) * CURVE_HZ));
      r.setValueAtTime(speed * 2 ** (bentAt(play, n.pitch, offset) / 12), start);
      for (let i = 1; i <= steps; i++) { const t = ((shaky - offset) * i) / steps; r.linearRampToValueAtTime(speed * 2 ** (bentAt(play, n.pitch, offset + t) / 12), start + t); }
    } else if (play?.bend?.length) r.value = speed * 2 ** (play.bend.at(-1)![1] / 12);
    const slow = Math.min(1, ...(play?.bend?.map((b) => 2 ** (b[1] / 12)) ?? [1]), play?.from && play.from.glide ? 2 ** (Math.min(0, play.from.pitch - n.pitch) / 12) : 1);
    const length = loop ? 3600 : ((buffer.duration - into) / (speed * slow)) * far * (vib ? 1.01 : 1);
    longest = Math.max(longest, length);
    sources.push({ src, speed, into, length, loop: !!loop });
  }
  if (!sources.length) return [];
  const whole = sources.every((s) => !s.loop) ? longest : 3600;
  const voice = new LibraryVoice(out, hurry, level, start, start + whole, () => { shake?.stop(); leave(); });
  let shake: OscillatorNode | null = null, going = 1;
  /** The way out stays open for as long as anything still goes through it. */
  const leave = () => { if (--going) return; last.disconnect(); ties.untie(); };
  if (vib && vib.cents > 0) {
    shake = ctx.createOscillator();
    shake.frequency.value = vib.hz;
    const depth = ctx.createGain(), full = 2 ** (vib.cents / 1200) - 1, begins = Math.max(0, vib.delay - offset);
    depth.gain.setValueAtTime(offset > vib.delay + 0.35 ? full : 0, start);
    depth.gain.setValueAtTime(offset > vib.delay + 0.35 ? full : 0, start + begins);
    depth.gain.linearRampToValueAtTime(full, start + begins + 0.35);
    shake.connect(depth);
    for (const s of sources) { const by = ctx.createGain(); by.gain.value = s.speed; depth.connect(by).connect(s.src.playbackRate); }
    shake.start(start);
  }

  // ---------- beginning, swelling and end ----------
  const attack = Math.max(slurred ? fadeIn : 0, p.attack), rise = offset > 0 ? Math.max(0.008, attack - offset) : attack;
  const swell = play?.swell?.length ? play.swell : null, at0 = swell ? swellAt(swell, offset / Math.max(0.01, offset + n.dur)) : 1;
  if (rise > 0.0005) { amp.gain.setValueAtTime(0, start); amp.gain.linearRampToValueAtTime(at0, start + rise); } else amp.gain.setValueAtTime(at0, start);
  if (swell) {
    const len = offset + n.dur;
    for (let i = 1, steps = Math.min(64, Math.max(4, Math.ceil(n.dur * 16))); i <= steps; i++) { const t = (n.dur * i) / steps; if (t > rise) amp.gain.linearRampToValueAtTime(swellAt(swell, (offset + t) / len), start + t); }
  }
  for (const s of sources) { s.src.start(start, s.into); s.src.stop(start + Math.min(s.length, 3600)); voice.add(s.src); }

  const free = !!noise || (drum ? sound.rings !== false : sound.rings || n.pitch >= (sound.undamped ?? Infinity)) && play?.art !== 'mute';
  const closing = Math.max(EDGE, (play?.release ?? sound.release * Math.min(1.6, Math.max(0.5, 2 ** ((60 - n.pitch) / 36)))) * (p.release / 100));
  let off = Infinity, after: AudioBufferSourceNode[] = [];
  const lift = (when: number) => {
    const at = onFrame(when);
    for (const s of after) { s.onended = null; try { s.stop(0); } catch { /* not started */ } s.disconnect(); leave(); }
    after = [];
    const loud = play?.lift ?? 1;
    if (sound.releaseLevel === undefined || loud <= 0 || p.noise <= 0 || noise) return;
    // The longer it has sounded, the less is left to be heard when the damper falls.
    const since = at - start + offset, fallen = Math.min(30, since * (3 + Math.max(0, n.pitch - 40) * 0.12));
    for (const { pick: { zone, gain }, buffer, speed } of ready(info, list, { ...ask, art: 'release' }, rate, n.tune, LIFT_SECONDS, live)) {
      const s = ctx.createBufferSource(), g = ctx.createGain();
      s.buffer = buffer;
      s.playbackRate.value = speed;
      g.gain.value = gain * level * loud * (p.noise / 100) * db((zone.gain ?? 0) + sound.releaseLevel - fallen);
      s.connect(g).connect(close);
      going++;
      s.onended = () => { after = after.filter((x) => x !== s); g.disconnect(); leave(); };
      s.start(at);
      after.push(s);
    }
  };
  voice.onrelease = (when) => {
    const t = Math.max(when, start);
    // One that is being silenced already goes on doing so.
    if (free || t >= voice.end || t >= off || (voice.down.length && t >= voice.down[0][0])) return;
    off = t;
    voice.end = Math.min(voice.end, t + closing);
    gate.gain.cancelScheduledValues(0);
    gate.gain.setValueAtTime(1, t);
    gate.gain.setTargetAtTime(0, t, closing / TAU);
    for (const s of voice.sources) try { s.stop(voice.end); } catch { /* already finished */ }
    lift(t);
  };
  // What ends the note early also takes back the sound of letting go that was planned for later.
  const { stop } = voice;
  voice.stop = (t, fade) => { const was = voice.end; stop.call(voice, t, fade); if (voice.end < was && off > Math.max(t, ctx.currentTime)) { for (const s of after) { s.onended = null; try { s.stop(0); } catch { /* not started */ } s.disconnect(); leave(); } after = []; } };
  voice.release(start + n.dur);
  voice.bends = { detunes: [], speeds: sources.map((s) => ({ param: s.src.playbackRate, rate: s.speed })) };
  const choke = found[0].pick.zone.choke, group = choke ?? (sound.mono === 'all' ? 1 : sound.mono === 'string' && play?.string !== undefined ? play.string + 1 : 0);
  if (!noise) admit(dest, voice, n.pitch, info, group, slurred);
  return [voice];
}
