import { countTakes, heed, humanise } from '../human';
import type { Behaviour } from '../types';

export const percussion: Behaviour = {
  id: 'percussion', params: [], presets: [],
  perform(part) { heed(part.notes); const notes = humanise(part); countTakes(notes); return notes; },
};
