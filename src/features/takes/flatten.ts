import { cutClip } from '../../audio/clips/cut';
import { importAudio, loadBuffer } from '../../audio/clips/buffers';
import { encodeWav } from '../../audio/wav';
import { tempoOf } from '../../music/tempo';
import { getAsset, type AssetInfo } from '../../state/assets';
import type { Project } from '../../state/project';

/** What is heard of a passage, as one new recording: the parts with their levels and fades, before the mixer and effects of the track. */
export async function flatten(p: Project, takes: string, name: string): Promise<{ info: AssetInfo; gain: number }> {
  const tempo = tempoOf(p), heard = p.clips.filter((c) => c.takes === takes && !c.mute);
  if (!heard.length) throw new Error('Nothing is heard here.');
  const files = await Promise.all(heard.map((c) => getAsset(c.asset)));
  if (files.some((f) => !f)) throw new Error('A recording of this passage is not on this device.');
  const rate = Math.min(96000, Math.max(44100, ...files.map((f) => f!.sampleRate))), start = Math.min(...heard.map((c) => c.start));
  const parts = await Promise.all(heard.map(async (c) => {
    const b = await loadBuffer(c, rate);
    if (!b) throw new Error('A recording of this passage is not on this device.');
    return { at: Math.round(tempo.between(start, c.start) * rate), sound: cutClip(b, c) };
  }));
  const out = Array.from({ length: Math.max(...parts.map((x) => x.sound.length)) }, () => new Float32Array(Math.max(...parts.map((x) => x.at + x.sound[0].length))));
  let peak = 1;
  for (const { at, sound } of parts) out.forEach((to, ch) => {
    const from = sound[ch] ?? sound[0];
    for (let i = 0; i < from.length; i++) { to[at + i] += from[i]; peak = Math.max(peak, Math.abs(to[at + i])); }
  });
  // A file stops at full level. What is louder is written softer, and the clip makes up for it.
  if (peak > 1) for (const ch of out) for (let i = 0; i < ch.length; i++) ch[i] /= peak;
  const { info } = await importAudio(await (await encodeWav(out, rate, 24)).arrayBuffer(), `${name}.wav`, 'audio/wav', 'recording');
  return { info, gain: peak };
}
