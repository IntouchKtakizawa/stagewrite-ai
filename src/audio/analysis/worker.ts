// Listens to sounds away from the page, one request at a time.
import { perform, type Task } from './index';

interface Ask { id: number; x: Float32Array; rate: number; task: Task }
const port = self as unknown as { onmessage: ((e: MessageEvent<Ask>) => void) | null; postMessage: (m: unknown) => void };
port.onmessage = ({ data: { id, x, rate, task } }) => {
  try { port.postMessage({ id, answer: perform(x, rate, task) }); }
  catch (e) { port.postMessage({ id, error: e instanceof Error ? e.message : String(e) }); }
};
