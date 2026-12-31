// A tuner to put on a channel: it listens, shows the note and can keep the channel quiet meanwhile.
import { Smooth } from './dsp';
import { hzToMidi, listen, PitchTracker } from './kernels/pitch';
import type { KernelEffect } from './types';

export const tunerFx: KernelEffect = {
  id: 'tuner', name: 'Tuner', category: 'Metering', about: 'Shows the note that is played. The sound goes through unchanged, or not at all while you tune.',
  params: [
    { id: 'mute', name: 'While tuning', min: 0, max: 1, def: 0, unit: '', options: ['Sound on', 'Silent'] },
    { id: 'a4', name: 'Concert pitch', min: 415, max: 466, def: 440, unit: 'Hz', step: 1 },
  ],
  // The pitch as a MIDI note with its fraction, 0.01 being one cent, or 0 while there is none.
  meter: { name: 'Pitch (MIDI note, 0 for none)', unit: '', min: 0, max: 96 },
  create(sr) {
    // From the low B of a five-string bass up to the highest guitar frets.
    const tracker = new PitchTracker(sr, 27, 1400, 1024), level = new Smooth(sr), mid = new Float32Array(128);
    let shown = 0, a4 = 440;
    return {
      process(inL, inR, outL, outR, n, p) {
        a4 = p.a4;
        listen(inL, inR, mid, n);
        if (tracker.push(mid, n)) {
          const heard = tracker.voiced ? hzToMidi(sr / tracker.period) : 0;
          // Steady while a note rings, at once when another one is played.
          shown = heard && shown && Math.abs(heard - shown) < 0.5 ? shown + (heard - shown) * 0.3 : heard;
        }
        const target = p.mute >= 0.5 ? 0 : 1;
        for (let i = 0; i < n; i++) { const g = level.next(target); outL[i] = inL[i] * g; outR[i] = inR[i] * g; }
      },
      meter: () => (shown ? shown - 12 * Math.log2(a4 / 440) : 0),
    };
  },
};
