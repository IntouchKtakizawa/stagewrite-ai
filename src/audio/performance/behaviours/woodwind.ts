import { blow, windParams, windPresets } from '../winds';
import type { Behaviour } from '../types';

export const woodwind: Behaviour = { id: 'woodwind', params: windParams(7), presets: windPresets('woodwind'), perform: (part) => blow(part, { cents: 9 }) };
