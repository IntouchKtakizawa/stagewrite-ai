// An electric piano: played like a piano with less pedal, and it barks when it is struck hard.
import { clamp, playOf } from '../human';
import { KEY_PARAMS as K, keyboard } from '../keyboard';
import type { Behaviour } from '../types';

/** Loudness from which the tine comes close enough to the pickup to bark. */
const BARK = 0.55;
export const keys: Behaviour = {
  id: 'keys', without: ['articulation'],
  params: [
    { id: 'bark', name: 'Bark on accents', min: 0, max: 150, def: 50, unit: '%', group: 'Hands' },
    { ...K.voicing, def: 80 }, K.inner, K.roll, K.rollspeed, K.legato, { ...K.pedal, def: 30 },
  ],
  presets: [
    { id: 'neo-soul', name: 'Neo-soul', about: 'Behind the beat, rolled, with inner notes that are only touched.', params: { bark: 60, voicing: 110, inner: 55, roll: 50, rollspeed: 26, pedal: 30, push: 16, groove: 180, tight: 40 } },
    { id: 'rnb', name: 'R&B', about: 'Smooth chords, a little late, with a soft middle.', params: { bark: 30, voicing: 110, inner: 30, roll: 20, legato: 35, pedal: 45, push: 9, groove: 140 } },
    { id: 'jazz', name: 'Jazz', about: 'Clear and dry, with accents that bite.', params: { bark: 80, inner: 15, roll: 8, rollspeed: 22, legato: -10, pedal: 10, accent: 135, groove: 150 } },
    { id: 'funk', name: 'Funk', about: 'Short, tight and hard: every accent barks.', params: { bark: 130, voicing: 60, legato: -50, pedal: 0, accent: 160, tight: 75, groove: 60 } },
    { id: 'ballad', name: 'Ballad', about: 'Warm and joined, with the pedal and hardly any bark.', params: { bark: 10, voicing: 110, roll: 20, rollspeed: 38, legato: 60, pedal: 75, phrase: 140, accent: 70 } },
  ],
  perform(part) {
    const bark = part.params.bark / 100;
    return keyboard(part, { spread: 5 }, (n, touch) => {
      const hard = clamp((n.vel - BARK) / (1 - BARK), 0, 1);
      if (!bark || !hard || !touch) return;
      n.vel = clamp(n.vel * (1 + 0.14 * bark * hard * touch), 0.02, 1);
      playOf(n).layer = clamp(n.vel + 0.25 * bark * hard * touch, 0.02, 1);
    });
  },
};
