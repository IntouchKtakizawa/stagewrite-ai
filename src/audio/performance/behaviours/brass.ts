import { blow, windParams, windPresets } from '../winds';
import type { Behaviour } from '../types';

export const brass: Behaviour = {
  id: 'brass',
  params: [...windParams(5.5), { id: 'fall', name: 'Falls', min: 0, max: 100, def: 0, unit: '%', group: 'Expression' }],
  presets: windPresets('brass'),
  perform: (part) => blow(part, { cents: 5 }),
};
