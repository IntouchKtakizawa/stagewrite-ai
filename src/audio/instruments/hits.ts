// Recorded drums and percussion. A pad names one thing that is struck, `hit:<name>`, and how hard it is
// played says which of its recordings is heard. So a song holds one name for each pad, as it does for
// the synthesised drums, and a pad that is given another sound has nothing left over from this one.
import { PAD_DEFAULTS, type Pad, type PadsPatch } from '../../state/daw';
import { KITS } from './kits';
import { HIT_FILES } from './recorded-files';

interface Hit {
  name: string;
  /** Loudness at full velocity, as tests/audio/measure.ts measures it: that of the same piece of the dry studio kit. Claps are lower, because a real one has a higher peak for its loudness. */
  level: number;
  /** Velocity, 1..127, up to which each recording answers, softest first. The last one takes the rest. */
  upTo?: readonly number[];
  /** What StageWrite 4 is to play instead. It has the synthesised drums only. */
  like: string;
}
const shakes: [id: string, name: string][] = [['double-down', 'Shaker down'], ['double-up', 'Shaker up'], ['high-down', 'Fast shaker down'], ['high-up', 'Fast shaker up'], ['low-down', 'Low shaker down'], ['low-up', 'Low shaker up'], ['slap', 'Shaker slap']];

/** Saved in songs by these names: never rename one. */
export const HITS: Readonly<Record<string, Hit>> = {
  kick: { name: 'Recorded kick', level: -12.8, upTo: [40, 75, 108], like: 'studio-kick' },
  snare: { name: 'Recorded snare', level: -16.1, upTo: [50, 96], like: 'studio-snare' },
  'snare-rim': { name: 'Recorded rim shot', level: -16.1, like: 'studio-snare2' },
  'cross-stick': { name: 'Recorded cross stick', level: -22.6, like: 'studio-rim' },
  'hat-closed': { name: 'Recorded closed hat', level: -23.9, upTo: [40, 75, 108], like: 'studio-hat' },
  'hat-half': { name: 'Recorded half-open hat', level: -22.5, like: 'studio-open' },
  'hat-open': { name: 'Recorded open hat', level: -21.6, like: 'studio-open' },
  'hat-pedal': { name: 'Recorded pedal hat', level: -26.9, like: 'studio-pedal' },
  ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((i): [string, Hit] => [`clap-${i}`, { name: `Recorded clap ${i}`, level: -19, like: 'studio-clap' }])),
  ...Object.fromEntries(shakes.flatMap(([id, name]) => [1, 2].map((i): [string, Hit] => [`shaker-${id}-${i}`, { name: `${name} ${i}`, level: -25, like: 'hands-shaker' }]))),
};

const PREFIX = 'hit:';
const nameIn = (ref: string) => (ref.startsWith(PREFIX) && Object.hasOwn(HITS, ref.slice(PREFIX.length)) ? ref.slice(PREFIX.length) : null);
export const isHit = (ref: string) => nameIn(ref) !== null;
/** Its recordings as `sample:` sounds, softest first. Empty for anything else. */
export const takesOf = (ref: string): string[] => { const n = nameIn(ref); return n ? HIT_FILES[n].files.map((f) => `sample:${f}`) : []; };

/** The recording that answers a pad struck this hard (0..1), with the factor that puts its level in line with the others. Every other sound is itself. */
export function takeFor(ref: string, vel: number): { sound: string; gain: number } {
  const n = nameIn(ref);
  if (!n) return { sound: ref, gain: 1 };
  const { files, louds } = HIT_FILES[n], { upTo = [], level } = HITS[n], v = Math.round(vel * 127), found = upTo.findIndex((most) => v <= most), i = found < 0 ? files.length - 1 : found;
  return { sound: `sample:${files[i]}`, gain: 10 ** ((level - louds[i]) / 20) };
}
/** The synthesised drum nearest to a recorded one. Other sounds as they are. */
export const synthesisedFor = (ref: string): string => { const n = nameIn(ref); return n ? `drum:${HITS[n].like}` : ref; };

export interface RecordedKit { id: string; name: string; about: string; tags: readonly string[]; patch: PadsPatch }
const pad = (note: number, hit: string, name: string, more: Partial<Pad> = {}): Pad => ({ ...PAD_DEFAULTS, note, name, sound: `hit:${hit}`, ...more });
/** Pieces of the dry studio kit, for what was not recorded. */
const made = (...notes: number[]): Pad[] => KITS[0].pieces.filter((p) => notes.includes(p.note)).map((p) => ({ ...PAD_DEFAULTS, note: p.note, name: p.name, sound: `drum:${p.key}`, ...p.pad }));
const hat: Partial<Pad> = { choke: 1 }, order = (pads: Pad[]) => pads.sort((a, b) => a.note - b.note);

export const RECORDED_KITS: readonly RecordedKit[] = [
  {
    id: 'recorded', name: 'Recorded acoustic kit',
    about: 'Recorded: kick, snare, rim shot, cross stick, hi-hats, clap and shaker. Kick, snare and closed hat change their sound with how hard they are played. Made by StageWrite: toms, cymbals, tambourine and cowbell.',
    tags: ['drum kit', 'acoustic', 'recorded', 'natural', 'pop', 'rock'],
    patch: { type: 'pads', name: 'Recorded acoustic kit', pads: order([
      // A second kick is the same drum, a little lower.
      pad(35, 'kick', 'Kick 2', { pitch: -1.5 }), pad(36, 'kick', 'Kick'), pad(37, 'cross-stick', 'Cross stick'), pad(38, 'snare', 'Snare'), pad(39, 'clap-4', 'Clap'), pad(40, 'snare-rim', 'Rim shot'),
      pad(42, 'hat-closed', 'Closed hat', hat), pad(44, 'hat-pedal', 'Pedal hat', hat), pad(46, 'hat-open', 'Open hat', hat), pad(70, 'shaker-double-down-2', 'Shaker', { pan: 0.3 }),
      // General MIDI has no half-open hat. This is the key on which most electronic kits send one.
      pad(26, 'hat-half', 'Half-open hat', hat), ...made(41, 43, 45, 48, 49, 51, 53, 54, 56),
    ]) },
  },
  {
    id: 'recorded-hands', name: 'Recorded claps and shaker', about: 'Six claps and fourteen strokes of a small shaker, each on a key of its own, so that a part can take turns between them. All of them are recordings.',
    tags: ['percussion', 'recorded', 'natural', 'clap', 'shaker'],
    patch: { type: 'pads', name: 'Recorded claps and shaker', pads: [
      ...[1, 2, 3, 4, 5, 6].map((i) => pad(35 + i, `clap-${i}`, `Clap ${i}`, { pan: [0, -0.15, 0.15, -0.05, 0.2, -0.2][i - 1] })),
      ...shakes.flatMap(([id, name], k) => [1, 2].map((i) => pad(42 + k * 2 + i - 1, `shaker-${id}-${i}`, `${name} ${i}`, { pan: 0.15 }))),
    ] },
  },
];
