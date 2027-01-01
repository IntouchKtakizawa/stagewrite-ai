// The drum kits. Every sound is a recipe for drums.ts, so a kit weighs nothing and needs no download.
// Kits follow the General MIDI drum map, so parts can be moved from one to another.
import { PAD_DEFAULTS, type Pad, type PadsPatch } from '../../state/daw';
import type { DrumSpec, Metal, Noise, Tone } from './drums';

interface Piece { note: number; key: string; name: string; spec: DrumSpec; pad?: Partial<Pad> }
export interface Kit { id: string; name: string; about: string; tags: readonly string[]; pieces: Piece[] }

// ---------- recipes ----------

type Extra = Partial<Omit<DrumSpec, 'level'>> & { level?: number };
const make = (base: DrumSpec, x: Extra = {}): DrumSpec => ({ ...base, ...x, tones: [...(base.tones ?? []), ...(x.tones ?? [])], noise: [...(base.noise ?? []), ...(x.noise ?? [])], metal: [...(base.metal ?? []), ...(x.metal ?? [])] });

/** `click` 0..1 is the beater, `knock` the wood of the shell. */
const kick = (hz: number, from: number, sweep: number, decay: number, click: number, knock = 0, x: Extra = {}) => make({
  tones: [{ hz, from, sweep, decay, amp: 1 }, ...(knock ? [{ hz: hz * 2.7, from: hz * 4, sweep: 0.01, decay: 0.07, amp: knock }] : [])],
  noise: click ? [{ type: 'bandpass', hz: 3200, q: 0.7, decay: 0.018, amp: click }] : [], level: -7,
}, x);
const snare = (hz: number, body: number, wires: number, wiresHz: number, balance: number, x: Extra = {}) => make({
  tones: [{ hz, from: hz * 1.6, sweep: 0.012, decay: body, amp: 1 - balance * 0.5 }, { hz: hz * 1.72, from: hz * 2.2, sweep: 0.01, decay: body * 0.6, amp: 0.45 * (1 - balance * 0.5) }],
  noise: [{ type: 'highpass', hz: wiresHz, q: 0.6, decay: wires, amp: balance }, { type: 'bandpass', hz: 5200, q: 0.8, decay: 0.012, amp: 0.6 * balance }], level: -10,
}, x);
const rim = (hz: number, decay: number, x: Extra = {}) => make({ tones: [{ hz, decay, amp: 0.8 }, { hz: hz * 2.63, decay: decay * 0.6, amp: 0.6 }], noise: [{ type: 'bandpass', hz: hz * 4, q: 1, decay: 0.008, amp: 0.7 }], level: -14 }, x);
const clap = (hz: number, spread: number, decay: number, x: Extra = {}) => make({ noise: [{ type: 'bandpass', hz, q: 1.3, and: ['highpass', hz * 0.5], decay, amp: 1, bursts: [spread, spread * 2.1, spread * 3] }], level: -12 }, x);
const hat = (hz: number, hp: number, decay: number, air: number, set: 0 | 1 | 2 = 0, x: Extra = {}) => make({
  metal: [{ hz, set, hp, decay, amp: 1 - air * 0.6 }], noise: air ? [{ type: 'highpass', hz: hp * 1.05, q: 0.8, decay: decay * 0.9, amp: air * 0.6 }] : [], level: -19,
}, x);
const tom = (hz: number, decay: number, drop: number, skin: number, x: Extra = {}) => make({
  tones: [{ hz, from: hz * drop, sweep: 0.045, decay, amp: 1 }, { hz: hz * 1.51, from: hz * drop * 1.4, sweep: 0.03, decay: decay * 0.45, amp: 0.25 }],
  noise: skin ? [{ type: 'bandpass', hz: hz * 9, q: 0.7, decay: 0.05, amp: skin }] : [], level: -10,
}, x);
const crash = (hz: number, hp: number, decay: number, x: Extra = {}) => make({
  metal: [{ hz, set: 0, hp, decay: decay * 0.3, amp: 0.6, attack: 0.002, tail: [0.35, decay] }, { hz: hz * 1.31, set: 1, hp: hp * 1.5, decay: decay * 0.2, amp: 0.3 }],
  noise: [{ type: 'highpass', hz: hp * 1.4, decay: decay * 0.75, amp: 0.4, attack: 0.003 }], level: -17,
}, x);
const ride = (hz: number, ping: number, decay: number, x: Extra = {}) => make({
  tones: [{ hz: ping, decay: 0.35, amp: 0.12 }, { hz: ping * 1.483, decay: 0.25, amp: 0.1 }], metal: [{ hz, set: 1, hp: 4200, decay: 0.12, amp: 0.5, tail: [0.3, decay] }], level: -20,
}, x);
const bell = (hz: number, decay: number, x: Extra = {}) => make({ tones: [{ hz, decay, amp: 0.5 }, { hz: hz * 1.51, decay: decay * 0.7, amp: 0.35 }, { hz: hz * 2.74, decay: decay * 0.5, amp: 0.2 }], metal: [{ hz: hz * 0.7, set: 1, hp: 3500, decay: decay * 0.6, amp: 0.15 }], level: -19 }, x);
const cowbell = (hz: number, decay: number, x: Extra = {}) => make({ tones: [{ hz, decay, amp: 0.5, wave: 'square' }, { hz: hz * 1.485, decay, amp: 0.5, wave: 'square' }], hp: hz * 0.9, lp: hz * 6, level: -15 }, x);
const shaker = (hz: number, attack: number, decay: number, x: Extra = {}) => make({ noise: [{ type: 'highpass', hz, attack, decay, amp: 1 }], level: -22 }, x);
const tambourine = (hz: number, decay: number, x: Extra = {}) => make({ metal: [{ hz, set: 2, hp: 6500, decay, amp: 0.7 }], noise: [{ type: 'highpass', hz: 7500, decay: decay * 0.6, amp: 0.4, bursts: [0.018] }], level: -20 }, x);
/** A small drum played with the hand. `slap` 0 is open, 1 is all fingers. */
const hand = (hz: number, decay: number, slap: number, x: Extra = {}) => make({
  tones: [{ hz, from: hz * 1.25, sweep: 0.02, decay, amp: 1 - slap * 0.6 }, { hz: hz * 2.14, decay: decay * 0.4, amp: 0.2 + slap * 0.3 }], noise: [{ type: 'bandpass', hz: 1400 + slap * 1800, q: 0.9, decay: 0.02 + slap * 0.02, amp: 0.25 + slap * 0.7 }], level: -12,
}, x);
const wood = (hz: number, decay: number, x: Extra = {}) => make({ tones: [{ hz, from: hz * 1.04, sweep: 0.004, decay, amp: 0.9 }, { hz: hz * 2.57, decay: decay * 0.4, amp: 0.3 }], noise: [{ type: 'bandpass', hz: hz * 3, q: 1, decay: 0.004, amp: 0.4 }], level: -15 }, x);
const triangle = (decay: number, x: Extra = {}) => make({ tones: [1, 2.756, 4.18, 5.404].map((r, i): Tone => ({ hz: 2230 * r, decay: decay / (1 + i * 0.5), amp: 0.5 / (1 + i * 0.6) })), level: -24 }, x);

// ---------- where things go ----------

