import { B, F, family, M, ops, W, type PresetData } from './types';

const CAT = 'Bass';

/** dB above the other presets that an 808 starts with. They are all as loud as each other to the ear, and a deep sine needs far more level for that beside a kit. */
export const BOOM = 12;

export const BASSES: PresetData[] = [
  ...family(CAT, 'string', 'bass electric modelled', { release: 0.07, velocity: 70, fvel: 30, pickup: 14 }, 36, [
    ['bass-finger', 'Modelled finger bass', 'warm pop', { ring: 5, tone: 50, pick: 34, pluck: 20, pickup: 18, cutoff: 2400 }],
    ['bass-pick', 'Modelled picked bass', 'rock bright', { ring: 5, tone: 74, pick: 78, pluck: 10, pickup: 24, scrape: 25, drive: 15, cutoff: 3000 }],
    ['bass-slap', 'Modelled slap bass', 'funk percussive', { ring: 2, tone: 88, pick: 100, pluck: 4, pickup: 8, scrape: 95, stiff: 26, drive: 20 }],
    ['bass-mute', 'Muted flatwound bass', 'soul short', { ring: 0.8, tone: 24, pick: 30, pluck: 16, pickup: 24, cutoff: 1300 }],
    ['bass-fretless', 'Fretless bass', 'smooth jazz', { ring: 6, tone: 42, pick: 26, pluck: 30, pickup: 9, attack: 0.02, lfoPitch: 0.16, lfoRate: 5, lfoDelay: 0.4, glide: 0.06, fenv: 12, cutoff: 900, reso: 6, fattack: 0.08, fdecay: 0.5 }],
    ['bass-upright', 'Modelled upright bass', 'jazz acoustic', { ring: 1.6, tone: 34, pick: 24, pluck: 22, pickup: 0, body: B.upright, bodyMix: 80, scrape: 22 }],
    ['bass-upright-slap', 'Slapped upright bass', 'rockabilly acoustic', { ring: 1.1, tone: 46, pick: 86, pluck: 8, pickup: 0, body: B.upright, bodyMix: 90, scrape: 100 }],
    ['bass-fuzz', 'Fuzz bass', 'rock dirty', { ring: 9, tone: 72, pick: 60, pluck: 12, pickup: 12, drive: 90, cutoff: 3000, velocity: 25 }],
    ['bass-metal', 'Clanking metal bass', 'metal bright', { ring: 7, tone: 95, pick: 95, pluck: 6, pickup: 5, drive: 48, stiff: 18, cutoff: 7000 }],
    ['bass-acoustic-gtr', 'Acoustic bass guitar', 'folk acoustic', { ring: 3, tone: 60, pick: 50, pluck: 16, pickup: 0, body: B.steel, bodyMix: 85 }],
  ]),
  ...family(CAT, 'analog', 'bass synth', { attack: 0.003, release: 0.07, velocity: 60, voices: 1, fkey: 30 }, 36, [
    ['bass-sub', 'Pure sub', 'sub clean', { osc1: W.sine, fvel: 0, attack: 0.008 }, 33],
    ['bass-sub-warm', 'Warm sub', 'sub round', { osc1: W.saw, cutoff: 750, drive: 40, attack: 0.006 }, 33],
    ['bass-boom', 'Long boom bass', '808 trap hip-hop sub', { osc1: W.sine, pitchEnv: 24, pitchTime: 0.05, drive: 55, decay: 2.8, sustain: 0, release: 0.4, glide: 0.08 }, 31],
    ['bass-boom-dirty', 'Distorted boom bass', '808 trap loud', { osc1: W.sine, pitchEnv: 30, pitchTime: 0.04, drive: 88, decay: 2, sustain: 0, release: 0.3, glide: 0.1 }, 31],
    ['bass-boom-deep', 'Deep soft boom bass', '808 trap sub slow', { osc1: W.sine, pitchEnv: 12, pitchTime: 0.09, drive: 18, attack: 0.004, decay: 4.5, sustain: 0, release: 0.6, glide: 0.12, fvel: 0 }, 29],
    ['bass-boom-short', 'Short punchy boom bass', '808 drill tight', { osc1: W.sine, osc2: W.tri, mix: 30, pitchEnv: 36, pitchTime: 0.03, drive: 45, decay: 0.7, sustain: 0, release: 0.12, noise: 3 }, 33],
    ['bass-boom-bright', 'Boom bass for small speakers', '808 trap overtones', { osc1: W.sine, osc2: W.saw, semi2: 12, mix: 60, pitchEnv: 24, pitchTime: 0.04, drive: 40, cutoff: 2600, fenv: 24, fdecay: 0.6, decay: 2.2, sustain: 0, release: 0.3, glide: 0.08 }, 33],
    ['bass-boom-slide', 'Sliding boom bass', '808 drill glide', { osc1: W.tri, pitchEnv: 19, pitchTime: 0.06, drive: 62, cutoff: 900, decay: 3.2, sustain: 25, release: 0.35, glide: 0.22, voices: 1 }, 31],
    ['bass-round', 'Round analogue bass', 'warm classic', { osc1: W.saw, sub: 60, cutoff: 420, fenv: 22, fdecay: 0.3, fsustain: 30, decay: 0.8, sustain: 70 }],
    ['bass-funk-synth', 'Funk synth bass', 'funk punchy', { osc1: W.saw, osc2: W.square, semi2: -12, mix: 40, cutoff: 300, reso: 9, fenv: 38, fdecay: 0.17, decay: 0.5, sustain: 50 }],
    ['bass-acid-saw', 'Squelching saw bass', 'acid dance', { osc1: W.saw, cutoff: 240, reso: 20, fenv: 46, fdecay: 0.24, decay: 0.5, sustain: 40, glide: 0.06, drive: 35 }],
    ['bass-acid-square', 'Squelching square bass', 'acid dance hollow', { osc1: W.square, cutoff: 320, reso: 21, fenv: 36, fdecay: 0.12, decay: 0.3, sustain: 25, glide: 0.05 }],
    ['bass-pulse', 'Eighties pulse bass', 'eighties synthwave', { osc1: W.pulse25, osc2: W.saw, fine2: 0.08, mix: 50, cutoff: 750, fenv: 24, fdecay: 0.2, decay: 0.45, sustain: 35 }],
    ['bass-wide', 'Wide detuned bass', 'edm big', { osc1: W.saw, unison: 5, detune: 0.18, width: 45, sub: 90, cutoff: 1500, fenv: 16, fdecay: 0.3 }],
    ['bass-reese', 'Slow beating bass', 'drum_and_bass dark', { osc1: W.saw, osc2: W.saw, fine2: 0.22, mix: 50, sub: 50, cutoff: 900, lfoFilter: 9, lfoRate: 0.3, release: 0.15 }],
    ['bass-reese-notch', 'Phasing dark bass', 'drum_and_bass movement', { osc1: W.saw, osc2: W.square, fine2: 0.17, mix: 50, sub: 60, ftype: F.notch, cutoff: 500, lfoFilter: 26, lfoRate: 0.5, drive: 40 }],
    ['bass-wobble', 'Wobble bass', 'dubstep movement', { osc1: W.saw, osc2: W.square, semi2: -12, mix: 45, sub: 50, cutoff: 420, reso: 12, lfoFilter: 34, lfoRate: 3, drive: 45 }],
    ['bass-growl', 'Growling vowel bass', 'dubstep aggressive', { osc1: W.ah, osc2: W.grit, mix: 40, lfoMix: 100, lfoRate: 5.5, drive: 70, sub: 40, cutoff: 3800, lfoFilter: 14 }],
    ['bass-grit', 'Digital grit bass', 'electro harsh', { osc1: W.grit, sub: 55, cutoff: 2200, fenv: 20, fdecay: 0.14, reso: 7, decay: 0.6, sustain: 60, drive: 30 }],
    ['bass-house', 'House pluck bass', 'house short', { osc1: W.square, osc2: W.sine, mix: 40, cutoff: 380, fenv: 30, fdecay: 0.09, decay: 0.28, sustain: 0, reso: 15 }],
    ['bass-garage', 'Garage organ bass', 'garage house', { osc1: W.mellow, osc2: W.sine, semi2: 12, mix: 25, decay: 0.55, sustain: 20, release: 0.08, drive: 15 }],
    ['bass-techno', 'Rolling techno bass', 'techno dark', { osc1: W.saw, sub: 80, cutoff: 170, reso: 7, fenv: 20, fdecay: 0.08, decay: 0.2, sustain: 0, drive: 55 }],
    ['bass-trance', 'Trance offbeat bass', 'trance bright', { osc1: W.saw, osc2: W.pulse25, mix: 45, unison: 3, detune: 0.1, width: 30, sub: 70, cutoff: 1100, fenv: 34, fdecay: 0.13, decay: 0.32, sustain: 15 }],
    ['bass-chip', 'Chip bass', 'retro games', { osc1: W.tri, fvel: 0, velocity: 15, release: 0.02, drive: 10, osc2: W.pulse10, mix: 38}],
    ['bass-pwm', 'Moving pulse bass', 'analogue thick', { osc1: W.pulse10, osc2: W.square, mix: 50, lfoMix: 100, lfoRate: 1.3, lfoShape: 1, sub: 45, cutoff: 1600 }],
    ['bass-noise', 'Breathing noise bass', 'experimental', { osc1: W.sine, noise: 60, cutoff: 700, reso: 14, fkey: 100, decay: 0.7, sustain: 45, sub: 40 }],
    ['bass-three-osc', 'Thick three-oscillator bass', 'classic progressive', { osc1: W.saw, osc2: W.pulse25, semi2: -12, fine2: 0.05, mix: 50, unison: 2, detune: 0.06, width: 0, sub: 40, cutoff: 620, reso: 6, fenv: 28, fdecay: 0.7, fsustain: 45, glide: 0.04 }],
    ['bass-rubber', 'Rubber bass', 'funk elastic', { osc1: W.saw, osc2: W.square, mix: 60, cutoff: 320, reso: 15, fenv: 32, fattack: 0.07, fdecay: 0.18, decay: 0.5, sustain: 40, pitchEnv: -9, pitchTime: 0.05 }],
    ['bass-rave', 'Falling rave bass', 'rave nineties', { osc1: W.pulse25, osc2: W.saw, semi2: -12, mix: 50, unison: 5, detune: 0.36, width: 60, pitchEnv: -9, pitchTime: 0.2, cutoff: 3600, lfoPitch: 0.2, lfoRate: 6 }],
  ]),
  ...family(CAT, 'fm', 'bass synth digital', { attack: 0.002, release: 0.07, velocity: 65, voices: 1 }, 36, [
    ['bass-fm-solid', 'Solid digital bass', 'eighties punchy', ops(0, [1, 100, 3], [1, 50, 0.6, 20], [1, 25, 0.5], [5, 40, 0.09])],
    ['bass-fm-slap', 'Digital slap bass', 'eighties funk', ops(1, [1, 100, 1.6], [2, 50, 0.4, 10], [7, 44, 0.06], [1, 44, 0.9, 20])],
    ['bass-fm-wood', 'Digital wood bass', 'acoustic imitation', ops(0, [1, 100, 0.7], [0.5, 44, 0.3], [2, 40, 0.2], [5.3, 66, 0.09])],
    ['bass-fm-metal', 'Metallic digital bass', 'electro harsh', { ...ops(1, [1, 100, 2, 60], [1.41, 44, 0.7, 40], [3, 38, 0.5, 30], [5.2, 26, 0.3, 20]), drive: 20 }],
    ['bass-fm-growl', 'Growling digital bass', 'neuro aggressive', { ...ops(5, [1, 100, 9, 100], [1, 66, 9, 90], [2, 40, 1.2, 40], [0.5, 60, 9, 100]), lfoFilter: 22, lfoRate: 2.4, cutoff: 1500, drive: 45, reso: 6 }],
    ['bass-fm-hollow', 'Hollow digital bass', 'house deep', { ...ops(0, [1, 100, 1.4, 25], [2, 36, 0.6, 40], [0.5, 60, 1.6, 30], [2, 20, 0.4]), cutoff: 1400 }],
    ['bass-fm-donk', 'Knocking bass', 'dance percussive', ops(0, [1, 100, 0.35], [1, 62, 0.09], [2, 40, 0.09], [3, 56, 0.05])],
  ]),
  ...family(CAT, 'modal', 'bass keys', { release: 0.12, velocity: 75, fvel: 30 }, 36, [
    ['bass-piano', 'Modelled piano bass', 'keys low', { model: M.grand, bright: 60, mallet: 60, strike: 25, ring: 40 }, 33],
    ['bass-tines', 'Tine keyboard bass', 'sixties round', { model: M.tines, bright: 78, mallet: 84, ring: 60, drive: 45}],
    ['bass-log', 'Hollow log bass', 'world percussive', { model: M.log, bright: 78, ring: 280, mallet: 50, strike: 90, drive: 30 }],
  ]),
];
