// The synthesiser. Oscillators, filters and envelopes are the browser's own nodes, which are quick and
// the same in playback and export. Strings and struck sounds are written out once per key (pluck.ts and
// modal.ts) and played like recordings. Everything after the source is shared by all engines.
import type { SynthPatch } from '../../../state/daw';
import { fillParams, type ParamDef } from '../../fx/types';
import { midiToHz, type Voice } from '../../voices';
import { noiseFrom } from '../drums';
import { getPreset, type Preset } from '../presets';
import { velocityGain } from '../sampler';
import type { PatchNote } from '../types';
import { admit, glideFrom, CENTRE_HZ, levelAt, makePatchVoice, rise, Ties, type Built, type Shape } from '../voice';
import { MODAL_IDS, renderModal, type ModalParams } from './modal';
import { ENGINE_PARAMS } from './params';
import { PLUCK_IDS, renderPluck, type PluckParams } from './pluck';
import { waveOf } from './waves';

type P = Record<string, number>;

const defsOf = new WeakMap<Preset, ParamDef[]>();
/** The controls of a patch. Their defaults are the values of its preset, so a control that was not touched shows what is heard. */
export function synthParams(patch: SynthPatch): ParamDef[] {
  const preset = getPreset(patch.preset);
  let defs = defsOf.get(preset);
  if (!defs) defsOf.set(preset, (defs = ENGINE_PARAMS[preset.engine].map((d) => (d.id in preset.params ? { ...d, def: preset.params[d.id] } : d))));
  return defs;
}

// ---------- tools ----------

const noises = new Map<number, AudioBuffer>();
/** Two seconds of the same noise for everyone. */
function noiseBuffer(rate: number): AudioBuffer {
  let b = noises.get(rate);
  if (!b) {
    b = new AudioBuffer({ numberOfChannels: 1, length: rate * 2, sampleRate: rate });
    const x = b.getChannelData(0), random = noiseFrom('air');
    for (let i = 0; i < x.length; i++) x[i] = random() * 0.8;
    noises.set(rate, b);
  }
  return b;
}

const drives = new Map<number, Float32Array<ArrayBuffer>>();
function driveCurve(amount: number): Float32Array<ArrayBuffer> {
  const step = Math.round(amount);
  let c = drives.get(step);
  if (!c) {
    const k = 0.6 + (step / 100) ** 2 * 24, top = Math.tanh(k);
    c = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(k * (i / 512 - 1)) / top) as Float32Array<ArrayBuffer>;
    drives.set(step, c);
  }
  return c;
}
/** Passes what is above 0. A mix that is moved past its end stays there instead of turning over. */
const ABOVE_ZERO = new Float32Array([0, 0, 1]);

const LFO_SHAPES: OscillatorType[] = ['sine', 'triangle', 'square', 'sawtooth'];
/** Time constant after which a tone that falls by 60 dB in `seconds` has lost 63%. */
const tauOf = (seconds: number) => Math.max(0.002, seconds) / 6.9078;

