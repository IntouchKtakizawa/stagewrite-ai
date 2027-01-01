// Sounds of tracks that have a patch: synthesisers, samplers, pads and drum kits.
import { startZones } from './zones';
import { infoOf } from '../library/catalogue';
import { warmLibrary } from '../library/load';
import { startLibrary } from '../library/voice';
import type { Patch, SamplesPatch, SynthPatch } from '../../state/daw';
import type { Voice } from '../voices';
import { startPad } from './pads';
import { startSampler } from './sampler';
import { getSet, loadSet, startSet } from './sets';
import { filesOf, loadSound, nameOfRef, readySound, refsOf } from './sounds';
import { prepareSynth, startSynth } from './synth';
import type { PatchNote } from './types';

export type { PatchNote } from './types';
export { liveOf, movable, paramsOf } from './automate';
export { SAMPLER_PARAMS } from './sampler';
export { isOfApp } from './sounds';
export { prepareSynth, synthParams } from './synth';

/**
 * Get everything ready that these patches play. Returns what could not be loaded: ids of files of the
 * user, and names of sounds of the app (see isOfApp) or of a set that is not installed. Instruments of the
 * library are not among them: what they need depends on the notes, see library/load.ts.
 */
export async function loadPatches(patches: readonly Patch[], ctx: BaseAudioContext): Promise<string[]> {
  const refs = [...new Set(patches.flatMap(refsOf))], sets = patches.filter((p) => p.type === 'samples' && !infoOf(p.set)) as SamplesPatch[];
  const [sounds, gone] = await Promise.all([Promise.all(refs.map((r) => loadSound(r, ctx))), Promise.all(sets.map((s) => loadSet(s.set, ctx)))]);
  // Together they may be more than is held, and one that had to go again is as silent as one that never came.
  return [...refs.filter((r, i) => !sounds[i] || !readySound(r, ctx.sampleRate)).map(nameOfRef), ...sets.filter((_, i) => !gone[i]).map((s) => (getSet(s.set)?.bundled ? `set:${s.set}` : s.name))];
}

/**
 * Write out the notes of strings and struck sounds before they are due: the low ones take a tenth of a
 * second. Resolves when everything up to `soon` ticks after `from` is there, and carries on with the
 * rest while nothing else is happening.
 */
export async function prepareNotes(patches: Readonly<Record<string, Patch>>, notes: readonly { tick: number; pitch: number; channel: string }[], from: number, soon: number, rate: number): Promise<void> {
  const seen = new Set<string>(), todo: { tick: number; patch: SynthPatch; pitch: number }[] = [];
  const ahead = (t: number) => (t >= from ? t - from : 1e9 + t);
  for (const n of [...notes].sort((a, b) => ahead(a.tick) - ahead(b.tick))) {
    const patch = patches[n.channel], key = `${n.channel}|${n.pitch}`;
    if (patch?.type !== 'synth' || seen.has(key)) continue;
    seen.add(key);
    todo.push({ tick: ahead(n.tick), patch, pitch: n.pitch });
  }
  const first = todo.filter((n) => n.tick <= soon), rest = todo.slice(first.length);
  const work = async (list: typeof todo) => {
    let since = performance.now();
    for (const n of list) {
      prepareSynth(n.patch, [n.pitch], rate);
      if (performance.now() - since > 12) { await new Promise((r) => setTimeout(r)); since = performance.now(); }
    }
  };
  await work(first);
  void work(rest);
}

/** Get a patch ready to be played by hand: its sounds, and every key of a keyboard from the middle outwards. */
export async function warmPatch(patch: Patch, ctx: BaseAudioContext): Promise<void> {
  if (patch.type === 'samples' && infoOf(patch.set)) { await warmLibrary(patch.set, ctx); return; }
  await loadPatches([patch], ctx);
  if (patch.type === 'synth') await prepareNotes({ live: patch }, Array.from({ length: 61 }, (_, i) => ({ tick: Math.abs(i - 24) + 1, pitch: 36 + i, channel: 'live' })), 0, 0, ctx.sampleRate);
}

/** Empty when the patch has nothing to play for this note, or its sound is not ready. */
export function startPatch(ctx: BaseAudioContext, dest: AudioNode, patch: Patch, n: PatchNote): Voice[] {
  switch (patch.type) {
    case 'synth': return startSynth(ctx, dest, patch, n);
    case 'sampler': return startSampler(ctx, dest, patch, n);
    case 'pads': return startPad(ctx, dest, patch, n);
    case 'samples': return infoOf(patch.set) ? startLibrary(ctx, dest, patch, n) : startSet(ctx, dest, patch, n);
    case 'zones': return startZones(ctx, dest, patch, n);
  }
}

/** Files of the user these patches need. */
export { filesOf };
