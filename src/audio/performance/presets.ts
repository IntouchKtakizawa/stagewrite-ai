// Ways of playing that suit every instrument: from a machine to a stage. An instrument has its own beside these.
export interface StylePreset {
  /** Saved in songs. Never rename one. */
  id: string;
  name: string;
  about: string;
  /** What differs from the defaults of the family. */
  params: Readonly<Record<string, number>>;
}
export const SHARED_PRESETS: readonly StylePreset[] = [
  { id: 'quantized', name: 'Quantized', about: 'Exactly as written, with one loudness for each written one.', params: { human: 0, groove: 0, accent: 0, phrase: 0 } },
  { id: 'tight', name: 'Tight studio', about: 'A session player with a click: small differences, firmly in time.', params: { human: 55, tight: 85 } },
  { id: 'natural', name: 'Natural', about: 'A good player who listens to the song.', params: {} },
  { id: 'relaxed', name: 'Laid back', about: 'A little behind the beat, with softer accents.', params: { human: 115, push: 12, tight: 35, accent: 80 } },
  { id: 'eager', name: 'On top', about: 'A little ahead of the beat, with strong accents.', params: { human: 105, push: -8, accent: 130 } },
  { id: 'live', name: 'Live on stage', about: 'Wider timing and dynamics, as on a night out.', params: { human: 150, tight: 25, accent: 130, phrase: 130 } },
];