/** One note while it is being put together. */
class Note {
  sources: AudioScheduledSourceNode[] = [];
  /** Sources that begin somewhere else than at their start. */
  from = new Map<AudioScheduledSourceNode, number>();
  gates: Built['gates'] = [];
  bends: NonNullable<Built['bends']> = { detunes: [], speeds: [] };
  end = Infinity;
  private lfoOut: GainNode | null = null;
  readonly ctx: BaseAudioContext; readonly p: P; readonly n: PatchNote; readonly offset: number; readonly hz: number;
  /** Cents from the pitch of this note to the one it glides from. */
  readonly slide: number;
  readonly ties: Ties;
  constructor(ctx: BaseAudioContext, p: P, n: PatchNote, slide: number) {
    this.ctx = ctx; this.p = p; this.n = n; this.slide = slide;
    this.offset = n.offset ?? 0;
    this.ties = new Ties(n.led);
    this.hz = midiToHz(n.pitch + p.tune);
  }
  gain(v: number) { const g = this.ctx.createGain(); g.gain.value = v; return g; }
  constant(v: number) { const c = this.ctx.createConstantSource(); c.offset.value = v; this.sources.push(c); return c; }
  osc(wave: number, hz: number, cents = 0, turn = 0) {
    const o = this.ctx.createOscillator();
    o.setPeriodicWave(waveOf(this.ctx, wave, turn));
    o.frequency.value = Math.min(hz, this.ctx.sampleRate * 0.45);
    o.detune.value = cents;
    // Pitch worked out 375 times a second is smooth for a hand that shakes or slides, and takes a third of the work. Only a quick drop needs every sample.
    if (!this.p.pitchEnv) o.detune.automationRate = 'k-rate';
    this.sources.push(o);
    return o;
  }
  /** The slow movement of the note, -1..1. */
  lfo(): GainNode {
    if (!this.lfoOut) {
      const { lfoShape, lfoRate, lfoDelay } = this.p, o = this.ctx.createOscillator(), g = this.gain(1), t = this.n.time;
      o.type = LFO_SHAPES[lfoShape]; o.frequency.value = lfoRate;
      if (lfoDelay > 0.005) {
        const at = Math.min(1, Math.max(0, this.offset - lfoDelay * 0.5) / (lfoDelay * 0.5));
        g.gain.setValueAtTime(at, t);
        if (at < 1) { const wait = Math.max(0, lfoDelay * 0.5 - this.offset); g.gain.setValueAtTime(at, t + wait); g.gain.linearRampToValueAtTime(1, t + wait + lfoDelay * 0.5 * (1 - at)); }
      }
      this.sources.push(o);
      o.connect(g);
      this.lfoOut = g;
    }
    return this.lfoOut;
  }
  /** Let the slow movement reach parameters. `id` is the knob for how far, which a line may move: then `depth` is what one unit of it does. */
  sway(id: string, depth: number, ...to: AudioParam[]) {
    const led = this.ties.has(id), by = led ? 0 : this.p[id] * depth;
    if (!by && !led) return;
    const g = this.gain(by);
    this.ties.tie(id, depth, g.gain);
    this.lfo().connect(g);
    to.forEach((x) => g.connect(x));
  }

  /** Vibrato, glide and pitch sweep for oscillators. */
  bend(detunes: AudioParam[]) {
    const { p, n: { time: t } } = this;
    this.bends.detunes = detunes;
    this.sway('lfoPitch', 100, ...detunes);
    if (this.slide) {
      const c = this.constant(this.slide);
      c.offset.setValueAtTime(this.slide, t);
      c.offset.linearRampToValueAtTime(0, t + p.glide);
      detunes.forEach((d) => c.connect(d));
    }
    const sweep = (p.pitchEnv ?? 0) * 100 * Math.exp((-3 * this.offset) / (p.pitchTime ?? 1));
    if (Math.abs(sweep) > 1) {
      const c = this.constant(sweep);
      c.offset.setValueAtTime(sweep, t);
      c.offset.setTargetAtTime(0, t, p.pitchTime / 3);
      detunes.forEach((d) => c.connect(d));
    }
  }
}

// ---------- engines: each returns a node with the raw sound at about full level ----------

const TURNS = [0, 0.37, 0.71, 0.16, 0.53, 0.89, 0.29];

function analog(k: Note): AudioNode {
  const { ctx, p } = k, sum = k.gain(1), detunes: AudioParam[] = [];
  const led = k.ties.has('mix'), moves = !!p.morph || !!p.lfoMix || led, mix = p.mix / 100, unison = Math.round(p.unison);
  const bank = (wave: number, semis: number, out: GainNode, turn: number) => {
    const level = 1 / Math.sqrt(unison);
    // Three places are enough for width: a panner for each oscillator would cost more than the oscillator.
    const places = unison > 1 && p.width > 0 ? [-1, 0, 1].map((side) => { const g = k.gain(level); if (side) { const pan = ctx.createStereoPanner(); pan.pan.value = side * (p.width / 100); g.connect(pan).connect(out); } else g.connect(out); return g; }) : null;
    const plain = places ? null : k.gain(level);
    plain?.connect(out);
    for (let i = 0; i < unison; i++) {
      const at = unison > 1 ? (i / (unison - 1)) * 2 - 1 : 0;
      const o = k.osc(wave, k.hz * 2 ** (semis / 12), at * p.detune * 100, unison > 1 || turn ? TURNS[(i + turn) % TURNS.length] : 0);
      detunes.push(o.detune);
      o.connect(places ? places[at === 0 ? 1 : i % 2 ? 2 : 0] : plain!);
    }
  };
  const a = k.gain(1 - mix), b = k.gain(mix);
  if (moves || mix < 1) { bank(p.osc1, 0, a, 0); a.connect(sum); }
  if (moves || mix > 0) { bank(p.osc2, p.semi2 + p.fine2, b, p.semi2 || p.fine2 ? 3 : 0); b.connect(sum); }
  if (moves) {
    const place = ctx.createWaveShaper(), other = k.gain(-1);
    place.curve = ABOVE_ZERO;
    const stands = k.constant(led ? 0 : mix);
    k.ties.tie('mix', 1, stands.offset);
    stands.connect(place);
    if (p.morph) envelope(k, p.morph / 100).connect(place);
    if (p.lfoMix) { const g = k.gain(p.lfoMix / 200); k.lfo().connect(g).connect(place); }
    a.gain.value = 1; b.gain.value = 0;
    place.connect(b.gain);
    place.connect(other).connect(a.gain);
  }
  if (p.sub || k.ties.has('sub')) { const o = k.osc(0, k.hz / 2), g = k.gain(k.ties.has('sub') ? 0 : p.sub / 100); k.ties.tie('sub', 1, g.gain); detunes.push(o.detune); o.connect(g).connect(sum); }
  if (p.noise || k.ties.has('noise')) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuffer(ctx.sampleRate); s.loop = true;
    k.sources.push(s);
    // Two keys at once must not play the same noise, or it would only get louder.
    k.from.set(s, (k.n.pitch * 0.137 + k.offset) % 1.9);
    const g = k.gain(k.ties.has('noise') ? 0 : (p.noise / 100) ** 1.5);
    k.ties.tie('noise', 1, g.gain);
    s.connect(g).connect(sum);
  }
  k.bend(detunes);
  return sum;
}

