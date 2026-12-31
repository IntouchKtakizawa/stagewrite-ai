// Sends sounds to the worker and brings the answers back.
import { perform, toMono, type Answers, type Task } from './index';

interface Waiting { resolve: (answer: never) => void; reject: (e: Error) => void }
const waiting = new Map<number, Waiting>();
let worker: Worker | null = null, broken = false, count = 0, rest: ReturnType<typeof setTimeout> | undefined;

function stop(e: Error) {
  worker?.terminate();
  worker = null;
  const all = [...waiting.values()];
  waiting.clear();
  all.forEach((w) => w.reject(e));
}

function open(): Worker | null {
  if (worker || broken || typeof Worker === 'undefined') return worker;
  try { worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }); }
  catch { broken = true; return null; }
  let answered = false;
  worker.onmessage = ({ data }: MessageEvent<{ id: number; answer?: never; error?: string }>) => {
    answered = true;
    const w = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error !== undefined) w?.reject(new Error(data.error)); else w?.resolve(data.answer!);
    // A worker that has nothing to do is closed after a while, so it does not hold on to memory.
    clearTimeout(rest);
    if (!waiting.size) rest = setTimeout(() => { if (!waiting.size) { worker?.terminate(); worker = null; } }, 20000);
  };
  // A worker that never answered cannot be loaded here. The page then does the work itself.
  worker.onerror = () => { if (!answered) broken = true; stop(new Error('The analysis stopped unexpectedly.')); };
  return worker;
}

/** Do one task on a sound. The samples are copied, so the sound itself is left alone. */
export async function analyse<K extends Task['kind']>(sound: AudioBuffer | { channels: readonly Float32Array[]; rate: number }, task: Extract<Task, { kind: K }>): Promise<Answers[K]> {
  const channels = 'channels' in sound ? sound.channels : Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i));
  const rate = 'channels' in sound ? sound.rate : sound.sampleRate;
  const w = open();
  if (!w) return perform(toMono(channels), rate, task);
  const x = toMono(channels), id = ++count;
  clearTimeout(rest);
  try {
    return await new Promise<Answers[K]>((resolve, reject) => {
      waiting.set(id, { resolve: resolve as (a: never) => void, reject });
      w.postMessage({ id, x, rate, task }, [x.buffer]);
    });
  } catch (e) {
    if (broken) return perform(toMono(channels), rate, task);
    throw e;
  }
}
