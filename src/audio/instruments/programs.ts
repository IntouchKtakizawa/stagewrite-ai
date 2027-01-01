// What a track is called in files for other programs: the name of its sound and the General MIDI programme nearest to it.
import type { Track } from '../../state/schema';
import { infoOf } from '../library/catalogue';
import { INSTRUMENT_INFO } from '../presets';
import { getPreset } from './presets';
import { STAND_INS } from '../../state/format';

/** Programmes, counted from 0, for the built-in sounds. The first line whose beginning fits counts, so exceptions come first. */
const PROGRAMS: readonly [program: number, ...starts: string[]][] = [
  // Keyboards
  [3, 'piano-honky', 'piano-tack'], [0, 'piano-'], [5, 'ep-glass', 'ep-ballad', 'ep-bell-keys', 'keys-digital', 'keys-choir-piano'], [4, 'ep-'], [6, 'harpsi-', 'clavichord'], [7, 'clav-'],
  [8, 'celesta', 'tine-bells'], [10, 'music-box', 'toy-piano'], [19, 'organ-pipe', 'organ-cathedral', 'organ-flutes', 'organ-reeds'], [17, 'organ-perc'], [18, 'organ-dirty'], [16, 'organ-'],
  [20, 'harmonium'], [21, 'accordion'], [22, 'melodica'], [80, 'keys-square', 'keys-chip'], [81, 'keys-'], [90, 'chords-'],
  // Guitars and other plucked strings
  [24, 'gtr-nylon', 'ukulele', 'lute', 'oud'], [25, 'gtr-steel', 'gtr-twelve', 'gtr-parlour', 'gtr-resonator', 'mandolin', 'bouzouki', 'pipa'], [26, 'gtr-jazzbox'], [28, 'gtr-funk', 'gtr-palm'],
  [29, 'gtr-crunch', 'gtr-lead'], [30, 'gtr-heavy', 'gtr-fuzz'], [31, 'gtr-harmonics'], [27, 'gtr-'], [104, 'sitar'], [105, 'banjo'], [106, 'shamisen'], [107, 'koto'],
  // Bass
  [32, 'bass-upright', 'bass-acoustic-gtr'], [33, 'bass-dust', 'bass-finger', 'bass-mute', 'bass-piano', 'bass-tines'], [34, 'bass-pick', 'bass-fuzz', 'bass-metal'], [35, 'bass-fretless'], [36, 'bass-slap'], [39, 'bass-fm-'], [38, 'bass-'],
  // Orchestra
  [44, 'strings-tremolo'], [45, 'strings-pluck'], [49, 'strings-warm', 'strings-muted', 'strings-swell'], [50, 'strings-machine', 'fm-strings'], [48, 'strings-'],
  [40, 'violin'], [41, 'viola'], [42, 'cello'], [43, 'contrabass'], [110, 'fiddle', 'erhu'],
  [59, 'trumpet-muted'], [56, 'trumpet'], [57, 'trombone'], [58, 'tuba'], [60, 'horn'], [62, 'brass-eighties', 'brass-neon', 'fm-brass'], [61, 'brass-'],
  [72, 'piccolo'], [73, 'flute', 'fm-flute'], [74, 'recorder', 'whistle'], [75, 'pan-flute'], [77, 'shakuhachi'], [79, 'ocarina'], [68, 'oboe'], [69, 'cor-anglais'], [70, 'bassoon'], [71, 'clarinet'], [64, 'sax-soprano'], [66, 'sax-tenor'], [109, 'bagpipe'],
  [53, 'choir-oo'], [54, 'voice-'], [52, 'choir-'], [46, 'harp'], [15, 'psaltery', 'dulcimer', 'cimbalom'], [47, 'timpani'],
  // Synthesisers
  [80, 'lead-square', 'lead-chip', 'lead-whistle', 'lead-soft', 'lead-theremin', 'lead-silk', 'pluck-square', 'pluck-chip'], [85, 'lead-voice'], [86, 'lead-fifth'], [87, 'lead-brassy'], [81, 'lead-'],
  [91, 'pad-voices', 'pad-night', 'pad-gloss'], [92, 'pad-glass', 'pad-polar', 'bowl-drone', 'glass-harp'], [93, 'pad-fm-metal'], [95, 'pad-sweep', 'pad-rise'], [89, 'pad-'], [108, 'pluck-fm-kalimba'], [81, 'pluck-', 'arp-'], [55, 'stab-orchestra'], [90, 'stab-'], [119, 'fx-swell'], [122, 'fx-wind', 'fx-surf', 'fx-rain', 'fx-hiss'], [103, 'fx-'],
  // Struck
  [11, 'vibraphone'], [13, 'xylophone'], [9, 'glockenspiel'], [108, 'kalimba'], [114, 'steel-pan'], [12, 'marimba', 'log-drum', 'balafon', 'gamelan'], [115, 'perc-temple', 'perc-pipe', 'perc-fm-block'], [116, 'perc-taiko'], [117, 'perc-'],
  [98, 'glass-bells', 'bell-fm-ice'], [14, 'tubular-bells', 'church-bell', 'hand-bells', 'singing-bowl', 'gong', 'bell-'],
];
export const programOfPreset = (id: string): number | undefined => PROGRAMS.find(([, ...starts]) => starts.some((s) => id.startsWith(s)))?.[0];

/** `program` is counted from 0, and null for a kit, whose notes are drums. */
export function soundOf({ instrument, patch }: Pick<Track, 'instrument' | 'patch'>): { name: string; program: number | null } {
  const { label, gm } = INSTRUMENT_INFO[instrument];
  if (!patch) return { name: label, program: gm };
  const name = patch.name.trim() || label;
  if (patch.type === 'pads') return { name, program: null };
  if (patch.type === 'samples' && STAND_INS[patch.set]) return { name, program: INSTRUMENT_INFO[STAND_INS[patch.set]].gm };
  // Recorded instruments know their own programme. Those on the keys of a kit belong on the channel for drums.
  const info = patch.type === 'samples' ? infoOf(patch.set) : undefined;
  if (info) return { name, program: info.family === 'drums' || info.like === 'drums' ? null : info.gm };
  return { name, program: (patch.type === 'synth' ? programOfPreset(getPreset(patch.preset).id) : undefined) ?? gm };
}