/** The filter envelope as a signal, 0..1 times `depth`. */
function envelope(k: Note, depth: number): AudioNode {
  const { p, n } = k, c = k.constant(1), g = k.gain(0), gate = k.gain(1);
  rise(g.gain, n.time, { attack: p.fattack, decay: p.fdecay, sustain: p.fsustain / 100, release: p.frelease }, k.offset, depth);
  k.gates.push({ gain: gate.gain, release: p.frelease });
  return c.connect(g).connect(gate);
}

/** Who bends whom, as [from, to] counted from 0, and which operators are heard. */
const ROUTES: readonly { wires: readonly [number, number][]; heard: readonly number[] }[] = [
  { wires: [[1, 0], [3, 2]], heard: [0, 2] },
  { wires: [[1, 0], [2, 0], [3, 0]], heard: [0] },
  { wires: [[3, 0], [3, 1], [3, 2]], heard: [0, 1, 2] },
  { wires: [[1, 0]], heard: [0, 2, 3] },
  { wires: [], heard: [0, 1, 2, 3] },
  { wires: [[2, 1], [1, 0]], heard: [0, 3] },
  { wires: [[1, 0], [2, 0]], heard: [0, 3] },
  { wires: [[3, 2], [2, 1], [1, 0]], heard: [0] },
];
function fm(k: Note): AudioNode {
  const { p, ctx, n } = k, { wires, heard } = ROUTES[p.algo], sum = k.gain(1 / Math.sqrt(heard.length));
  const used = [0, 1, 2, 3].filter((i) => p[`level${i + 1}`] > 0 && (heard.includes(i) || wires.some(([from]) => from === i)));
  const led = k.ties.has('bright'), bright = (led ? 1 : p.bright / 100) * (1 - (p.fmvel / 100) * (1 - n.vel)), higher = 2 ** ((60 - n.pitch) / 36);
  const ops = new Map<number, { osc: OscillatorNode; out: GainNode; hz: number }>(), detunes: AudioParam[] = [];
  let long = 0;
  for (const i of used) {
    const hz = Math.min(k.hz * p[`ratio${i + 1}`], ctx.sampleRate * 0.45), hold = p[`hold${i + 1}`] / 100, seconds = p[`decay${i + 1}`] * higher, tau = tauOf(seconds);
    const osc = k.osc(0, hz, i > 1 ? p.detune * 100 : 0), out = k.gain(1);
    detunes.push(osc.detune);
    if (hold < 1) { out.gain.setValueAtTime(hold + (1 - hold) * Math.exp(-k.offset / tau), n.time); out.gain.setTargetAtTime(hold, n.time, tau); }
    osc.connect(out);
    if (heard.includes(i)) { out.connect(k.gain(p[`level${i + 1}`] / 100)).connect(sum); long = Math.max(long, hold > 0 ? Infinity : seconds * 1.15 - k.offset); }
    ops.set(i, { osc, out, hz });
  }
  for (const [from, to] of wires) {
    const a = ops.get(from), b = ops.get(to);
    if (!a || !b) continue;
    // How far the phase swings, in radians, times the speed it swings at.
    const far = (p[`level${from + 1}`] / 100) ** 2 * 12 * bright * a.hz, depth = k.gain(led ? 0 : far);
    k.ties.tie('bright', far, depth.gain);
    let out: AudioNode = a.out;
    if (wires.some(([, x]) => x === from)) {
      // An operator that is bent itself has a steady part, which would put the next one out of tune.
      const f = ctx.createBiquadFilter();
      f.type = 'highpass'; f.frequency.value = Math.max(12, a.hz * 0.12); f.Q.value = -3;
      out.connect(f); out = f;
    }
    out.connect(depth).connect(b.osc.frequency);
  }
  k.end = Math.min(k.end, n.time + Math.max(0.01, long));
  k.bend(detunes);
  return sum;
}

