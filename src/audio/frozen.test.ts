import { expect, it } from 'vitest';
import type { Freeze } from '../state/daw';
import { TempoMap } from '../music/tempo';
import { newPerformance } from '../state/performance';
import type { Arrangement, RenderedNote } from './arrange';
import { renderArrangement } from './arrange';
import { emptyProject } from '../state/project';
import { thinArrangement } from './frozen';
import { performed } from './performance';

it('plays a bass at the same moments when the drums are frozen', () => {
  const note = (channel: string, instrument: string, tick: number, pitch: number, drum?: string) => ({ tick, dur: 200, pitch, vel: 0.8, channel, instrument, ...(drum && { drum }) }) as RenderedNote;
  const notes = Array.from({ length: 16 }, (_, i) => [note('bass', 'bass', i * 240, 40), ...(i % 3 ? [] : [note('drums', 'drums', i * 240, 36, 'kick')])]).flat();
  const arr: Arrangement = { ...renderArrangement(emptyProject()), notes, played: { performance: newPerformance(5), tempo: new TempoMap(100), swing: 0, pedals: {}, human: true } };
  const bass = (a: Arrangement) => performed(a).notes.filter((n) => n.channel === 'bass'), thin = thinArrangement(arr, { drums: { asset: 'a', seconds: 4 } as Freeze });
  expect(thin.notes.some((n) => n.channel === 'drums')).toBe(false);
  expect(bass(thin)).toEqual(bass(arr));
  // The kicks do matter to this bass.
  expect(bass({ ...thin, played: { ...thin.played!, kicks: [] } })).not.toEqual(bass(arr));
});
