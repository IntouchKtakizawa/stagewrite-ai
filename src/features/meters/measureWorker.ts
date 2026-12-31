// Measures a whole file away from the page.
import { measureLoudness } from '../../audio/fx/loudness';

self.onmessage = (e: MessageEvent<{ channels: Float32Array[]; rate: number }>) => {
  const { integrated, truePeak, range } = measureLoudness(e.data.channels, e.data.rate);
  self.postMessage({ integrated, truePeak, range });
};
