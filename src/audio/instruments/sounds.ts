// The recordings that samplers and pads play: files of the user, bundled recordings and synthesised
// drums. Whatever a patch needs is held here from loadPatches on, because playback cannot wait and the
// memory for clips may drop files that no clip uses.
import { assetsOf, type Patch, type SoundRef } from '../../state/daw';
import { loadAsset } from '../clips/buffers';
import { loadSample } from '../samples';
import { drumBuffer, isDrumSound } from './drums';
import { isHit, takesOf } from './hits';

const BUDGET = 384 * 2 ** 20;
const held = new Map<string, AudioBuffer>();
const bytes = (b: AudioBuffer) => b.length * b.numberOfChannels * 4;

const keyOf = (ref: SoundRef, rate: number) => `${rate}|${ref}`;
function hold(key: string, b: AudioBuffer) {
  held.delete(key); held.set(key, b);
  let total = 0;
  for (const x of held.values()) total += bytes(x);
  for (const [k, x] of held) { if (total <= BUDGET || k === key) break; held.delete(k); total -= bytes(x); }
}

export const holdSound = (ref: SoundRef, rate: number, b: AudioBuffer) => hold(keyOf(ref, rate), b);
/** Let go of sounds that were only there to be tried. */
export function dropSounds(start: string) { for (const k of held.keys()) if (k.slice(k.indexOf('|') + 1).startsWith(start)) held.delete(k); }

/** Sounds a patch plays. */
export function refsOf(patch: Patch): SoundRef[] {
  if (patch.type === 'sampler') return patch.sound ? [patch.sound] : [];
  if (patch.type === 'zones') return [...new Set(patch.zones.map((z) => z.sound))];
  return patch.type === 'pads' ? [...new Set(patch.pads.map((p) => p.sound).filter(Boolean))] : [];
}

/** The sound if it is there now. Synthesised drums always are. Of a recorded hit it is the loudest recording. */
export function readySound(ref: SoundRef, rate: number): AudioBuffer | null {
  if (ref.startsWith('drum:')) return drumBuffer(ref.slice(5), rate);
  if (isHit(ref)) return readySound(takesOf(ref).at(-1)!, rate);
  const key = keyOf(ref, rate), hit = held.get(key);
  // The one used last is dropped last.
  if (hit) { held.delete(key); held.set(key, hit); }
  return hit ?? null;
}

/** False when the sound is missing or cannot be read. */
export async function loadSound(ref: SoundRef, ctx: BaseAudioContext): Promise<boolean> {
  const rate = ctx.sampleRate;
  if (isHit(ref)) return (await Promise.all(takesOf(ref).map((t) => loadSound(t, ctx)))).every(Boolean);
  if (readySound(ref, rate)) return true;
  if (ref.startsWith('drum:')) return isDrumSound(ref.slice(5));
  const got = await (ref.startsWith('asset:') ? loadAsset(ref.slice(6), rate) : ref.startsWith('sample:') ? loadSample(ref.slice(7), ctx) : Promise.resolve(null)).catch(() => null);
  if (got) hold(keyOf(ref, rate), got);
  return !!got;
}

/** What is missing: the id of a file of the user, or the name of a sound of the app, which has a colon in it. */
export const nameOfRef = (ref: SoundRef) => ref.replace(/^asset:/, '');
/** Of what loadPatches missed, whether it belongs to the app. Then it is the connection that failed, and there is no file to import again. */
export const isOfApp = (missed: string) => /^(sample|hit|set):/.test(missed);

/** Files of these patches that belong to the user. */
export const filesOf = (patches: readonly Patch[]) => assetsOf({ clips: [], strips: {}, tracks: patches.map((patch) => ({ patch })) });

// ---------- sounds that are played changed ----------

/** Made from another buffer, and gone when that one is. */
const made = new WeakMap<AudioBuffer, Map<string, AudioBuffer>>();
const MADE_MAX = 6;
function derived(b: AudioBuffer, key: string, make: () => AudioBuffer): AudioBuffer {
  let all = made.get(b);
  if (!all) made.set(b, (all = new Map()));
  const hit = all.get(key) ?? make();
  all.delete(key); all.set(key, hit);
  // Dragging a loop point makes a new one at every step.
  if (all.size > MADE_MAX) all.delete(all.keys().next().value!);
  return hit;
}

export const reversed = (b: AudioBuffer) => derived(b, 'reverse', () => {
  const out = new AudioBuffer({ numberOfChannels: b.numberOfChannels, length: b.length, sampleRate: b.sampleRate });
  for (let c = 0; c < b.numberOfChannels; c++) { const to = out.getChannelData(c); to.set(b.getChannelData(c)); to.reverse(); }
  return out;
});

/**
 * The same sound with the end of its loop faded into what comes before the loop's beginning, so that
 * jumping back is not heard. `from` and `to` are the loop, in samples.
 */
export const crossfaded = (b: AudioBuffer, from: number, to: number, fade: number) => derived(b, `${from}|${to}|${fade}`, () => {
  const out = new AudioBuffer({ numberOfChannels: b.numberOfChannels, length: b.length, sampleRate: b.sampleRate });
  for (let c = 0; c < b.numberOfChannels; c++) crossfadeLoop(b.getChannelData(c), out.getChannelData(c), from, to, fade);
  return out;
});

/** Copy `x` to `out` with the last `fade` samples before `to` blended into the last ones before `from`. */
export function crossfadeLoop(x: Float32Array, out: Float32Array, from: number, to: number, fade: number) {
  out.set(x);
  const n = Math.min(fade, from, to - from);
  if (n < 1) return;
  // Alike sounds add up louder than different ones, so the blend is evened out by how alike they are.
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { const a = x[to - n + i], b = x[from - n + i]; ab += a * b; aa += a * a; bb += b * b; }
  const alike = aa && bb ? Math.min(1, Math.max(0, ab / Math.sqrt(aa * bb))) : 1;
  for (let i = 0; i < n; i++) {
    const w = (i + 1) / n, v = 1 - w;
    out[to - n + i] = (x[to - n + i] * v + x[from - n + i] * w) / Math.sqrt(v * v + w * w + 2 * alike * v * w);
  }
}
