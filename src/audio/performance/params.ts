// What every channel can be told about how it is played. An instrument adds its own in its behaviour.
// 100% is what a good player does in that style, so a preset moves the centre and the hand moves the amount.
import type { ParamDef } from '../fx/types';

const share = (id: string, name: string, def: number, max = 200): ParamDef => ({ id, name, min: 0, max, def, unit: '%', group: 'Feel' });
/** Ids are saved in songs: never rename one. */
export const SHARED_PARAMS: readonly ParamDef[] = [
  share('human', 'Human touch', 100),
  share('timing', 'Timing', 100), share('velocity', 'Loudness', 100), share('duration', 'Length', 100),
  share('groove', 'Groove', 100), share('accent', 'Accents', 100), share('phrase', 'Phrasing', 100),
  share('articulation', 'Articulation', 100),
  { id: 'tight', name: 'Tightness', min: 0, max: 100, def: 50, unit: '%', group: 'Feel' },
  { id: 'push', name: 'Ahead or behind', min: -30, max: 30, def: 0, unit: 'ms', group: 'Feel' },
  { id: 'swing', name: 'Extra swing', min: 0, max: 100, def: 0, unit: '%', group: 'Feel' },
];
