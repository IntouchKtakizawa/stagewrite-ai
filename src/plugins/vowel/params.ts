import type { ParamDef } from '../../audio/fx/types';

export const VOWEL_ID = 'org.stagewrite.vowel';
export const VOWEL_VERSION = '1.0.0';
export const VOWELS = ['A', 'E', 'I', 'O', 'U'] as const;
export const VOWEL_PARAMS: readonly ParamDef[] = [
  { id: 'vowel', name: 'Vowel', min: 0, max: 4, def: 0, unit: '' },
  { id: 'size', name: 'Throat', min: 60, max: 160, def: 100, unit: '%' },
  { id: 'edge', name: 'Edge', min: 0, max: 100, def: 50, unit: '%' },
  { id: 'mix', name: 'Mix', min: 0, max: 100, def: 100, unit: '%' },
];
