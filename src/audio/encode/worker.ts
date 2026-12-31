// Makes files away from the page, so that it stays alive meanwhile.
import { perform, type Job } from './index';

export type Ask = { channels: Float32Array<ArrayBuffer>[]; job: Job };
export type Reply = { ready: true } | { step: number } | { answer: unknown; channels: Float32Array<ArrayBuffer>[] } | { error: string };

const port = self as unknown as { onmessage: ((e: MessageEvent<Ask>) => void) | null; postMessage: (m: Reply, move?: Transferable[]) => void };
port.onmessage = ({ data: { channels, job } }) => {
  perform(channels, job, (step) => port.postMessage({ step })).then(
    (answer) => port.postMessage({ answer, channels }, channels.map((c) => c.buffer)),
    (e: unknown) => port.postMessage({ error: e instanceof Error ? e.message : String(e) }));
};
port.postMessage({ ready: true });
