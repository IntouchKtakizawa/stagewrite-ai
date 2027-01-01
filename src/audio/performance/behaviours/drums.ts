import { countTakes, heed, humanise } from '../human';
import type { Behaviour } from '../types';

export const drums: Behaviour = {
  id: 'drums', params: [], presets: [],
  perform(part) { heed(part.notes); const notes = humanise(part); countTakes(notes); return notes; },
};
