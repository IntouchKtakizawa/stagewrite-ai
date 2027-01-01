import { family, M, ops, type PresetData } from './types';

const CAT = 'Drums and Percussion';

export const PERCUSSION: PresetData[] = [
  ...family(CAT, 'modal', 'tuned mallet modelled', { velocity: 80, fvel: 20, release: 0.6, spread: 35 }, 60, [
    ['marimba', 'Modelled marimba', 'wood warm', { model: M.marimba, bright: 44, mallet: 46, strike: 18 }],
    ['marimba-hard', 'Marimba with hard mallets', 'wood bright', { model: M.marimba, bright: 84, mallet: 88, strike: 45, ring: 80 }],
    ['marimba-bass', 'Modelled bass marimba', 'wood low', { model: M.marimba, bright: 6, mallet: 12, strike: 60, ring: 160}, 41],
    ['vibraphone', 'Modelled vibraphone', 'metal jazz', { model: M.vibes, bright: 40, mallet: 52, lfoAmp: 42, lfoRate: 5 }],
    ['vibraphone-dry', 'Vibraphone, motor off', 'metal clean', { model: M.vibes, bright: 60, mallet: 72, ring: 60, strike: 25 }],
    ['vibraphone-bowed', 'Bowed vibraphone', 'metal ambient', { model: M.vibes, bright: 18, mallet: 70, strike: 0, attack: 0.7, ring: 200, release: 1.5 }],
    ['xylophone', 'Modelled xylophone', 'wood sharp', { model: M.xylo, bright: 58, mallet: 88, strike: 34 }, 72],
    ['glockenspiel', 'Modelled glockenspiel', 'metal bright', { model: M.glock, bright: 48, mallet: 86, strike: 20 }, 79],
    ['kalimba', 'Modelled kalimba', 'africa soft', { model: M.thumb, bright: 42, mallet: 54, strike: 34 }, 67],
    ['kalimba-buzz', 'Buzzing kalimba', 'africa raw', { model: M.thumb, bright: 86, mallet: 90, strike: 60, drive: 60, ring: 70 }, 62],
    ['steel-pan', 'Modelled steel pan', 'caribbean', { model: M.pan, bright: 46, mallet: 56, warble: 0.05, strike: 20 }, 67],
    ['log-drum', 'Modelled log drum', 'wood africa', { model: M.log, bright: 46, mallet: 52, strike: 34, ring: 150 }, 55],
    ['balafon', 'Modelled balafon', 'wood africa buzz', { model: M.xylo, bright: 34, mallet: 60, strike: 70, ring: 70, drive: 45 }, 60],
    ['gamelan', 'Modelled gamelan', 'metal indonesia', { model: M.bronze, bright: 58, mallet: 74, strike: 26 }, 65],
    ['gamelan-low', 'Low gamelan gong', 'metal indonesia deep', { model: M.gong, bright: 16, mallet: 28, strike: 10, ring: 50 }, 41],
    ['dulcimer', 'Modelled hammered dulcimer', 'strings folk', { model: M.dulcimer, bright: 60, mallet: 84, strike: 20 }, 64],
    ['cimbalom', 'Modelled cimbalom', 'strings hungary', { model: M.dulcimer, bright: 84, mallet: 96, strike: 60, ring: 55, warble: 0.12 }, 57],
  ]),
  ...family(CAT, 'modal', 'percussion modelled', { velocity: 85, release: 0.5, spread: 20 }, 60, [
    ['perc-taiko', 'Modelled big drum', 'japan film low', { model: M.kettle, bright: 8, mallet: 14, strike: 95, ring: 70 }, 36],
    ['perc-hand-drum', 'Modelled hand drum', 'world dry', { model: M.kettle, bright: 60, mallet: 62, strike: 55, ring: 18 }, 53],
    ['perc-temple', 'Modelled temple blocks', 'wood asia short', { model: M.log, bright: 26, mallet: 88, strike: 30, ring: 17 }, 67],
    ['perc-pipe', 'Struck bamboo', 'wood world short', { model: M.xylo, bright: 14, mallet: 40, strike: 80, ring: 35 }, 62],
  ]),
  ...family(CAT, 'modal', 'bell', { velocity: 75, fvel: 14, release: 2 }, 60, [
    ['tubular-bells', 'Modelled tubular bells', 'metal orchestral', { model: M.tubular, bright: 46, mallet: 74, strike: 15 }],
    ['church-bell', 'Modelled church bell', 'metal big', { model: M.church, bright: 50, mallet: 70, strike: 20 }, 48],
    ['hand-bells', 'Modelled hand bells', 'metal christmas', { model: M.church, bright: 20, mallet: 80, ring: 55, strike: 12 }, 72],
    ['singing-bowl', 'Modelled singing bowl', 'metal calm', { model: M.bowl, bright: 34, mallet: 36, strike: 20 }, 55],
    ['glass-bells', 'Modelled glass bells', 'glass delicate', { model: M.glass, bright: 54, mallet: 86, strike: 10 }, 76],
    ['gong', 'Modelled gong', 'metal huge', { model: M.gong, bright: 72, mallet: 60, attack: 0.02, strike: 20 }, 43],
    ['bell-dust', 'Worn modelled bell', 'lo-fi boom_bap sampled_style', { model: M.box, bright: 34, mallet: 54, strike: 30, cutoff: 1900, drive: 46, warble: 0.1, lfoPitch: 0.14, lfoRate: 0.7, release: 0.8 }, 72],
  ]),
  ...family(CAT, 'fm', 'bell digital', { release: 1.2, velocity: 70 }, 67, [
    ['bell-fm', 'Digital bell', 'eighties bright', ops(0, [1, 80, 6], [3.5, 50, 4, 10], [1, 60, 5], [7, 34, 2])],
    ['bell-fm-ice', 'Ice bells', 'cold shimmer', { ...ops(0, [2, 70, 4], [7.07, 38, 2.4], [1, 60, 5], [5.19, 34, 1.5]), detune: 0.12, lfoPan: 50, lfoRate: 1.1 }],
    ['bell-fm-dark', 'Dark bell', 'film low', { ...ops(1, [1, 100, 8], [1.4, 50, 5, 20], [2.4, 34, 3], [0.71, 26, 6]) }, 48],
    ['bell-fm-alarm', 'Struck pipe', 'metal industrial', ops(1, [1, 100, 1.8], [2.76, 58, 1, 20], [5.4, 40, 0.4], [1.02, 34, 1.4])],
    ['bell-night', 'Dark trap bell', 'trap drill dark', { ...ops(0, [1, 90, 3.4], [2.76, 34, 1.6], [1, 60, 3], [5.4, 28, 0.5]), detune: 0.07, cutoff: 2400, fkey: 40, fvel: 14 }],
    ['bell-haunt', 'Haunted detuned bell', 'trap drill eerie detuned', { ...ops(0, [1, 90, 4], [3.01, 32, 2.4, 20], [2, 46, 3], [7.2, 30, 0.9]), detune: 0.3, lfoPitch: 0.16, lfoRate: 0.9, cutoff: 4400 }],
    ['bell-tiny', 'Tiny high bell', 'trap hyper bright short', { ...ops(4, [1, 90, 0.8], [3, 30, 0.5], [6.8, 26, 0.3], [11, 16, 0.14]), release: 0.5, tune: 12 }, 72],
    ['bell-neon', 'Wide eighties bell', 'synthwave eighties wide', { ...ops(0, [1, 80, 3], [4, 44, 1.5], [1, 74, 3], [4, 46, 1]), detune: 0.14, lfoPan: 50, lfoRate: 0.7 }],
    ['perc-fm-block', 'Digital wood block', 'short dry', ops(0, [1, 100, 0.16], [2.4, 44, 0.05], [2.7, 40, 0.08], [1.5, 40, 0.03]), 74],
    ['perc-fm-tom', 'Digital tuned drum', 'short low', { ...ops(0, [1, 100, 0.7], [0.5, 40, 0.12], [1.6, 40, 0.2], [1.3, 60, 0.05]) }, 45],
  ]),
];
