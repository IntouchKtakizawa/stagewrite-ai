import { B, F, family, type PresetData } from './types';

const CAT = 'Guitars';

export const GUITARS: PresetData[] = [
  ...family(CAT, 'string', 'guitar acoustic modelled', { release: 0.12, velocity: 80, fvel: 34 }, 55, [
    ['gtr-nylon', 'Modelled nylon guitar', 'classical warm', { ring: 3.2, tone: 46, pick: 34, pluck: 26, body: B.classical, bodyMix: 60, scrape: 8 }],
    ['gtr-nylon-bright', 'Nylon guitar near the bridge', 'classical thin', { ring: 2.6, tone: 60, pick: 58, pluck: 6, body: B.classical, bodyMix: 45, scrape: 12 }],
    ['gtr-steel', 'Modelled steel guitar', 'folk bright', { ring: 5.5, tone: 84, pick: 68, pluck: 14, body: B.steel, bodyMix: 80, scrape: 22, stiff: 16}],
    ['gtr-steel-soft', 'Fingered steel guitar', 'folk soft', { ring: 4.5, tone: 62, pick: 40, pluck: 28, body: B.steel, bodyMix: 60, scrape: 6 }],
    ['gtr-twelve', 'Modelled twelve-string', 'folk shimmer wide', { ring: 5, tone: 82, pick: 76, pluck: 12, octave: 70, course: 0.09, body: B.steel, bodyMix: 45, scrape: 18 }],
    ['gtr-parlour', 'Modelled parlour guitar', 'blues small', { ring: 1.9, tone: 56, pick: 60, pluck: 20, body: B.small, bodyMix: 80, scrape: 24 }],
    ['ukulele', 'Modelled ukulele', 'happy small', { ring: 1.1, tone: 50, pick: 42, pluck: 30, body: B.small, bodyMix: 85, scrape: 12 }, 67],
    ['mandolin', 'Modelled mandolin', 'folk double', { ring: 1.4, tone: 80, pick: 86, pluck: 10, course: 0.14, body: B.small, bodyMix: 60, scrape: 30 }, 72],
    ['banjo', 'Modelled banjo', 'bluegrass twang', { ring: 0.8, tone: 74, pick: 92, pluck: 8, body: B.skin, bodyMix: 100, scrape: 30 }, 62],
    ['gtr-resonator', 'Modelled resonator guitar', 'blues metal', { ring: 3, tone: 84, pick: 80, pluck: 9, body: B.gourd, bodyMix: 90, scrape: 20, stiff: 14 }],
    ['gtr-dust', 'Worn nylon guitar', 'lo-fi boom_bap trap sampled_style', { ring: 1.7, tone: 42, pick: 48, pluck: 24, body: B.classical, bodyMix: 70, cutoff: 1400, drive: 42, course: 0.06, lfoPitch: 0.1, lfoRate: 0.8 }],
  ]),
  ...family(CAT, 'string', 'guitar electric modelled', { release: 0.1, velocity: 75, fvel: 30, pickup: 12, body: B.none }, 55, [
    ['gtr-clean', 'Modelled clean electric', 'clean pop', { ring: 6, tone: 70, pick: 66, pluck: 20, pickup: 26, cutoff: 5200 }],
    ['gtr-neck', 'Neck pickup electric', 'clean warm blues', { ring: 6, tone: 66, pick: 46, pluck: 22, pickup: 30, cutoff: 3600 }],
    ['gtr-twang', 'Bridge pickup twang', 'country bright', { ring: 4, tone: 90, pick: 90, pluck: 7, pickup: 6, scrape: 25 }],
    ['gtr-jazzbox', 'Modelled jazz guitar', 'jazz warm', { ring: 2.6, tone: 40, pick: 34, pluck: 30, pickup: 34, body: B.arched, bodyMix: 60, cutoff: 1900, fkey: 40 }],
    ['gtr-funk', 'Muted funk guitar', 'funk short', { ring: 0.35, tone: 72, pick: 82, pluck: 12, pickup: 10, scrape: 40 }],
    ['gtr-palm', 'Palm-muted guitar', 'rock short', { ring: 0.5, tone: 36, pick: 62, pluck: 8, pickup: 9, drive: 52, cutoff: 3200, scrape: 30 }, 45],
    ['gtr-tremolo', 'Tremolo guitar', 'surf vintage', { ring: 5, tone: 56, pick: 62, pluck: 14, pickup: 38, lfoAmp: 100, lfoRate: 5.6, lfoShape: 1 }],
    ['gtr-chorus', 'Doubled clean guitar', 'eighties wide', { ring: 7, tone: 84, pick: 70, pluck: 18, pickup: 20, course: 0.13, lfoPan: 45, lfoRate: 0.7 }],
    ['gtr-wah', 'Wah guitar', 'funk filter', { ring: 1.4, tone: 88, pick: 86, pluck: 12, pickup: 8, ftype: F.bp, cutoff: 480, reso: 11, fenv: 30, fattack: 0.05, fdecay: 0.35 }],
    ['gtr-crunch', 'Crunch guitar', 'rock dirty', { ring: 7, tone: 78, pick: 74, pluck: 14, pickup: 13, drive: 46, cutoff: 4800, velocity: 45 }, 50],
    ['gtr-lead', 'Singing lead guitar', 'rock solo sustain', { ring: 14, tone: 74, pick: 60, pluck: 24, pickup: 22, drive: 82, cutoff: 2800, velocity: 30, lfoPitch: 0.28, lfoRate: 5.4, lfoDelay: 0.7, reso: 6 }, 67],
    ['gtr-heavy', 'Heavy distorted guitar', 'metal loud', { ring: 12, tone: 82, pick: 84, pluck: 10, pickup: 8, drive: 100, cutoff: 4300, reso: 3, velocity: 20, course: 0.05 }, 43],
    ['gtr-fuzz', 'Fuzz guitar', 'sixties psychedelic', { ring: 10, tone: 92, pick: 70, pluck: 20, pickup: 26, drive: 94, cutoff: 9000, velocity: 15 }, 55],
    ['gtr-swell', 'Swelling guitar', 'ambient pad', { ring: 16, tone: 72, pick: 50, pluck: 24, pickup: 24, attack: 0.7, release: 1.2, lfoPitch: 0.08, lfoRate: 0.8, course: 0.08 }],
    ['gtr-harmonics', 'Guitar harmonics', 'bell delicate', { ring: 6, tone: 88, pick: 88, pluck: 50, pickup: 50, tune: 12, ftype: F.hp, cutoff: 700 }],
    ['gtr-baritone', 'Baritone guitar', 'low western', { ring: 7, tone: 52, pick: 76, pluck: 10, pickup: 7, lfoAmp: 30, lfoRate: 4.4, stiff: 10, drive: 28 }, 40],
  ]),
  ...family(CAT, 'string', 'world plucked modelled', { release: 0.15, velocity: 80, fvel: 28 }, 60, [
    ['sitar', 'Synth sitar', 'india buzz', { ring: 6, tone: 94, pick: 92, pluck: 5, stiff: 34, body: B.gourd, bodyMix: 85, octave: 30, course: 0.05, drive: 30, lfoPitch: 0.1, lfoRate: 4 }, 57],
    ['koto', 'Modelled koto', 'japan', { ring: 2.6, tone: 66, pick: 82, pluck: 8, body: B.harp, bodyMix: 60, scrape: 16 }, 64],
    ['shamisen', 'Modelled shamisen', 'japan sharp', { ring: 0.45, tone: 54, pick: 100, pluck: 5, body: B.skin, bodyMix: 85, scrape: 60, stiff: 32}, 58],
    ['oud', 'Modelled oud', 'middle_east', { ring: 1.5, tone: 44, pick: 56, pluck: 14, course: 0.07, body: B.classical, bodyMix: 85, scrape: 18 }, 50],
    ['lute', 'Modelled lute', 'renaissance', { ring: 1.9, tone: 56, pick: 36, pluck: 18, course: 0.06, octave: 25, body: B.small, bodyMix: 50 }, 57],
    ['pipa', 'Modelled pipa', 'china bright', { ring: 1.2, tone: 78, pick: 94, pluck: 7, body: B.gourd, bodyMix: 60, scrape: 26, lfoPitch: 0.16, lfoRate: 6 }, 64],
    ['bouzouki', 'Modelled bouzouki', 'greece double', { ring: 2.4, tone: 86, pick: 84, pluck: 9, course: 0.1, octave: 45, body: B.small, bodyMix: 40, scrape: 22 }, 57],
  ]),
];
