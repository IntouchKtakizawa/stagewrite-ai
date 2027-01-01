import { UKULELE_TUNINGS } from '../fretboard';
import { PATTERNS } from '../fretted';
import type { Behaviour } from '../types';
import { playChords } from './strum';

export const ukulele: Behaviour = {
  id: 'ukulele', without: ['articulation'],
  params: [
    { id: 'tuning', name: 'Tuning', min: 0, max: UKULELE_TUNINGS.length - 1, def: 0, unit: '', step: 1, options: UKULELE_TUNINGS.map((t) => t.name), group: 'Neck' },
    { id: 'capo', name: 'Capo at fret', min: 0, max: 5, def: 0, unit: '', step: 1, group: 'Neck' },
    { id: 'pattern', name: 'Picking pattern', min: 0, max: PATTERNS.length, def: 0, unit: '', step: 1, options: ['Off', ...PATTERNS.map((x) => x.name)], group: 'Right hand' },
    { id: 'strum', name: 'Strum time', min: 0, max: 120, def: 24, unit: 'ms', group: 'Right hand' },
    { id: 'dead', name: 'Chucks', min: 0, max: 100, def: 0, unit: '%', group: 'Right hand' },
    { id: 'lead', name: 'Bends, slides and vibrato', min: 0, max: 100, def: 0, unit: '%', group: 'Left hand' },
  ],
  presets: [
    { id: 'island', name: 'Island strum', about: 'A light wrist with chucks between the strokes.', params: { strum: 20, dead: 45, accent: 130, groove: 130, tight: 45 } },
    { id: 'uke-picked', name: 'Fingerpicked', about: 'The strings of a held chord one after the other, with the high G ringing among them.', params: { pattern: 1, strum: 10, phrase: 120 } },
    { id: 'uke-soft', name: 'Soft strum', about: 'The thumb brushes slowly over the strings.', params: { strum: 52, accent: 70, push: 4, tight: 40 } },
  ],
  perform: (part) => playChords(part, { tunings: UKULELE_TUNINGS, top: 15, habits: { stray: 9 }, wound: 0 }),
};
