import { perform, type TuneJob } from './tune';

const port = self as unknown as { onmessage: ((e: MessageEvent<TuneJob>) => void) | null; postMessage: (m: unknown, transfer?: Transferable[]) => void };
port.onmessage = ({ data }) => {
  let told = 0;
  try {
    const answer = perform(data, (share) => { const now = performance.now(); if (now - told > 60) { told = now; port.postMessage({ share }); } });
    port.postMessage({ answer }, answer.channels?.map((c) => c.buffer));
  } catch (e) { port.postMessage({ error: e instanceof Error ? e.message : String(e) }); }
};
