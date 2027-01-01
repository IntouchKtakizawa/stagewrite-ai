// A pianist with two hands and two feet.
import { clamp, playOf } from '../human';
import { KEY_PARAMS as K, keyboard } from '../keyboard';
import type { Behaviour } from '../types';

export const piano: Behaviour = {
  id: 'piano', without: ['articulation'],
  params: [
    K.voicing, K.inner, K.lead, K.roll, K.rollspeed, K.legato, K.pedal,
    { id: 'soft', name: 'Soft pedal', min: 0, max: 100, def: 0, unit: '%', group: 'Pedals' },
    { id: 'pedalnoise', name: 'Sound of the pedals', min: 0, max: 100, def: 40, unit: '%', group: 'Pedals' },
  ],
  presets: [
    { id: 'classical', name: 'Classical', about: 'Joined lines, a singing melody and wide phrases. The pedal changes with the harmony.', params: { voicing: 140, lead: 14, legato: 60, pedal: 75, phrase: 150, accent: 80, timing: 110 } },
    { id: 'cinematic', name: 'Cinematic', about: 'Slow and wide: full pedal, some rolled chords and a soft touch.', params: { voicing: 120, lead: 12, roll: 35, rollspeed: 42, legato: 70, pedal: 100, soft: 25, phrase: 160, push: 4 } },
    { id: 'jazz', name: 'Jazz', about: 'Little pedal, clear accents off the beat, and a chord rolled now and then.', params: { voicing: 110, inner: 20, lead: 4, roll: 10, rollspeed: 22, legato: -10, pedal: 20, accent: 130, groove: 150, push: 5 } },
    { id: 'indie', name: 'Indie', about: 'Plain and close: even chords, some pedal, and the noises of the instrument.', params: { voicing: 60, lead: 3, pedal: 55, soft: 30, pedalnoise: 80, phrase: 80, timing: 115 } },
    { id: 'neo-soul', name: 'Neo-soul', about: 'Behind the beat, with rolled chords and inner notes that are only touched.', params: { voicing: 120, inner: 55, lead: 0, roll: 50, rollspeed: 26, legato: 10, pedal: 35, push: 16, groove: 180, tight: 40 } },
    { id: 'rnb', name: 'R&B', about: 'Smooth and a little late, with a few rolled chords.', params: { voicing: 120, inner: 30, lead: 4, roll: 25, rollspeed: 30, legato: 35, pedal: 55, push: 9, groove: 140 } },
    { id: 'intimate', name: 'Intimate and soft', about: 'Close to the keys with the soft pedal down. Every chord is laid, not struck.', params: { voicing: 130, inner: 25, lead: 16, roll: 15, rollspeed: 45, legato: 50, pedal: 80, soft: 80, accent: 50, tight: 35, pedalnoise: 70 } },
  ],
  perform(part) {
    const soft = part.params.soft / 100, felt = part.info?.articulations.includes('soft');
    return keyboard(part, {}, (n, touch) => {
      if (!soft) return;
      const play = playOf(n);
      // The hammers meet the strings with softer felt: darker, and only a little quieter.
      if (felt && soft >= 0.5 && !play.art) play.art = 'soft'; else play.layer = clamp(n.vel * (1 - 0.35 * soft), 0.02, 1);
      n.vel = clamp(n.vel * (1 - 0.14 * soft * touch), 0.02, 1);
    });
  },
};
