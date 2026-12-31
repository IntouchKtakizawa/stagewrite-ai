import { analyseAsset } from '../sampler/actions';

/** Surer than this, or it is not worth bothering anybody with. */
const SURE = 0.5;
/** The tempo of a file: what the user said it is, or what is heard in it when that is clear enough. */
export async function heardTempo(asset: string): Promise<number | null> {
  const t = (await analyseAsset(asset).catch(() => null))?.tempo;
  return t && (!t.estimated || t.confidence >= SURE) ? t.bpm : null;
}