const PLACE: Record<string, [note: number, name: string, pad?: Partial<Pad>]> = {
  kick2: [35, 'Kick 2'], kick: [36, 'Kick'], rim: [37, 'Rim', { pan: 0.05 }], snare: [38, 'Snare'], clap: [39, 'Clap'], snare2: [40, 'Snare 2'],
  tomF: [41, 'Floor tom', { pan: 0.35 }], hat: [42, 'Closed hat', { pan: -0.2, choke: 1 }], tomL: [43, 'Low tom', { pan: 0.25 }], pedal: [44, 'Pedal hat', { pan: -0.2, choke: 1 }], tomM: [45, 'Mid tom', { pan: 0.05 }], open: [46, 'Open hat', { pan: -0.2, choke: 1 }],
  tomH: [48, 'High tom', { pan: -0.2 }], crash: [49, 'Crash', { pan: -0.35 }], ride: [51, 'Ride', { pan: 0.35 }], bell: [53, 'Ride bell', { pan: 0.35 }], tamb: [54, 'Tambourine', { pan: 0.2 }], cowbell: [56, 'Cowbell', { pan: 0.15 }], crash2: [57, 'Crash 2', { pan: 0.4 }],
  bongoH: [60, 'High bongo', { pan: -0.2 }], bongoL: [61, 'Low bongo', { pan: -0.1 }], congaM: [62, 'Muted conga', { pan: 0.15, choke: 2 }], congaH: [63, 'Open conga', { pan: 0.15, choke: 2 }], congaL: [64, 'Low conga', { pan: 0.25 }],
  timbH: [65, 'High timbale', { pan: 0.3 }], timbL: [66, 'Low timbale', { pan: 0.35 }], agogoH: [67, 'High agogo', { pan: -0.3 }], agogoL: [68, 'Low agogo', { pan: -0.25 }], cabasa: [69, 'Cabasa', { pan: 0.3 }], shaker: [70, 'Shaker', { pan: 0.3 }],
  claves: [75, 'Claves', { pan: -0.15 }], woodH: [76, 'High wood block', { pan: -0.3 }], woodL: [77, 'Low wood block', { pan: -0.3 }], triM: [80, 'Muted triangle', { pan: 0.4, choke: 3 }], tri: [81, 'Open triangle', { pan: 0.4, choke: 3 }],
  // Above the General MIDI map, so that none of these takes the key of a drum that other kits have there.
  snare3: [88, 'Snare 3'], clap2: [89, 'Clap 2'], rim2: [90, 'Rim 2', { pan: -0.1 }], hat2: [91, 'Loose hat', { pan: -0.2, choke: 1 }], snap: [92, 'Finger snap', { pan: 0.08 }], perc: [93, 'Percussion 1', { pan: 0.25 }], perc2: [94, 'Percussion 2', { pan: -0.25 }],
  crackle: [95, 'Record crackle'], hiss: [96, 'Tape hiss'], riser: [97, 'Riser'], fall: [98, 'Fall'], swell: [99, 'Reverse swell'], impact: [100, 'Impact'], boom: [101, 'Low boom'], sweep: [102, 'Noise sweep'], rain: [103, 'Rain'], wind: [104, 'Wind'], stutter: [105, 'Stutter'],
};
type Recipes = Partial<Record<keyof typeof PLACE, DrumSpec>>;
const kit = (id: string, name: string, about: string, tags: string[], r: Recipes, all: Extra = {}, /** dB that bring a beat on it to the loudness of the other kits. */ louder = 0): Kit => ({
  id, name, about, tags,
  pieces: Object.entries(r).map(([key, spec]): Piece => ({ key: `${id}-${key}`, note: PLACE[key][0], name: PLACE[key][1], pad: PLACE[key][2], spec: { ...all, ...spec, level: spec!.level + louder } as DrumSpec })).sort((a, b) => a.note - b.note),
});

const dust = (hz: number, amp: number, decay = 0.15): Noise => ({ type: 'bandpass', hz, q: 0.5, decay, amp });
const crackle = (rate: number, seconds: number, x: Extra = {}) => make({ grains: [{ rate, hz: 2600, q: 1.4, amp: 1, seconds }, { rate: rate * 0.15, hz: 900, q: 2, amp: 1.6, seconds }], noise: [{ type: 'bandpass', hz: 1800, q: 0.4, decay: 60, amp: 0.02 }], gate: seconds, fade: [0.05, 0.2], level: -26 }, x);
const snap = (hz: number, decay: number, x: Extra = {}) => make({ tones: [{ hz, from: hz * 1.3, sweep: 0.004, decay: decay * 0.4, amp: 0.35 }], noise: [{ type: 'bandpass', hz: hz * 1.15, q: 2.2, decay, amp: 1, bursts: [0.008] }], level: -14 }, x);
const buzz = (hz: number, amp: number, decay: number): Metal => ({ hz, set: 2, hp: 900, lp: 5200, decay, amp });

