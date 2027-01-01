import { makePeaks } from './peaks';

const scope = self as unknown as { onmessage: ((e: MessageEvent<Float32Array[]>) => void) | null; postMessage(m: unknown, move: Transferable[]): void };
scope.onmessage = ({ data }) => { const { channels } = makePeaks(data); scope.postMessage(channels, channels.map((c) => c.buffer as ArrayBuffer)); };