// Written-out notes, the ones used last kept longest.
const NOTE_BUDGET = 128 * 2 ** 20;
const notes = new Map<string, AudioBuffer>();
let noteBytes = 0;
function written(key: string, rate: number, make: () => Float32Array<ArrayBuffer>): AudioBuffer {
  let b = notes.get(key);
  if (b) notes.delete(key);
  else {
    const x = make();
    b = new AudioBuffer({ numberOfChannels: 1, length: x.length, sampleRate: rate });
    b.copyToChannel(x, 0);
    noteBytes += x.byteLength;
  }
  notes.set(key, b);
  for (const [k, old] of notes) { if (noteBytes <= NOTE_BUDGET || k === key) break; notes.delete(k); noteBytes -= old.length * 4; }
  return b;
}
function noteBuffer(engine: 'string' | 'modal', p: P, pitch: number, rate: number): AudioBuffer {
  const ids = engine === 'string' ? PLUCK_IDS : MODAL_IDS;
  return written(`${engine}|${rate}|${pitch}|${ids.map((id) => p[id]).join()}`, rate, () => (engine === 'string' ? renderPluck(pitch, p as unknown as PluckParams, rate) : renderModal(pitch, p as unknown as ModalParams, rate)));
}

function writtenOut(k: Note, engine: 'string' | 'modal'): AudioNode | null {
  const { ctx, p, n } = k, buffer = noteBuffer(engine, p, n.pitch, ctx.sampleRate), rate = 2 ** (p.tune / 12);
  if (k.offset * rate >= buffer.duration - 0.01) return null;
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  s.playbackRate.value = rate;
  let seconds = (buffer.duration - k.offset * rate) / rate;
  if (k.slide) {
    const was = rate * 2 ** (k.slide / 1200);
    s.playbackRate.setValueAtTime(was, n.time);
    s.playbackRate.exponentialRampToValueAtTime(rate, n.time + p.glide);
    seconds /= Math.max(1, was / rate);
  }
  // Vibrato moves the speed itself, because not every browser can detune a recording.
  k.sway('lfoPitch', rate * 0.0594631, s.playbackRate);
  k.sources.push(s);
  k.from.set(s, k.offset * rate);
  k.bends.speeds.push({ param: s.playbackRate, rate });
  k.end = Math.min(k.end, n.time + seconds * (n.slack ?? 1));
  return s;
}

/** Work out the notes of written-out sounds before they are due. Cheap when they are there already. */
export function prepareSynth(patch: SynthPatch, pitches: Iterable<number>, rate: number) {
  const { engine } = getPreset(patch.preset);
  if (engine !== 'string' && engine !== 'modal') return;
  const p = fillParams(synthParams(patch), patch.params);
  for (const x of pitches) noteBuffer(engine, p, x, rate);
}

// ---------- the note ----------