/** Kit and piece ids are saved in songs: never rename one. */
export const KITS: Kit[] = [
  kit('studio', 'Dry studio', 'A close, dry set, made to sit in any song.', ['acoustic style', 'pop', 'dry'], {
    kick2: kick(52, 120, 0.02, 0.28, 0.2, 0.2), kick: kick(56, 150, 0.018, 0.34, 0.35, 0.25), rim: rim(620, 0.05), snare: snare(188, 0.16, 0.2, 2400, 0.55), clap: clap(1300, 0.011, 0.2), snare2: snare(230, 0.11, 0.15, 3000, 0.6),
    hat: hat(415, 7200, 0.06, 0.5), pedal: hat(400, 6200, 0.045, 0.6, 0, { level: -22 }), open: hat(415, 6900, 0.5, 0.5),
    tomF: tom(82, 0.55, 1.6, 0.2), tomL: tom(104, 0.48, 1.6, 0.2), tomM: tom(134, 0.4, 1.6, 0.2), tomH: tom(172, 0.34, 1.6, 0.2), crash: crash(330, 3600, 1.9), ride: ride(430, 3150, 1.6), bell: bell(880, 1.1), tamb: tambourine(1250, 0.18), cowbell: cowbell(560, 0.25),
  }),
  kit('rock', 'Big room rock', 'Long shells, a hard beater and a room around them.', ['acoustic style', 'rock', 'loud'], {
    kick2: kick(47, 130, 0.022, 0.5, 0.5, 0.4, { drive: 0.4 }), kick: kick(50, 170, 0.02, 0.55, 0.7, 0.45, { drive: 0.45, noise: [dust(300, 0.12, 0.4)] }), rim: rim(540, 0.09, { noise: [dust(1500, 0.12, 0.35)] }),
    snare: snare(172, 0.28, 0.42, 1500, 0.6, { drive: 0.35, noise: [dust(900, 0.3, 0.5)] }), clap: clap(1100, 0.013, 0.42), snare2: snare(205, 0.24, 0.34, 1800, 0.65, { drive: 0.5 }),
    hat: hat(365, 5600, 0.09, 0.4, 1, { level: -17 }), pedal: hat(350, 4900, 0.07, 0.5, 1, { level: -20 }), open: hat(365, 5200, 0.95, 0.4, 1, { level: -17 }),
    tomF: tom(68, 0.95, 1.9, 0.4, { drive: 0.3 }), tomL: tom(88, 0.85, 1.9, 0.4, { drive: 0.3 }), tomM: tom(116, 0.7, 1.9, 0.4, { drive: 0.3 }), tomH: tom(150, 0.6, 1.9, 0.4, { drive: 0.3 }),
    crash: crash(270, 2500, 3, { level: -15 }), crash2: crash(340, 3000, 2.4, { level: -15 }), ride: ride(365, 2700, 2.4, { level: -18 }), bell: bell(760, 1.7), cowbell: cowbell(515, 0.3, { drive: 0.3 }),
  }),
  kit('brushes', 'Soft brushes', 'Brushes on skins and thin cymbals for quiet songs.', ['acoustic style', 'jazz', 'soft'], {
    kick: kick(62, 90, 0.03, 0.3, 0.06, 0.1, { level: -11 }), rim: rim(880, 0.03, { level: -19 }), snare: { noise: [{ type: 'bandpass', hz: 3600, q: 0.45, attack: 0.012, decay: 0.22, amp: 1 }], tones: [{ hz: 205, decay: 0.09, amp: 0.18 }], level: -18 },
    snare2: { noise: [{ type: 'bandpass', hz: 4300, q: 0.4, attack: 0.09, decay: 0.42, amp: 1 }], level: -21 }, clap: { noise: [{ type: 'bandpass', hz: 2600, q: 0.6, attack: 0.004, decay: 0.09, amp: 1 }], tones: [{ hz: 260, decay: 0.05, amp: 0.3 }], level: -19 },
    hat: hat(470, 8200, 0.045, 0.3, 1, { level: -25 }), pedal: hat(430, 5200, 0.07, 0.7, 1, { level: -24 }), open: hat(470, 7600, 0.7, 0.35, 1, { level: -24 }),
    tomF: tom(92, 0.42, 1.25, 0.12, { level: -14 }), tomL: tom(116, 0.38, 1.25, 0.12, { level: -14 }), tomM: tom(150, 0.32, 1.25, 0.12, { level: -14 }), tomH: tom(194, 0.27, 1.25, 0.12, { level: -14 }),
    crash: crash(410, 4600, 2.4, { level: -22 }), ride: ride(520, 3700, 2.6, { level: -21 }), bell: bell(1040, 1.5, { level: -22 }), shaker: shaker(7800, 0.02, 0.08, { level: -26 }),
  }),
  kit('seventies', 'Taped seventies', 'Damped with a cloth and recorded close, as on old soul records.', ['acoustic style', 'soul', 'funk', 'dry'], {
    kick2: kick(60, 95, 0.02, 0.14, 0.25, 0.4, { lp: 3200 }), kick: kick(64, 110, 0.016, 0.17, 0.3, 0.5, { lp: 3800 }), rim: rim(700, 0.03, { lp: 6000 }), snare: snare(228, 0.08, 0.1, 1700, 0.5, { lp: 7000 }), clap: clap(950, 0.012, 0.09, { lp: 5500 }), snare2: snare(262, 0.06, 0.08, 2100, 0.45, { lp: 7000 }),
    hat: hat(500, 5600, 0.035, 0.35, 0, { lp: 10500 }), pedal: hat(470, 5000, 0.03, 0.5, 0, { lp: 9500, level: -22 }), open: hat(500, 5400, 0.24, 0.35, 0, { lp: 10500 }),
    tomF: tom(94, 0.2, 1.35, 0.25, { lp: 4000 }), tomL: tom(120, 0.18, 1.35, 0.25, { lp: 4000 }), tomM: tom(152, 0.15, 1.35, 0.25, { lp: 4500 }), tomH: tom(196, 0.13, 1.35, 0.25, { lp: 4500 }), crash: crash(360, 3000, 1.2, { lp: 9500 }), ride: ride(460, 2400, 0.9, { lp: 9000 }), tamb: tambourine(1050, 0.11, { lp: 10500 }), cowbell: cowbell(610, 0.13),
  }),
  kit('deepboom', 'Deep boom', 'Long sine kicks and thin, ticking hats from the first drum machines.', ['electronic', 'hip-hop', 'analogue style'], {
    kick2: kick(43, 95, 0.02, 0.6, 0.05), kick: kick(46, 110, 0.012, 1.5, 0.12, 0, { level: -6 }), rim: rim(1650, 0.018, { level: -15 }), snare: { tones: [{ hz: 184, decay: 0.13, amp: 0.7 }, { hz: 331, decay: 0.1, amp: 0.45 }], noise: [{ type: 'highpass', hz: 3400, decay: 0.17, amp: 0.45 }], level: -11 }, clap: clap(1020, 0.0102, 0.26), snare2: { tones: [{ hz: 238, decay: 0.08, amp: 0.7 }, { hz: 420, decay: 0.06, amp: 0.4 }], noise: [{ type: 'highpass', hz: 4200, decay: 0.09, amp: 0.4 }], level: -11 },
    hat: hat(540, 9300, 0.045, 0), pedal: hat(540, 9300, 0.1, 0), open: hat(540, 8600, 0.42, 0), tomF: tom(74, 0.7, 1.12, 0), tomL: tom(98, 0.6, 1.12, 0), tomM: tom(131, 0.5, 1.12, 0), tomH: tom(174, 0.4, 1.12, 0),
    crash: crash(520, 5600, 1.5, { level: -19 }), ride: ride(560, 4100, 1.1), cowbell: cowbell(540, 0.32), shaker: shaker(7000, 0.012, 0.03), claves: wood(2480, 0.035), congaL: hand(168, 0.2, 0), congaH: hand(250, 0.18, 0), congaM: hand(372, 0.12, 0),
  }),
  kit('house', 'House drive', 'Punchy kicks, a noisy snare and hats that open wide.', ['electronic', 'house', 'analogue style'], {
    kick2: kick(50, 260, 0.018, 0.34, 0.2, 0, { drive: 0.3 }), kick: kick(52, 330, 0.022, 0.5, 0.35, 0, { drive: 0.4 }), rim: rim(1180, 0.022, { drive: 0.3 }), snare: snare(214, 0.12, 0.26, 2700, 0.75), clap: clap(1450, 0.0095, 0.3, { noise: [dust(1200, 0.18, 0.4)] }), snare2: snare(248, 0.09, 0.19, 3400, 0.8, { drive: 0.3 }),
    hat: hat(610, 8200, 0.075, 0.75, 2), pedal: hat(610, 7400, 0.05, 0.8, 2), open: hat(610, 7400, 0.62, 0.7, 2, { level: -17 }), tomF: tom(80, 0.42, 2.2, 0.15), tomL: tom(108, 0.36, 2.2, 0.15), tomM: tom(144, 0.3, 2.2, 0.15), tomH: tom(190, 0.26, 2.2, 0.15),
    crash: crash(430, 4300, 1.9), ride: ride(640, 3400, 1.3, { level: -18 }), tamb: tambourine(1420, 0.13), shaker: shaker(6200, 0.02, 0.05),
  }),
  kit('dusty', 'Dusty loops', 'Short, dull and worn, as if taken off an old record.', ['lo-fi', 'hip-hop', 'warm'], {
    kick2: kick(58, 100, 0.03, 0.2, 0.12, 0.25, { lp: 1900 }), kick: kick(61, 125, 0.03, 0.26, 0.2, 0.3, { lp: 2300, drive: 0.35, noise: [dust(1800, 0.04, 0.24)] }), rim: rim(520, 0.045, { lp: 3400 }), snare: snare(196, 0.14, 0.17, 1200, 0.5, { lp: 4300, drive: 0.4, noise: [dust(2200, 0.06, 0.3)] }), clap: clap(900, 0.014, 0.16, { lp: 3900 }), snare2: snare(170, 0.12, 0.22, 1000, 0.42, { lp: 3500 }),
    hat: hat(380, 4200, 0.05, 0.55, 0, { lp: 7200 }), pedal: hat(360, 3700, 0.04, 0.7, 0, { lp: 6400, level: -22 }), open: hat(380, 4000, 0.3, 0.55, 0, { lp: 7000 }), tomF: tom(86, 0.3, 1.5, 0.2, { lp: 2400 }), tomL: tom(112, 0.26, 1.5, 0.2, { lp: 2400 }), tomH: tom(168, 0.2, 1.5, 0.2, { lp: 2800 }),
    crash: crash(300, 2400, 1.1, { lp: 6200 }), ride: ride(390, 2100, 0.8, { lp: 6000 }), shaker: shaker(3800, 0.022, 0.05, { lp: 8000 }), tamb: tambourine(900, 0.1, { lp: 9500 }),
  }, { crush: { bits: 9, hold: 2 } }),
  kit('trap', 'Trap weight', 'A distorted low kick, a cracking snare and tight, bright hats.', ['electronic', 'trap', 'hip-hop'], {
    kick2: kick(55, 420, 0.01, 0.22, 0.6, 0, { drive: 0.6 }), kick: kick(41, 210, 0.016, 1.15, 0.4, 0, { drive: 0.7, level: -6 }), rim: rim(1420, 0.028, { drive: 0.4 }), snare: snare(204, 0.09, 0.2, 4300, 0.85, { drive: 0.45 }), clap: clap(1900, 0.0075, 0.2, { drive: 0.4 }), snare2: snare(286, 0.06, 0.34, 5200, 0.85),
    hat: hat(720, 10800, 0.032, 0.25, 1), pedal: hat(720, 9600, 0.022, 0.4, 1), open: hat(720, 9800, 0.32, 0.25, 1), tomF: tom(62, 0.75, 1.7, 0, { drive: 0.5 }), tomL: tom(84, 0.65, 1.7, 0, { drive: 0.5 }), tomH: tom(126, 0.5, 1.7, 0, { drive: 0.5 }),
    crash: crash(560, 6500, 2.2), ride: ride(720, 5200, 0.9), cowbell: cowbell(705, 0.2, { drive: 0.5 }), shaker: shaker(9000, 0.01, 0.035), triM: triangle(0.09), tri: triangle(1.1),
  }),
  kit('techno', 'Warehouse', 'A driven, rumbling kick with metallic hats and short noise.', ['electronic', 'techno', 'dark'], {
    kick2: kick(47, 200, 0.03, 0.3, 0.1, 0, { drive: 0.9 }), kick: kick(48, 260, 0.03, 0.62, 0.25, 0, { drive: 0.95, noise: [dust(140, 0.25, 0.7)] }), rim: rim(980, 0.05, { drive: 0.6, metal: [buzz(700, 0.2, 0.06)] }), snare: snare(165, 0.09, 0.14, 1900, 0.8, { drive: 0.7, metal: [buzz(420, 0.25, 0.12)] }), clap: clap(1250, 0.012, 0.13, { drive: 0.6 }), snare2: { noise: [{ type: 'bandpass', hz: 2400, q: 2.5, decay: 0.1, amp: 1 }], drive: 0.7, level: -13 },
    hat: hat(880, 7000, 0.04, 0.1, 2, { drive: 0.5 }), pedal: hat(880, 6200, 0.08, 0.1, 2, { drive: 0.5 }), open: hat(880, 6400, 0.38, 0.2, 2, { drive: 0.5 }), tomF: tom(58, 0.4, 2.8, 0.1, { drive: 0.7 }), tomL: tom(78, 0.35, 2.8, 0.1, { drive: 0.7 }), tomH: tom(118, 0.28, 2.8, 0.1, { drive: 0.7 }),
    crash: crash(690, 3700, 1.3, { drive: 0.4 }), ride: ride(910, 2900, 0.7, { drive: 0.4 }), shaker: shaker(5200, 0.004, 0.045), cowbell: cowbell(420, 0.14, { drive: 0.6 }),
  }),
  kit('gated', 'Gated eighties', 'Huge drums that are cut off all at once.', ['electronic', 'pop', 'eighties style'], {
    kick2: kick(58, 140, 0.03, 0.3, 0.3, 0.2, { gate: 0.22 }), kick: kick(60, 190, 0.03, 0.4, 0.45, 0.3, { gate: 0.28, noise: [dust(700, 0.12, 0.8)] }), rim: rim(760, 0.08, { gate: 0.2, noise: [dust(2000, 0.25, 0.7)] }), snare: snare(178, 0.3, 1.2, 900, 0.7, { gate: 0.34, noise: [dust(1700, 0.5, 1.6)] }), clap: clap(1150, 0.012, 1, { gate: 0.3 }), snare2: snare(220, 0.25, 1.4, 1300, 0.75, { gate: 0.24, noise: [dust(2400, 0.4, 1.6)] }),
    hat: hat(450, 6800, 0.06, 0.65, 0), pedal: hat(430, 6000, 0.05, 0.7, 0, { level: -22 }), open: hat(450, 6400, 0.45, 0.65, 0), tomF: tom(76, 1.4, 1.8, 0.5, { gate: 0.42, noise: [dust(500, 0.3, 1.5)] }), tomL: tom(100, 1.4, 1.8, 0.5, { gate: 0.4, noise: [dust(600, 0.3, 1.5)] }), tomM: tom(136, 1.3, 1.8, 0.5, { gate: 0.38, noise: [dust(750, 0.3, 1.5)] }), tomH: tom(184, 1.2, 1.8, 0.5, { gate: 0.36, noise: [dust(900, 0.3, 1.5)] }),
    crash: crash(320, 3200, 2.6), ride: ride(480, 3300, 1.4), cowbell: cowbell(590, 0.22), tamb: tambourine(1350, 0.16),
  }),
  kit('electro', 'Electro zap', 'Falling tones and laser toms with nothing natural about them.', ['electronic', 'electro', 'eighties style'], {
    kick2: kick(55, 700, 0.025, 0.25, 0), kick: kick(50, 900, 0.03, 0.42, 0.1), rim: { tones: [{ hz: 900, from: 2600, sweep: 0.006, decay: 0.05, amp: 1, wave: 'triangle' }], level: -15 }, snare: { tones: [{ hz: 170, from: 900, sweep: 0.02, decay: 0.16, amp: 0.7, wave: 'triangle' }], noise: [{ type: 'bandpass', hz: 3000, q: 0.5, decay: 0.24, amp: 0.7 }], level: -11 }, clap: clap(1700, 0.016, 0.22), snare2: { tones: [{ hz: 240, from: 1500, sweep: 0.03, decay: 0.2, amp: 0.6, wave: 'square' }], noise: [{ type: 'highpass', hz: 4800, decay: 0.12, amp: 0.5 }], level: -13 },
    hat: hat(1150, 8800, 0.03, 0, 2), pedal: hat(1150, 7600, 0.06, 0, 2), open: hat(1150, 8000, 0.28, 0, 2), tomF: { tones: [{ hz: 60, from: 420, sweep: 0.12, decay: 0.55, amp: 1, wave: 'triangle' }], level: -10 }, tomL: { tones: [{ hz: 85, from: 600, sweep: 0.11, decay: 0.48, amp: 1, wave: 'triangle' }], level: -10 }, tomM: { tones: [{ hz: 120, from: 850, sweep: 0.1, decay: 0.42, amp: 1, wave: 'triangle' }], level: -10 }, tomH: { tones: [{ hz: 170, from: 1200, sweep: 0.09, decay: 0.36, amp: 1, wave: 'triangle' }], level: -10 },
    crash: { noise: [{ type: 'highpass', hz: 3000, decay: 1.6, amp: 1 }], level: -18 }, ride: ride(1300, 3900, 0.6), cowbell: cowbell(800, 0.17),
  }),
  kit('chip', 'Eight-bit chip', 'Square waves and coarse noise, as in early video games.', ['electronic', 'retro', 'games'], {
    kick: { tones: [{ hz: 45, from: 520, sweep: 0.035, decay: 0.2, amp: 1, wave: 'square' }], level: -10 }, kick2: { tones: [{ hz: 60, from: 330, sweep: 0.02, decay: 0.12, amp: 1, wave: 'square' }], level: -11 }, rim: { tones: [{ hz: 1250, decay: 0.03, amp: 1, wave: 'square' }], level: -18 },
    snare: { noise: [{ type: 'lowpass', hz: 9000, decay: 0.16, amp: 1 }], tones: [{ hz: 190, from: 500, sweep: 0.015, decay: 0.07, amp: 0.6, wave: 'square' }], crush: { bits: 4, hold: 5 }, level: -13 }, snare2: { noise: [{ type: 'lowpass', hz: 9000, decay: 0.09, amp: 1 }], crush: { bits: 4, hold: 3 }, level: -15 }, clap: { noise: [{ type: 'lowpass', hz: 9000, decay: 0.14, amp: 1, bursts: [0.02, 0.04] }], crush: { bits: 4, hold: 7 }, level: -15 },
    hat: { noise: [{ type: 'highpass', hz: 5000, decay: 0.03, amp: 1 }], crush: { bits: 4, hold: 2 }, level: -20 }, open: { noise: [{ type: 'highpass', hz: 5000, decay: 0.2, amp: 1 }], crush: { bits: 4, hold: 2 }, level: -20 }, tomF: { tones: [{ hz: 70, from: 260, sweep: 0.08, decay: 0.3, amp: 1, wave: 'square' }], level: -13 }, tomM: { tones: [{ hz: 110, from: 400, sweep: 0.08, decay: 0.26, amp: 1, wave: 'square' }], level: -13 }, tomH: { tones: [{ hz: 170, from: 620, sweep: 0.08, decay: 0.22, amp: 1, wave: 'square' }], level: -13 },
    crash: { noise: [{ type: 'lowpass', hz: 10000, decay: 1, amp: 1 }], crush: { bits: 4, hold: 4 }, level: -18 }, ride: { noise: [{ type: 'highpass', hz: 6500, decay: 0.12, amp: 1 }], tones: [{ hz: 2100, decay: 0.1, amp: 0.2, wave: 'square' }], crush: { bits: 5, hold: 2 }, level: -21 }, cowbell: { tones: [{ hz: 660, decay: 0.12, amp: 1, wave: 'square' }, { hz: 990, decay: 0.12, amp: 0.7, wave: 'square' }], crush: { bits: 5, hold: 3 }, level: -17 },
  }),
  kit('industrial', 'Scrap metal', 'Sheets, pipes and springs hit with something heavy.', ['electronic', 'industrial', 'dark'], {
    kick: kick(44, 150, 0.03, 0.5, 0.4, 0.5, { drive: 1, metal: [buzz(180, 0.4, 0.2)] }), kick2: kick(52, 110, 0.02, 0.25, 0.6, 0.6, { drive: 1, metal: [buzz(240, 0.5, 0.1)] }), rim: { metal: [{ hz: 610, set: 1, hp: 1200, decay: 0.1, amp: 1 }], drive: 0.6, level: -15 }, snare: snare(140, 0.2, 0.3, 1100, 0.6, { drive: 0.9, metal: [buzz(330, 0.7, 0.35)] }), clap: { metal: [{ hz: 270, set: 2, hp: 800, decay: 0.24, amp: 1 }], noise: [{ type: 'bandpass', hz: 1600, q: 0.8, decay: 0.1, amp: 0.8, bursts: [0.02, 0.05] }], drive: 0.8, level: -13 }, snare2: { metal: [{ hz: 455, set: 0, hp: 700, decay: 0.45, amp: 1 }], drive: 0.8, level: -14 },
    hat: { metal: [{ hz: 1300, set: 1, hp: 4000, decay: 0.05, amp: 1 }], drive: 0.5, level: -19 }, open: { metal: [{ hz: 1300, set: 1, hp: 3500, decay: 0.55, amp: 1 }], drive: 0.5, level: -19 }, tomF: tom(55, 0.7, 1.4, 0.4, { drive: 0.9, metal: [buzz(130, 0.5, 0.5)] }), tomM: tom(90, 0.55, 1.4, 0.4, { drive: 0.9, metal: [buzz(210, 0.5, 0.4)] }), tomH: tom(140, 0.45, 1.4, 0.4, { drive: 0.9, metal: [buzz(330, 0.5, 0.3)] }),
    crash: { metal: [{ hz: 210, set: 2, hp: 600, decay: 1, amp: 1, tail: [0.4, 3] }], drive: 0.7, level: -15 }, ride: { metal: [{ hz: 760, set: 2, hp: 1500, decay: 0.7, amp: 1 }], drive: 0.4, level: -19 }, cowbell: bell(390, 0.8, { drive: 0.6, level: -15 }),
  }),
  kit('hands', 'Hand percussion', 'Congas, bongos, shakers and wood. No kick or snare to get in the way.', ['percussion', 'latin', 'acoustic style'], {
    kick: hand(78, 0.5, 0, { level: -9 }), snare: hand(300, 0.1, 1, { level: -12 }), clap: clap(1600, 0.017, 0.11), tamb: tambourine(1180, 0.24), cowbell: cowbell(640, 0.4), bongoH: hand(420, 0.12, 0.35), bongoL: hand(300, 0.16, 0.3), congaM: hand(215, 0.06, 0.6), congaH: hand(220, 0.28, 0.15), congaL: hand(158, 0.36, 0.1),
    timbH: { tones: [{ hz: 410, decay: 0.32, amp: 0.7 }, { hz: 960, decay: 0.2, amp: 0.4 }], metal: [buzz(620, 0.3, 0.15)], level: -13 }, timbL: { tones: [{ hz: 295, decay: 0.4, amp: 0.8 }, { hz: 690, decay: 0.24, amp: 0.4 }], metal: [buzz(450, 0.3, 0.18)], level: -13 }, agogoH: bell(1180, 0.45, { level: -17 }), agogoL: bell(790, 0.55, { level: -17 }), cabasa: shaker(6500, 0.003, 0.05), shaker: shaker(5600, 0.03, 0.07), claves: wood(2350, 0.07), woodH: wood(1080, 0.05), woodL: wood(720, 0.06), triM: triangle(0.12), tri: triangle(1.9),
  }),
  kit('orchestra', 'Concert percussion', 'Low drums, a tight field drum, wood, triangle and big cymbals for film music.', ['percussion', 'cinematic', 'orchestral style'], {
    kick2: tom(44, 1.6, 1.3, 0.15, { level: -8 }), kick: tom(52, 1.9, 1.5, 0.3, { drive: 0.25, level: -7, noise: [dust(220, 0.2, 1.2)] }), rim: wood(840, 0.05), snare: snare(255, 0.1, 0.3, 2000, 0.8, { noise: [dust(1500, 0.12, 0.6)] }), snare2: { noise: [{ type: 'highpass', hz: 1900, decay: 0.09, amp: 1, bursts: [0.05, 0.1, 0.15, 0.2, 0.25] }], tones: [{ hz: 250, decay: 0.2, amp: 0.2 }], level: -14 }, clap: wood(460, 0.12, { noise: [dust(1100, 0.3, 0.1)] }),
    tomF: tom(60, 1.3, 1.2, 0.3), tomL: tom(82, 1.15, 1.2, 0.3), tomM: tom(110, 1, 1.2, 0.3), tomH: tom(147, 0.85, 1.2, 0.3), crash: crash(240, 1700, 4.6, { level: -15 }), crash2: { metal: [{ hz: 330, set: 0, hp: 2100, decay: 2.2, amp: 0.8, attack: 0.9, tail: [0.3, 3.5] }], noise: [{ type: 'highpass', hz: 3000, attack: 1, decay: 2, amp: 0.4 }], level: -17 }, ride: { tones: [{ hz: 88, decay: 5, amp: 0.7, attack: 0.02 }, { hz: 131, decay: 4, amp: 0.5, attack: 0.03 }, { hz: 203, decay: 3, amp: 0.35, attack: 0.05 }], metal: [{ hz: 190, set: 1, hp: 500, lp: 3000, decay: 2.5, amp: 0.4, attack: 0.08 }], level: -14 },
    tamb: tambourine(1100, 0.3), claves: wood(2100, 0.06), woodH: wood(930, 0.07), woodL: wood(610, 0.08), triM: triangle(0.15), tri: triangle(3.2), bell: bell(1560, 2.6),
  }),
  // Made later than the ones above, which is why version 4 does not have them: see NEW_KITS in format.ts.
  // Kicks of the styles that are built on an 808 are short and thin out below 45 Hz, so that the two do not add up to mud.
  kit('drill', 'Sliding drill', 'Short, hard kicks that stay out of the way of an 808, cracking snares and dry ticking hats.', ['electronic', 'drill', 'trap', 'hip-hop', 'dark'], {
    kick2: kick(62, 300, 0.01, 0.15, 0.5, 0, { drive: 0.35, hp: 42 }), kick: kick(56, 360, 0.013, 0.24, 0.5, 0.12, { drive: 0.5, hp: 36 }), rim: rim(1780, 0.022, { drive: 0.3 }), rim2: rim(1120, 0.04), snare: snare(232, 0.075, 0.16, 3300, 0.75, { drive: 0.35 }), clap: clap(1680, 0.0085, 0.17, { drive: 0.25 }), snare2: snare(318, 0.05, 0.1, 5000, 0.7, { drive: 0.25 }), snare3: snare(208, 0.1, 0.4, 2500, 0.8, { noise: [dust(1600, 0.2, 0.5)] }),
    hat: hat(690, 9800, 0.028, 0.35, 1), pedal: hat(690, 8800, 0.018, 0.5, 1, { level: -21 }), hat2: hat(690, 9200, 0.085, 0.35, 1, { level: -20 }), open: hat(690, 8900, 0.28, 0.35, 1), tomF: tom(60, 0.42, 2, 0, { drive: 0.4 }), tomL: tom(86, 0.36, 2, 0, { drive: 0.4 }), tomH: tom(132, 0.28, 2, 0, { drive: 0.4 }),
    crash: crash(530, 5600, 1.8), ride: ride(700, 4600, 0.8), perc: hand(345, 0.09, 0.55), perc2: wood(1340, 0.04), shaker: shaker(8200, 0.008, 0.04),
  }),
  kit('hardtrap', 'Hard trap', 'A clipped kick, stacked snares and claps, and razor hats for fast rolls.', ['electronic', 'trap', 'hip-hop', 'loud', 'rage'], {
    kick2: kick(50, 240, 0.012, 0.5, 0.45, 0, { drive: 0.9 }), kick: kick(58, 520, 0.009, 0.28, 0.75, 0.15, { drive: 0.95, hp: 34, level: -6.5 }), rim: rim(2050, 0.018, { drive: 0.6 }), snare: snare(222, 0.1, 0.19, 3800, 0.85, { drive: 0.75 }), clap: clap(2150, 0.007, 0.17, { drive: 0.6 }), clap2: clap(1250, 0.014, 0.32, { noise: [dust(2600, 0.25, 0.3)] }), snare2: snare(264, 0.05, 0.12, 6000, 0.9, { drive: 0.6 }), snare3: snare(186, 0.14, 0.55, 2900, 0.8, { drive: 0.5, noise: [dust(1900, 0.25, 0.6)] }),
    hat: hat(840, 11600, 0.025, 0.15, 1, { drive: 0.2 }), pedal: hat(840, 10400, 0.013, 0.2, 1, { level: -21 }), hat2: hat(840, 10200, 0.07, 0.3, 1), open: hat(840, 9800, 0.24, 0.3, 1), tomF: tom(54, 0.5, 2.6, 0, { drive: 0.8 }), tomL: tom(78, 0.44, 2.6, 0, { drive: 0.8 }), tomH: tom(120, 0.34, 2.6, 0, { drive: 0.8 }),
    crash: crash(610, 5200, 2, { drive: 0.25 }), ride: ride(830, 5400, 0.7), cowbell: cowbell(830, 0.14, { drive: 0.7 }), perc: { tones: [{ hz: 520, from: 1900, sweep: 0.02, decay: 0.12, amp: 1, wave: 'triangle' }], drive: 0.4, level: -15 }, triM: triangle(0.05),
  }),
  kit('boombap', 'Crunchy boom bap', 'Hard, woody drums through the coarse converter of an early sampler.', ['hip-hop', 'boom bap', 'nineties', 'crunchy', 'vinyl'], {
    kick2: kick(68, 130, 0.018, 0.16, 0.35, 0.45, { lp: 4200, drive: 0.4 }), kick: kick(63, 160, 0.02, 0.24, 0.45, 0.45, { lp: 4800, drive: 0.55, noise: [dust(900, 0.06, 0.12)] }), rim: rim(840, 0.04, { lp: 7000, noise: [dust(1800, 0.1, 0.12)] }), snare: snare(206, 0.13, 0.2, 1500, 0.62, { lp: 8200, drive: 0.6, noise: [dust(1300, 0.22, 0.22)] }), clap: clap(1180, 0.012, 0.16, { lp: 7600, drive: 0.4 }), snare2: snare(244, 0.09, 0.14, 2000, 0.55, { lp: 8600, drive: 0.5 }), snare3: snare(178, 0.18, 0.3, 1100, 0.6, { lp: 7200, drive: 0.5, noise: [dust(700, 0.25, 0.4)] }),
    hat: hat(430, 5200, 0.05, 0.5, 0, { lp: 11000 }), pedal: hat(410, 4600, 0.035, 0.6, 0, { lp: 10000, level: -21 }), hat2: hat(430, 4800, 0.13, 0.5, 0, { lp: 10500 }), open: hat(430, 4800, 0.36, 0.5, 0, { lp: 10500 }), tomF: tom(84, 0.32, 1.5, 0.3, { lp: 4200, drive: 0.4 }), tomL: tom(108, 0.28, 1.5, 0.3, { lp: 4200, drive: 0.4 }), tomH: tom(162, 0.22, 1.5, 0.3, { lp: 4800, drive: 0.4 }),
    crash: crash(320, 2800, 1.4, { lp: 9000 }), ride: ride(430, 2600, 1, { lp: 9000, level: -19 }), cowbell: cowbell(575, 0.16, { lp: 6000 }), tamb: tambourine(980, 0.12, { lp: 11000 }), perc: hand(262, 0.15, 0.3, { lp: 5200, drive: 0.3 }), crackle: crackle(26, 4),
  }, { crush: { bits: 10, hold: 2 } }),
  kit('lofi', 'Soft dust', 'Felted kicks, brushed-off snares and hats with no edge, with crackle and hiss to lay under them.', ['lo-fi', 'chill', 'soft', 'warm', 'dusty', 'vinyl'], {
    kick2: kick(58, 84, 0.03, 0.2, 0.03, 0.15, { lp: 900, level: -10, drive: 0.3 }), kick: kick(54, 92, 0.034, 0.3, 0.05, 0.2, { lp: 1300, level: -9, drive: 0.3 }), rim: rim(460, 0.04, { lp: 2800, level: -17 }), rim2: rim(690, 0.03, { lp: 3600, level: -18 }), snare: snare(182, 0.1, 0.18, 1500, 0.72, { lp: 4000, level: -13, drive: 0.3, noise: [dust(1500, 0.12, 0.25)] }), clap: clap(820, 0.016, 0.13, { lp: 3000, level: -15 }), snare2: { noise: [{ type: 'bandpass', hz: 2100, q: 0.5, attack: 0.01, decay: 0.24, amp: 1 }], tones: [{ hz: 176, decay: 0.07, amp: 0.25 }], lp: 4200, level: -17 }, snap: snap(1650, 0.07, { lp: 4200, level: -18 }),
    hat: hat(350, 3600, 0.045, 0.7, 0, { lp: 6200, level: -23 }), pedal: hat(330, 3200, 0.03, 0.8, 0, { lp: 5400, level: -26 }), hat2: hat(350, 3400, 0.12, 0.7, 0, { lp: 6000, level: -24 }), open: hat(350, 3400, 0.28, 0.7, 0, { lp: 6000, level: -23 }), tomF: tom(78, 0.34, 1.3, 0.1, { lp: 1600, level: -13 }), tomL: tom(102, 0.3, 1.3, 0.1, { lp: 1600, level: -13 }), tomH: tom(154, 0.24, 1.3, 0.1, { lp: 2000, level: -13 }),
    crash: crash(280, 2200, 1.3, { lp: 5200, level: -21 }), ride: ride(360, 1900, 1, { lp: 5000, level: -23 }), shaker: shaker(3200, 0.03, 0.06, { lp: 6500, level: -26 }), crackle: crackle(12, 5, { level: -29 }), hiss: { noise: [{ type: 'bandpass', hz: 3400, q: 0.3, decay: 90, amp: 1 }], gate: 5, fade: [0.3, 0.3], level: -36 },
  }, {}, 2.5),
  kit('rnb', 'Smooth R&B', 'Round kicks, finger snaps, layered claps and silky hats.', ['electronic', 'r&b', 'soul', 'smooth', 'pop'], {
    kick2: kick(60, 120, 0.016, 0.18, 0.15, 0.1, { hp: 34 }), kick: kick(53, 145, 0.018, 0.34, 0.2, 0.15, { drive: 0.15 }), rim: rim(1320, 0.03), rim2: rim(930, 0.045, { noise: [dust(2200, 0.1, 0.25)] }), snare: snare(196, 0.11, 0.17, 2900, 0.6, { drive: 0.45, noise: [dust(2000, 0.12, 0.3)] }), clap: clap(1380, 0.01, 0.24, { noise: [dust(2400, 0.12, 0.35)] }), clap2: clap(1080, 0.015, 0.14), snare2: snare(252, 0.07, 0.12, 3900, 0.55, { drive: 0.5 }), snap: snap(2150, 0.1, { noise: [dust(2300, 0.1, 0.3)] }),
    hat: hat(560, 8800, 0.04, 0.6, 2, { level: -20 }), pedal: hat(560, 7800, 0.028, 0.7, 2, { level: -23 }), hat2: hat(560, 8200, 0.11, 0.6, 2, { level: -21 }), open: hat(560, 7800, 0.4, 0.6, 2, { level: -20 }), tomF: tom(72, 0.5, 1.35, 0.1), tomL: tom(96, 0.44, 1.35, 0.1), tomH: tom(150, 0.34, 1.35, 0.1),
    crash: crash(460, 4800, 1.9, { level: -19 }), ride: ride(590, 3900, 1.4, { level: -21 }), shaker: shaker(7400, 0.022, 0.05, { level: -24 }), perc: hand(298, 0.16, 0.2, { level: -14 }),
  }),
  kit('deephouse', 'Deep minimal', 'A soft, deep kick with clicks, wood and small metallic sounds around it.', ['electronic', 'house', 'deep house', 'minimal', 'dry'], {
    kick2: kick(54, 130, 0.016, 0.2, 0.08), kick: kick(49, 170, 0.02, 0.38, 0.12, 0, { drive: 0.2, lp: 5200 }), rim: rim(1540, 0.016, { level: -16 }), rim2: rim(720, 0.06, { noise: [dust(1100, 0.15, 0.3)] }), snare: snare(238, 0.07, 0.12, 3800, 0.6, { level: -11.5, drive: 0.5 }), clap: clap(1240, 0.011, 0.19, { noise: [dust(900, 0.14, 0.35)], lp: 9000 }), snare2: { noise: [{ type: 'bandpass', hz: 3100, q: 1.6, decay: 0.07, amp: 1 }], tones: [{ hz: 410, decay: 0.03, amp: 0.4 }], level: -16 }, snap: snap(1880, 0.06),
    hat: hat(980, 9200, 0.026, 0.55, 2, { level: -21 }), pedal: hat(980, 8400, 0.045, 0.6, 2, { level: -23 }), hat2: hat(980, 8600, 0.12, 0.55, 2, { level: -21 }), open: hat(980, 7800, 0.34, 0.6, 2, { level: -19 }), tomF: tom(66, 0.34, 1.5, 0.05), tomL: tom(92, 0.3, 1.5, 0.05), tomH: tom(148, 0.22, 1.5, 0.05),
    crash: crash(500, 5400, 1.5, { level: -20 }), ride: ride(780, 3600, 1, { level: -21 }), shaker: shaker(6800, 0.014, 0.045), perc: wood(880, 0.06), perc2: { tones: [{ hz: 620, decay: 0.09, amp: 0.8 }, { hz: 1710, decay: 0.05, amp: 0.4 }], metal: [{ hz: 830, set: 1, hp: 2600, decay: 0.08, amp: 0.3 }], level: -18 },
  }),
  kit('hardtechno', 'Hard techno', 'A clipped kick with its rumble, screaming hats and metal.', ['electronic', 'techno', 'hard techno', 'dark', 'loud'], {
    kick2: kick(52, 300, 0.024, 0.22, 0.35, 0.3, { drive: 1 }), kick: kick(50, 420, 0.026, 0.42, 0.5, 0.35, { drive: 1, noise: [dust(95, 0.5, 0.55), dust(2400, 0.08, 0.05)], level: -6 }), rim: rim(1260, 0.035, { drive: 0.9 }), snare: snare(196, 0.08, 0.17, 2300, 0.85, { drive: 0.95 }), clap: clap(1520, 0.009, 0.2, { drive: 0.9, noise: [dust(1300, 0.25, 0.3)] }), snare2: { metal: [{ hz: 620, set: 2, hp: 1500, decay: 0.12, amp: 0.8 }], noise: [{ type: 'bandpass', hz: 2900, q: 1, decay: 0.1, amp: 0.8 }], drive: 0.9, level: -13 },
    hat: hat(1040, 7800, 0.032, 0.35, 2, { drive: 0.8 }), pedal: hat(1040, 6900, 0.06, 0.35, 2, { drive: 0.8, level: -21 }), hat2: hat(1040, 7000, 0.14, 0.45, 2, { drive: 0.7 }), open: hat(1040, 6200, 0.3, 0.5, 2, { drive: 0.8, level: -17 }), tomF: tom(56, 0.34, 3.4, 0.15, { drive: 1 }), tomL: tom(80, 0.3, 3.4, 0.15, { drive: 1 }), tomH: tom(126, 0.24, 3.4, 0.15, { drive: 1 }),
    crash: crash(760, 3200, 1.5, { drive: 0.7 }), ride: ride(1080, 2500, 0.55, { drive: 0.8, level: -18 }), cowbell: cowbell(475, 0.1, { drive: 0.95 }), perc: { metal: [{ hz: 390, set: 1, hp: 800, decay: 0.16, amp: 1 }], tones: [{ hz: 310, decay: 0.08, amp: 0.5, wave: 'square' }], drive: 0.8, level: -15 }, boom: { tones: [{ hz: 47, from: 62, sweep: 0.2, decay: 1.5, amp: 1, attack: 0.03 }], noise: [dust(110, 0.7, 1.3)], drive: 0.7, lp: 260, level: -10 },
  }, {}, -1.5),

  kit('synthwave', 'Neon drive', 'Big machine drums of the eighties: a round kick, a wide snare with a short room and falling toms.', ['electronic', 'synthwave', 'eighties style', 'retro'], {
    kick2: kick(57, 210, 0.016, 0.26, 0.3, 0.1), kick: kick(52, 240, 0.02, 0.42, 0.4, 0.2, { drive: 0.25, noise: [dust(500, 0.06, 0.3)] }), rim: rim(1050, 0.045, { noise: [dust(1800, 0.15, 0.3)] }), snare: snare(192, 0.2, 0.55, 1400, 0.72, { gate: 0.42, drive: 0.25, noise: [dust(2100, 0.3, 0.9)] }), clap: clap(1320, 0.0105, 0.5, { gate: 0.36, noise: [dust(1500, 0.25, 0.7)] }), snare2: snare(226, 0.14, 0.24, 2200, 0.7), snare3: snare(160, 0.3, 1.1, 1000, 0.7, { gate: 0.6, noise: [dust(1500, 0.4, 1.4)] }),
    hat: hat(480, 7600, 0.05, 0.45, 0, { level: -20 }), pedal: hat(480, 6800, 0.035, 0.55, 0, { level: -23 }), open: hat(480, 7000, 0.42, 0.45, 0), tomF: tom(68, 0.9, 2.4, 0.3, { gate: 0.55, noise: [dust(600, 0.15, 0.8)] }), tomL: tom(92, 0.85, 2.4, 0.3, { gate: 0.5, noise: [dust(700, 0.15, 0.8)] }), tomM: tom(128, 0.75, 2.4, 0.3, { gate: 0.46, noise: [dust(850, 0.15, 0.8)] }), tomH: tom(176, 0.65, 2.4, 0.3, { gate: 0.42, noise: [dust(1000, 0.15, 0.8)] }),
    crash: crash(380, 3900, 2.6), ride: ride(540, 3500, 1.6), cowbell: cowbell(545, 0.26), tamb: tambourine(1300, 0.14), perc: { tones: [{ hz: 210, from: 1250, sweep: 0.07, decay: 0.32, amp: 1 }], level: -13 },
  }, {}, -1),

  kit('glitch', 'Glitch and gloss', 'Clipped kicks, digital clicks, zaps and stutters for hyper and broken electronic songs.', ['electronic', 'hyper', 'glitch', 'experimental', 'bright'], {
    kick2: kick(64, 1400, 0.007, 0.14, 0.6, 0, { drive: 0.9 }), kick: kick(55, 980, 0.012, 0.3, 0.7, 0, { drive: 1, level: -6.5 }), rim: { tones: [{ hz: 2900, from: 7000, sweep: 0.003, decay: 0.02, amp: 1, wave: 'square' }], level: -18 }, snare: snare(262, 0.08, 0.15, 4800, 0.85, { drive: 0.9, crush: { bits: 7, hold: 3 } }), clap: clap(2500, 0.0055, 0.13, { drive: 0.8 }), snare2: { tones: [{ hz: 330, from: 2600, sweep: 0.012, decay: 0.1, amp: 0.8, wave: 'square' }], noise: [{ type: 'highpass', hz: 5600, decay: 0.09, amp: 0.8 }], drive: 0.5, level: -13 }, snap: snap(3100, 0.05, { crush: { bits: 6, hold: 4 } }),
    hat: hat(1480, 11200, 0.016, 0.2, 2), pedal: hat(1480, 9800, 0.01, 0.1, 2, { level: -21 }), hat2: { metal: [{ hz: 1480, set: 2, hp: 8200, decay: 0.07, amp: 1 }], crush: { bits: 5, hold: 3 }, level: -20 }, open: hat(1480, 9000, 0.22, 0.3, 2), tomF: { tones: [{ hz: 64, from: 1100, sweep: 0.05, decay: 0.34, amp: 1, wave: 'triangle' }], drive: 0.6, level: -11 }, tomL: { tones: [{ hz: 96, from: 1600, sweep: 0.045, decay: 0.3, amp: 1, wave: 'triangle' }], drive: 0.6, level: -11 }, tomH: { tones: [{ hz: 180, from: 2800, sweep: 0.04, decay: 0.24, amp: 1, wave: 'triangle' }], drive: 0.6, level: -12 },
    crash: crash(900, 6800, 1.4, { crush: { bits: 8, hold: 2 } }), ride: ride(1600, 4700, 0.5), perc: { tones: [{ hz: 1650, decay: 0.05, amp: 0.8 }, { hz: 2470, decay: 0.09, amp: 0.5 }], level: -18 }, stutter: { noise: [{ type: 'bandpass', hz: 3600, q: 1.1, decay: 0.05, amp: 1, bursts: [0.06, 0.115, 0.165, 0.21, 0.25, 0.285, 0.315, 0.34, 0.36] }], drive: 0.5, level: -16 },
  }),
  kit('festival', 'Festival drive', 'A bright, layered kick, stadium claps and wide noise for big drops.', ['electronic', 'edm', 'festival', 'dance', 'loud'], {
    kick2: kick(56, 480, 0.016, 0.24, 0.6, 0.1, { drive: 0.5 }), kick: kick(51, 620, 0.02, 0.4, 0.8, 0.15, { drive: 0.6, level: -6.5 }), rim: rim(1420, 0.03, { noise: [dust(2600, 0.2, 0.3)] }), snare: snare(218, 0.15, 0.36, 2400, 0.75, { drive: 0.4, noise: [dust(3000, 0.25, 0.45)] }), clap: clap(1750, 0.009, 0.42, { noise: [dust(2200, 0.3, 0.55)] }), snare2: snare(286, 0.09, 0.2, 3600, 0.8, { drive: 0.4 }), snare3: snare(182, 0.22, 0.7, 1700, 0.75, { drive: 0.3, noise: [dust(1900, 0.35, 0.9)] }),
    hat: hat(660, 9000, 0.045, 0.7, 2), pedal: hat(660, 8000, 0.03, 0.8, 2, { level: -22 }), hat2: hat(660, 8400, 0.15, 0.75, 2, { level: -18 }), open: hat(660, 7600, 0.46, 0.8, 2, { level: -17 }), tomF: tom(70, 0.55, 3, 0.25, { drive: 0.4 }), tomL: tom(98, 0.48, 3, 0.25, { drive: 0.4 }), tomH: tom(160, 0.36, 3, 0.25, { drive: 0.4 }),
    crash: crash(450, 3800, 3.2, { level: -16, noise: [{ type: 'highpass', hz: 3200, decay: 2.8, amp: 0.5 }] }), ride: ride(600, 4200, 1.5, { level: -18 }), shaker: shaker(7000, 0.016, 0.05), impact: { tones: [{ hz: 42, from: 190, sweep: 0.06, decay: 2.2, amp: 1 }], noise: [{ type: 'lowpass', hz: 7000, to: 300, decay: 2.4, amp: 0.5 }], drive: 0.4, level: -9 },
  }, {}, -1.2),

  kit('motion', 'Impacts and textures', 'Risers, falls, swells and impacts for the seams of a song, and crackle, hiss, rain and wind to lie under it.', ['effect', 'cinematic', 'transition', 'textures', 'vinyl', 'ambient'], {
    kick: tom(46, 1.4, 2.2, 0.1, { level: -8 }), snare: snare(150, 0.3, 1.2, 800, 0.7, { noise: [dust(1200, 0.4, 1.6)], level: -12 }), clap: clap(1050, 0.019, 1.1, { noise: [dust(1700, 0.3, 1.4)], level: -14 }), crash: crash(290, 2600, 4.2, { level: -17 }), open: { noise: [{ type: 'highpass', hz: 5200, decay: 1.4, amp: 1 }], level: -21 },
    riser: { noise: [{ type: 'bandpass', hz: 300, to: 7500, q: 1.6, decay: 90, amp: 1 }], tones: [{ hz: 110, decay: 90, amp: 0.02 }], gate: 4, fade: [3.6, 0.02], level: -14 }, fall: { noise: [{ type: 'bandpass', hz: 6500, to: 180, q: 1.2, decay: 5, amp: 1 }], gate: 3, fade: [0.01, 1.2], level: -15 }, swell: { metal: [{ hz: 410, set: 0, hp: 2800, decay: 90, amp: 0.6 }], noise: [{ type: 'highpass', hz: 3600, decay: 90, amp: 0.4 }], gate: 2, fade: [1.95, 0.02], level: -16 },
    impact: { tones: [{ hz: 38, from: 240, sweep: 0.05, decay: 3, amp: 1 }], noise: [{ type: 'lowpass', hz: 5200, to: 160, decay: 3, amp: 0.7 }], drive: 0.6, level: -9 }, boom: { tones: [{ hz: 34, from: 88, sweep: 0.5, decay: 3.4, amp: 1, attack: 0.004 }, { hz: 68, from: 176, sweep: 0.5, decay: 2, amp: 0.25 }], drive: 0.3, level: -8 }, sweep: { noise: [{ type: 'bandpass', hz: 240, to: 9000, q: 2.4, attack: 0.3, decay: 90, amp: 1 }], gate: 1, fade: [0.5, 0.25], level: -16 },
    crackle: crackle(45, 6, { level: -27 }), hiss: { noise: [{ type: 'bandpass', hz: 5200, q: 0.3, decay: 90, amp: 1 }], gate: 6, fade: [0.5, 0.5], level: -32 }, rain: { noise: [{ type: 'bandpass', hz: 6000, q: 0.35, decay: 90, amp: 0.5 }], grains: [{ rate: 220, hz: 3800, q: 3, amp: 1, seconds: 6 }, { rate: 30, hz: 1500, q: 5, amp: 1.5, seconds: 6 }], gate: 6, fade: [0.8, 0.8], level: -25 },
    wind: { noise: [{ type: 'bandpass', hz: 340, to: 820, q: 4, attack: 1.5, decay: 90, amp: 1 }, { type: 'bandpass', hz: 900, to: 420, q: 3, attack: 2.5, decay: 90, amp: 0.5 }], gate: 6, fade: [1.2, 1.5], level: -22 }, stutter: { noise: [{ type: 'bandpass', hz: 1900, q: 0.8, decay: 0.07, amp: 1, bursts: [0.11, 0.22, 0.32, 0.41, 0.49, 0.56, 0.62, 0.67] }], tones: [{ hz: 190, decay: 0.06, amp: 0.3 }], level: -16 },
  }),
];

/** Every drum by the name used in `drum:<name>`. */
export const DRUMS: Record<string, { name: string; kit: string; spec: DrumSpec }> = Object.fromEntries(KITS.flatMap((k) => k.pieces.map((p) => [p.key, { name: p.name, kit: k.name, spec: p.spec }])));

export const kitPatch = (k: Kit): PadsPatch => ({ type: 'pads', name: k.name, pads: k.pieces.map((p) => ({ ...PAD_DEFAULTS, note: p.note, name: p.name, sound: `drum:${p.key}`, ...p.pad })) });
