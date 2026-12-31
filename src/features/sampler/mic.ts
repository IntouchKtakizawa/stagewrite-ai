// The microphone as the source of one sound, for a pad or the sampler. It is apart from the recorder of the timeline: it
// needs no track and no playing song. The device, its channels and the gain are the ones chosen for recording.
import { useSyncExternalStore } from 'react';
import { getRecording } from '../../app/recording';
import { importAudio } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import { Input, inputProblem } from '../../audio/record/input';
import { encodeWav } from '../../audio/wav';
import { listAssets, type AssetInfo } from '../../state/assets';
import { refreshLibrary } from './library';
import { stopPreview } from './preview';
import { tidyTake } from './tidy';

/** Long enough for a phrase. Anything longer belongs on the timeline. */
export const LONGEST = 60;
export type MicStatus = 'off' | 'opening' | 'recording' | 'saving';
export interface Mic { status: MicStatus; /** What it records for. */ owner: string | null; /** On the audio clock. */ since: number }
export interface MicTake { sound: AssetInfo; /** Something to say about it, or null. */ note: string | null }
interface Job { input: Input | null; done: (t: MicTake) => void; fail: (why: string) => void; timer: number; over: boolean }

let now: Mic = { status: 'off', owner: null, since: 0 }, job: Job | null = null;
const listeners = new Set<() => void>();
const set = (m: Mic) => { now = m; listeners.forEach((l) => l()); };
const off = () => { job = null; set({ status: 'off', owner: null, since: 0 }); };
export const useMic = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => now);
/** The one lane that a pad records from the input. */
const LANE = 'pad';
export const micLevel = () => job?.input?.level(LANE).level ?? 0;
export const micSeconds = () => (now.status === 'recording' && engine.ctx ? Math.max(0, engine.ctx.currentTime - now.since) : 0);

function close(j: Job) {
  clearTimeout(j.timer);
  j.input?.close();
  // An iPhone was told that nothing records any more, but the timeline still listens.
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  if (nav.audioSession && getRecording().status !== 'idle') try { nav.audioSession.type = 'play-and-record'; } catch { /* unsupported */ }
}

/** Open the microphone and record until `finishMic`. The browser asks for permission here. `stream` stands in for the device in tests. */
export async function startMic(owner: string, done: Job['done'], fail: Job['fail'], stream?: MediaStream): Promise<void> {
  const main = getRecording();
  if (job) { fail('The microphone is recording another sound. Stop that first.'); return; }
  if (main.status === 'opening' || main.status === 'recording' || main.status === 'saving') { fail('The timeline is recording. Stop that first.'); return; }
  const mine: Job = job = { input: null, done, fail, timer: 0, over: false };
  stopPreview();
  set({ status: 'opening', owner, since: 0 });
  try {
    const ctx = engine.ensure(), input = await Input.open(ctx, main.device, [{ id: LANE, channels: main.arms[0]?.channels ?? 'one', gain: main.arms[0]?.gain ?? 1 }], stream);
    mine.input = input;
    // Nobody waits for it any more.
    if (mine.over) { close(mine); return; }
    input.onEnded = () => { void finishMic('The input was disconnected. What was recorded until then is kept.'); };
    input.keep();
    mine.timer = window.setTimeout(() => { void finishMic(`Recording stopped after ${LONGEST} seconds. Record longer takes on an audio track.`); }, LONGEST * 1000);
    set({ status: 'recording', owner, since: ctx.currentTime });
  } catch (e) { close(mine); if (!mine.over) { off(); fail(inputProblem(e)); } }
}

const nameFor = async () => { const taken = new Set((await listAssets().catch(() => [])).map((a) => a.name.replace(/\.wav$/, ''))); for (let n = 1; ; n++) if (!taken.has(`Microphone ${n}`)) return `Microphone ${n}`; };

/** Stop, store the sound and hand it over. It is in My Sounds before anything is done with it. */
export async function finishMic(why: string | null = null): Promise<void> {
  const j = job;
  if (!j || j.over) return;
  j.over = true;
  // The question of the browser may still be on screen. The input is closed as soon as it opens.
  if (now.status === 'opening') { off(); return; }
  set({ ...now, status: 'saving' });
  try {
    const loud = !!j.input!.level(LANE).clipped, pcm = (await j.input!.take()).get(LANE)!;
    close(j);
    const out = tidyTake(pcm.channels, pcm.sampleRate);
    if (!out) { off(); j.fail('Nothing was heard. Check which input is chosen and how loud it is in the recording settings.'); return; }
    const { info } = await importAudio(await (await encodeWav(out, pcm.sampleRate, 24)).arrayBuffer(), `${await nameFor()}.wav`, 'audio/wav', 'recording');
    await refreshLibrary();
    off();
    j.done({ sound: info, note: why ?? (pcm.lost > 0.002 ? `The browser could not keep up and lost ${Math.round(pcm.lost * 1000)} ms of sound.` : loud ? 'The input was too loud and is distorted. Turn it down and record again.' : null) });
  } catch (e) {
    close(j); off();
    j.fail((e as { problem?: string }).problem === 'full' ? 'The recording could not be kept: there is no room left on this device.' : 'The recording could not be saved.');
  }
}