export function startSynth(ctx: BaseAudioContext, dest: AudioNode, patch: SynthPatch, n: PatchNote): Voice[] {
  const preset = getPreset(patch.preset), { engine } = preset, p = fillParams(synthParams(patch), patch.params);
  for (const d of ENGINE_PARAMS[engine]) if (d.options || d.id === 'voices' || d.id === 'unison') p[d.id] = Math.round(p[d.id]);
  const offset = n.offset ?? 0, prev = p.glide > 0.001 && !offset ? glideFrom(dest, n.time) : null;
  const k = new Note(ctx, p, n, prev === null ? 0 : (prev - n.pitch) * 100);
  const shape: Shape = { attack: p.attack, decay: p.decay, sustain: p.sustain / 100, release: p.release };
  if (shape.sustain < 0.0005) {
    // It dies away by itself, so a key that is held for long does not keep it busy.
    if (offset > shape.attack && levelAt(shape, offset) < 1e-4) return [];
    k.end = n.time + Math.max(0.002, shape.attack - offset) + shape.decay * 3.3;
  }
  let head = engine === 'analog' ? analog(k) : engine === 'fm' ? fm(k) : writtenOut(k, engine);
  if (!head) return [];

  if (p.drive) { const s = ctx.createWaveShaper(), pre = k.gain(0.7); s.curve = driveCurve(p.drive); head.connect(pre).connect(s); head = s; }
  if (p.drive || engine === 'fm') {
    // Both can push the wave to one side.
    const f = ctx.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = 14; f.Q.value = -3;
    head.connect(f); head = f;
  }
  const { ties } = k, led = ties.has('cutoff');
  if (p.cutoff < 19999 || p.ftype !== 0 || p.fenv || p.lfoFilter || led || ties.has('fenv') || ties.has('lfoFilter')) {
    const types: BiquadFilterType[] = ['lowpass', 'lowpass', 'highpass', 'bandpass', 'notch'];
    const shift = (n.pitch - 60) * (p.fkey / 100) - p.fvel * (1 - n.vel), base = led ? CENTRE_HZ : Math.min(ctx.sampleRate * 0.45, Math.max(20, p.cutoff * 2 ** (shift / 12)));
    // The steep one is two gentle ones, of which only the second rings.
    const stages = (p.ftype === 0 ? [-3, p.reso] : [p.reso]).map((q, i, all) => {
      const f = ctx.createBiquadFilter();
      f.type = types[p.ftype]; f.frequency.value = base;
      f.Q.value = p.ftype > 2 ? 0.6 * 10 ** (q / 20) : q - (p.ftype === 0 ? 0 : 3);
      // The line gives all of it, apart from the 3 dB that the gentle ones stand lower.
      if (i === all.length - 1 && ties.tie('reso', 1, f.Q)) f.Q.value = p.ftype === 1 || p.ftype === 2 ? -3 : 0;
      if (led) { f.detune.value = shift * 100; ties.tie('cutoff', 1, f.detune); }
      head!.connect(f); head = f;
      return f;
    });
    const cents = stages.map((f) => f.detune);
    if (ties.has('fenv')) { const e = envelope(k, 100), g = k.gain(0); ties.tie('fenv', 1, g.gain); e.connect(g); cents.forEach((c) => g.connect(c)); }
    else if (p.fenv) { const e = envelope(k, p.fenv * 100); cents.forEach((c) => e.connect(c)); }
    k.sway('lfoFilter', 100, ...cents);
  } else if (p.fvel && n.vel < 0.98) {
    // An open filter still closes a little when a key is played softly.
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.Q.value = -3; f.frequency.value = Math.min(ctx.sampleRate * 0.45, 20000 * 2 ** ((-p.fvel * (1 - n.vel)) / 12));
    head.connect(f); head = f;
  }
  const amp = k.gain(0), gate = k.gain(1);
  rise(amp.gain, n.time, shape, offset);
  ties.level(head).connect(amp).connect(gate);
  let tail: AudioNode = gate;
  if (p.lfoAmp || ties.has('lfoAmp')) { const t = k.gain(ties.has('lfoAmp') ? 1 : 1 - p.lfoAmp / 200); ties.tie('lfoAmp', -1 / 200, t.gain); k.sway('lfoAmp', 1 / 200, t.gain); tail.connect(t); tail = t; }
  if (p.lfoPan) { const t = ctx.createStereoPanner(); k.sway('lfoPan', 1 / 100, t.pan); tail.connect(t); tail = t; }

  const end = Number.isFinite(k.end) ? k.end : n.time + 86_400;
  const level = velocityGain(n.vel, p.velocity / 100) * 10 ** ((p.gain + preset.trim) / 20);
  const place = Math.min(1, Math.max(-1, p.pan + ((n.pitch - 60) / 40) * (p.spread / 100)));
  const voice = makePatchVoice(ctx, dest, { tail, sources: k.sources, gates: [{ gain: gate.gain, release: p.release }, ...k.gates], end, bends: k.bends, ties, begin: (s, t) => { const from = k.from.get(s); if (from === undefined) s.start(t); else (s as AudioBufferSourceNode).start(t, from); } },
    n.time, n.time + n.dur, level, place);
  admit(dest, voice, n.pitch, Math.round(p.voices));
  return [voice];
}
