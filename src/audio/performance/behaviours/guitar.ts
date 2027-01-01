import { GUITAR_TUNINGS, SHAPE_KINDS } from '../fretboard';
import { PATTERNS } from '../fretted';
import type { Behaviour } from '../types';
import { playChords } from './strum';

export const guitar: Behaviour = {
  id: 'guitar',
  params: [
    { id: 'tuning', name: 'Tuning', min: 0, max: GUITAR_TUNINGS.length - 1, def: 0, unit: '', step: 1, options: GUITAR_TUNINGS.map((t) => t.name), group: 'Neck' },
    { id: 'capo', name: 'Capo at fret', min: 0, max: 9, def: 0, unit: '', step: 1, group: 'Neck' },
    { id: 'voicing', name: 'Chord shapes', min: 0, max: SHAPE_KINDS.length - 1, def: 0, unit: '', step: 1, options: SHAPE_KINDS, group: 'Neck' },
    { id: 'pattern', name: 'Picking pattern', min: 0, max: PATTERNS.length, def: 0, unit: '', step: 1, options: ['Off', ...PATTERNS.map((x) => x.name)], group: 'Right hand' },
    { id: 'strum', name: 'Strum time', min: 0, max: 120, def: 30, unit: 'ms', group: 'Right hand' },
    { id: 'mute', name: 'Palm mute', min: 0, max: 100, def: 0, unit: '%', group: 'Right hand' },
    { id: 'dead', name: 'Dead strokes', min: 0, max: 100, def: 0, unit: '%', group: 'Right hand' },
    { id: 'lead', name: 'Bends, slides and vibrato', min: 0, max: 100, def: 0, unit: '%', group: 'Left hand' },
    { id: 'noise', name: 'Fret noise', min: 0, max: 100, def: 25, unit: '%', group: 'Left hand' },
  ],
  presets: [
    { id: 'fingerstyle', name: 'Acoustic fingerstyle', about: 'The thumb keeps the bass while the fingers pick a held chord.', params: { pattern: 2, strum: 14, noise: 40, tight: 45, phrase: 120 } },
    { id: 'folk', name: 'Folk strumming', about: 'Open chords with a loose wrist, down on the beat and up between.', params: { strum: 38, human: 110, accent: 130, tight: 40 } },
    { id: 'indie', name: 'Soft indie', about: 'Slow, quiet strokes that let every string be heard.', params: { strum: 58, push: 5, accent: 70, phrase: 120, tight: 40, noise: 35 } },
    { id: 'neosoul', name: 'Neo-soul', about: 'Small chords behind the beat, with slides and quick hammer-ons.', params: { voicing: 2, strum: 24, push: 14, articulation: 160, lead: 30, dead: 15, tight: 35 } },
    { id: 'rnb', name: 'R&B', about: 'Clean small chords, close to the beat, with short dead strokes between them.', params: { voicing: 2, strum: 18, push: 6, mute: 15, dead: 25, tight: 65, articulation: 130 } },
    { id: 'clean', name: 'Clean electric', about: 'Quick, even strokes that stay out of the way.', params: { strum: 20, tight: 70, accent: 90, noise: 10 } },
    { id: 'jazz', name: 'Jazz', about: 'Four strings at a time, struck almost at once, with slurred lines.', params: { voicing: 2, strum: 12, articulation: 150, groove: 130, noise: 10 } },
    { id: 'rock', name: 'Rock rhythm', about: 'Root and fifth on the low strings, hard and together.', params: { voicing: 3, strum: 12, accent: 140, mute: 25, tight: 70, noise: 20 } },
    { id: 'muted', name: 'Muted picking', about: 'The palm rests on the strings, so the notes are short and woody.', params: { mute: 100, strum: 14, tight: 75, articulation: 30, noise: 0 } },
    { id: 'lead', name: 'Lead', about: 'A singing line higher on the neck, with bends, slides and vibrato.', params: { lead: 80, articulation: 150, phrase: 140, strum: 20, tight: 45 } },
  ],
  perform: (part) => playChords(part, { tunings: GUITAR_TUNINGS, top: 21, habits: { stray: 8, arch: 0.11 }, wound: 4 }),
};
