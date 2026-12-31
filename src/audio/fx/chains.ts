// Ready-made rows of effects for a channel. Plain data: put them on a channel with `newInsert`.
// Correction of the pitch stays chromatic here, because a chain cannot know the key of the song.

import type { MacroRecipe } from '../../state/macros';
import { effectOf } from './registry';
import { fillParams, toUnit } from './types';

export interface Chain { id: string; name: string; for: 'voice' | 'guitar' | 'bass' | 'keys' | 'drums'; about: string; inserts: readonly { type: string; params: Readonly<Record<string, number>> }[] }

/** Kinds of band in the eight-band equaliser. */
const CUT = 0, LOW = 1, BELL = 2, HIGH = 4, TOP = 5;
/** Settings of the eight-band equaliser from a list of kind, frequency, gain and sharpness. Bands left over are off. */
function eq(...bands: readonly (readonly [number, number, number?, number?])[]) {
  const params: Record<string, number> = {};
  for (let i = 0; i < 8; i++) {
    const n = i + 1, b = bands[i];
    params[`on${n}`] = b ? 1 : 0;
    if (b) { params[`t${n}`] = b[0]; params[`f${n}`] = b[1]; params[`g${n}`] = b[2] ?? 0; params[`q${n}`] = b[3] ?? 0.71; }
  }
  return { type: 'eq8', params };
}
const fx = (type: string, params: Record<string, number> = {}) => ({ type, params });

export const CHAINS: readonly Chain[] = [
  // ------------------------------------------------------------------------------------------------ voice
  { id: 'voice-clean', name: 'Clean Studio Vocal', for: 'voice', about: 'Clear and even, with a little room around it.', inserts: [
    eq([CUT, 85], [BELL, 280, -2.5, 1], [BELL, 3400, 1.5, 0.8], [HIGH, 11000, 2]), fx('compressor', { threshold: -22, ratio: 3, attack: 8, release: 120, makeup: 5.5 }), fx('deesser'), fx('reverb', { size: 60, decay: 1.2, predelay: 20, lowcut: 200, mix: 10 })] },
  { id: 'voice-indie-rock', name: 'Indie Rock Vocal', for: 'voice', about: 'Pushed forward and a little rough, with a short echo.', inserts: [
    eq([CUT, 110], [BELL, 350, -3, 1], [BELL, 1800, 2.5, 0.9], [BELL, 4500, 2, 0.8]), fx('compressor', { threshold: -28, ratio: 5, attack: 4, release: 80, makeup: 11 }), fx('tape', { mix: 60 }), fx('slapback', { mix: 16 }), fx('reverb', { size: 45, decay: 0.8, predelay: 5, early: 70, lowcut: 250, mix: 12 })] },
  { id: 'voice-warm-acoustic', name: 'Warm Acoustic Vocal', for: 'voice', about: 'Close and soft, for a singer with a guitar.', inserts: [
    eq([CUT, 70], [LOW, 180, 1.5], [BELL, 3000, -1, 0.8], [HIGH, 9000, 1]), fx('compressor', { threshold: -20, ratio: 2.2, attack: 15, release: 180, makeup: 3.5 }), fx('deesser'), fx('reverb', { size: 90, decay: 1.7, predelay: 28, damp: 5000, lowcut: 180, mix: 14 })] },
  { id: 'voice-pop', name: 'Pop Vocal', for: 'voice', about: 'In tune, bright and steady at the front of the song. Set the key in the pitch correction for best results.', inserts: [
    fx('tune', { mode: 0, strength: 80, speed: 60, vibrato: 60 }), eq([CUT, 100], [BELL, 260, -2.5, 1], [BELL, 5000, 2, 0.7], [HIGH, 12000, 3.5]), fx('compressor', { threshold: -26, ratio: 4, attack: 4, release: 80, makeup: 9 }), fx('deesser'), fx('doubler', { mix: 16, detune: 7, time: 18 }), fx('delay', { mix: 9 }), fx('reverb', { size: 70, decay: 1.6, predelay: 30, damp: 9000, lowcut: 250, mix: 13 })] },
  { id: 'voice-dreamy', name: 'Dreamy Vocal', for: 'voice', about: 'Wide and far away, in a long reverb.', inserts: [
    eq([CUT, 130], [BELL, 400, -2, 0.9], [HIGH, 9000, 2.5]), fx('compressor', { threshold: -25, ratio: 3.5, attack: 8, release: 150, makeup: 8 }), fx('doubler', { voices: 1, mix: 38, detune: 13, drift: 60, time: 24 }), fx('pingpong', { mix: 18 }), fx('reverb', { size: 170, decay: 4.5, predelay: 40, damp: 6000, lowcut: 220, early: 15, mix: 34 })] },
  { id: 'voice-telephone', name: 'Telephone Vocal', for: 'voice', about: 'Only the narrow band a telephone lets through.', inserts: [
    eq([CUT, 380, 0, 1], [CUT, 330], [BELL, 1700, 5, 1], [TOP, 3200, 0, 1], [TOP, 3300]), fx('compressor', { threshold: -30, ratio: 8, attack: 2, release: 60, makeup: 13 }), fx('gain', { width: 0 })] },
  { id: 'voice-vintage-radio', name: 'Vintage Radio Vocal', for: 'voice', about: 'An old set with valves and a small loudspeaker.', inserts: [
    eq([CUT, 210], [BELL, 900, 3, 0.8], [BELL, 2400, 2, 1.2], [TOP, 4600]), fx('tube', { mix: 70 }), fx('compressor', { threshold: -26, ratio: 6, attack: 6, release: 160, makeup: 10 }), fx('gain', { width: 0 }), fx('reverb', { size: 25, decay: 0.35, predelay: 0, early: 90, damp: 3500, lowcut: 250, mix: 10 })] },
  { id: 'voice-lofi', name: 'Lo-Fi Vocal', for: 'voice', about: 'Worn, dull and unsteady, like a cassette.', inserts: [
    eq([CUT, 150], [BELL, 1200, 2, 0.8], [TOP, 6500]), fx('compressor', { threshold: -26, ratio: 4, attack: 8, release: 120, makeup: 11.5 }), fx('lofi', { mix: 60 }), fx('reverb', { size: 40, decay: 0.7, predelay: 0, damp: 3500, lowcut: 200, mix: 14 })] },
  { id: 'voice-wide-backing', name: 'Wide Backing Vocal', for: 'voice', about: 'Several takes at the sides, leaving the middle to the lead.', inserts: [
    eq([CUT, 170], [BELL, 350, -3, 0.9], [BELL, 2800, -1.5, 0.8], [HIGH, 10000, 3]), fx('compressor', { threshold: -30, ratio: 5, attack: 4, release: 100, makeup: 14 }), fx('doubler', { voices: 1, mix: 80, detune: 15, drift: 70, time: 24, width: 100 }), fx('reverb', { size: 100, decay: 2, predelay: 15, lowcut: 300, mix: 20 })] },
  { id: 'voice-spoken', name: 'Spoken Voice', for: 'voice', about: 'For speech and podcasts: every word at the same level, with no room around it.', inserts: [
    eq([CUT, 80], [LOW, 160, 1], [BELL, 380, -2.5, 1], [BELL, 3200, 2, 0.9]), fx('expander'), fx('compressor', { threshold: -26, ratio: 4, attack: 6, release: 140, makeup: 6 }), fx('deesser'), fx('limiter', { gain: 2, ceiling: -1.5 })] },

  // ----------------------------------------------------------------------------------------------- guitar
  { id: 'guitar-indie-clean', name: 'Indie Clean', for: 'guitar', about: 'Bright, bouncy and clean, with some chorus.', inserts: [
    fx('compressor', { threshold: -26, ratio: 4, attack: 20, release: 120, makeup: 4 }), fx('amp', { model: 0, drive: 3.5, bass: 4, middle: 5, treble: 6.5, presence: 5, master: 4 }), fx('cab', { cabinet: 1, mic: 0, position: 30, distance: 5, lowcut: 90 }), fx('chorus', { mix: 25 }), fx('reverb', { size: 45, decay: 0.9, lowcut: 200, mix: 13 })] },
  { id: 'guitar-dream-pop', name: 'Dream Pop', for: 'guitar', about: 'Shimmering layers that melt into each other.', inserts: [
    fx('compressor', { threshold: -28, ratio: 4, attack: 12, release: 200, makeup: 5 }), fx('amp', { model: 0, drive: 5, bass: 4, middle: 5, treble: 6, presence: 5, master: 4 }), fx('cab', { cabinet: 1, mic: 2, position: 40, distance: 12, lowcut: 120 }), fx('chorus', { mix: 45 }), fx('pingpong', { mix: 26 }), fx('reverb', { size: 160, decay: 4, predelay: 25, damp: 7500, lowcut: 220, mix: 32 })] },
  { id: 'guitar-classic-rock', name: 'Classic Rock', for: 'guitar', about: 'A cranked amplifier with a big closed cabinet.', inserts: [
    fx('amp', { model: 1, drive: 5.5, bass: 5, middle: 6.5, treble: 6, presence: 5, master: 6, sag: 55, level: -2 }), fx('cab', { cabinet: 2, mic: 0, position: 25, distance: 4, lowcut: 80 }), eq([BELL, 400, -1.5, 1], [BELL, 2600, 1.5, 0.9]), fx('reverb', { size: 50, decay: 0.8, early: 70, lowcut: 200, mix: 9 })] },
  { id: 'guitar-modern-metal', name: 'Modern Metal', for: 'guitar', about: 'Tight, heavy and silent between the notes.', inserts: [
    fx('gate'), eq([CUT, 110], [BELL, 900, 3, 0.7]), fx('amp', { model: 2, drive: 5.5, bass: 5, middle: 4.5, treble: 6, presence: 6, master: 4, sag: 10, level: -1 }), fx('cab', { cabinet: 2, mic: 0, position: 35, distance: 3, lowcut: 75, highcut: 9500 }), eq([BELL, 300, -2, 1.1], [BELL, 4200, -1.5, 2])] },
  { id: 'guitar-blues', name: 'Blues', for: 'guitar', about: 'On the edge: clean when played softly, singing when played hard.', inserts: [
    fx('amp', { model: 1, drive: 2, bass: 5, middle: 6, treble: 5.5, presence: 4, master: 6, sag: 80 }), fx('cab', { cabinet: 0, mic: 1, position: 25, distance: 8, lowcut: 85 }), fx('reverb', { size: 55, decay: 1.4, predelay: 5, damp: 5000, lowcut: 200, mix: 15 })] },
  { id: 'guitar-ambient', name: 'Ambient', for: 'guitar', about: 'Every note grows into a cloud.', inserts: [
    fx('compressor', { threshold: -32, ratio: 6, attack: 25, release: 400, makeup: 7 }), fx('amp', { model: 0, drive: 3, bass: 4, middle: 5, treble: 5, presence: 3, master: 3, level: 3 }), fx('cab', { cabinet: 1, mic: 1, position: 50, distance: 20, lowcut: 130 }), fx('delay', { mix: 35 }), fx('reverb', { size: 200, decay: 9, predelay: 50, damp: 5000, lowcut: 250, early: 0, mix: 50 })] },
  { id: 'guitar-lofi', name: 'Lo-Fi', for: 'guitar', about: 'Small, warm and slightly out of shape.', inserts: [
    fx('amp', { model: 0, drive: 7, bass: 5, middle: 7, treble: 4, presence: 2, master: 5, sag: 70, level: -4 }), fx('cab', { cabinet: 0, mic: 1, position: 60, distance: 15, lowcut: 140, highcut: 5000 }), fx('lofi', { mix: 60 }), fx('reverb', { size: 35, decay: 0.6, damp: 3500, lowcut: 200, mix: 14 })] },
  { id: 'guitar-acoustic', name: 'Acoustic Enhancement', for: 'guitar', about: 'For a recorded acoustic guitar: less boom and quack, more air.', inserts: [
    eq([CUT, 75], [BELL, 190, -2.5, 1.1], [BELL, 1500, -2, 0.9], [BELL, 5200, 1.5, 0.8], [HIGH, 10500, 3]), fx('compressor', { threshold: -22, ratio: 2.5, attack: 25, release: 150, makeup: 2.5 }), fx('doubler', { mix: 14, detune: 5, time: 14, drift: 30 }), fx('reverb', { size: 70, decay: 1.3, predelay: 15, lowcut: 250, mix: 10 })] },

  // ------------------------------------------------------------------------------------------------- bass
  { id: 'bass-clean', name: 'Clean Bass', for: 'bass', about: 'Round, even and deep.', inserts: [
    fx('compressor', { threshold: -24, ratio: 4, attack: 20, release: 150, makeup: 3 }), fx('amp', { model: 3, drive: 2.5, bass: 6, middle: 5, treble: 4.5, presence: 3, master: 4 }), fx('cab', { cabinet: 4, mic: 0, position: 35, distance: 6, lowcut: 32 })] },
  { id: 'bass-rock', name: 'Rock Bass', for: 'bass', about: 'Growl that cuts through guitars.', inserts: [
    fx('amp', { model: 3, drive: 7, bass: 6, middle: 6.5, treble: 6, presence: 6, master: 5 }), fx('cab', { cabinet: 5, mic: 0, position: 25, distance: 5, lowcut: 40 }), fx('compressor', { threshold: -22, ratio: 5, attack: 12, release: 100, makeup: 4 })] },
  { id: 'bass-octave', name: 'Octave Bass', for: 'bass', about: 'A guitar or a high bass line with a deep one underneath, one note at a time.', inserts: [
    fx('octaver', { down: 75, dry: 80, tone: 20 }), fx('compressor', { threshold: -24, ratio: 4, attack: 10, release: 120, makeup: 3 }), eq([CUT, 30], [LOW, 80, 2], [BELL, 300, -2, 1]), fx('limiter', { gain: 0, ceiling: -1 })] },
  { id: 'bass-funk', name: 'Auto-wah Bass', for: 'bass', about: 'A filter that opens with every hard note.', inserts: [
    fx('compressor', { threshold: -22, ratio: 3, attack: 15, release: 100, makeup: 5 }), fx('wah', { mode: 1, position: 0, sense: 75, low: 170, high: 1200, q: 3, mix: 65 }), eq([CUT, 35], [LOW, 90, 2.5])] },
  // ------------------------------------------------------------------------------------------------- keys
  { id: 'keys-room', name: 'Small Room', for: 'keys', about: 'Piano, organ or synth as if played in the room with you.', inserts: [
    eq([CUT, 40], [BELL, 300, -1.5, 0.9], [HIGH, 9000, 1]), fx('reverb', { size: 35, decay: 0.6, predelay: 4, damp: 7500, early: 75, lowcut: 150, mix: 22 })] },
  { id: 'keys-hall', name: 'Concert Hall', for: 'keys', about: 'A long, open reverb behind a piano or strings.', inserts: [
    eq([CUT, 40], [BELL, 320, -1.5, 0.9]), fx('reverb', { size: 150, decay: 3, predelay: 26, damp: 5500, early: 30, lowcut: 180, mix: 30 })] },
  { id: 'keys-warm', name: 'Warm Keys', for: 'keys', about: 'Round and soft, with the edge taken off.', inserts: [
    eq([CUT, 35], [LOW, 180, 1.5], [BELL, 3200, -2, 0.8], [HIGH, 8000, -2]), fx('tape', { mix: 60 }), fx('compressor', { threshold: -20, ratio: 2, attack: 20, release: 180, makeup: 2 })] },
  { id: 'keys-dream', name: 'Floating Keys', for: 'keys', about: 'Wide and slow, with echoes from side to side.', inserts: [
    eq([CUT, 90], [HIGH, 8000, 1]), fx('gain', { gain: 5 }), fx('chorus', { mix: 35 }), fx('pingpong', { mix: 16 }), fx('reverb', { size: 160, decay: 4, predelay: 30, damp: 5000, lowcut: 220, mix: 32 })] },
  // ------------------------------------------------------------------------------------------------ drums
  { id: 'drums-room', name: 'Drum Room', for: 'drums', about: 'A beat with a live room around it.', inserts: [
    fx('compressor', { threshold: -20, ratio: 2.5, attack: 20, release: 120, makeup: 4 }), fx('reverb', { size: 60, decay: 0.8, predelay: 5, damp: 7000, early: 70, lowcut: 180, mix: 20 })] },
  { id: 'drums-punch', name: 'Punchy Drums', for: 'drums', about: 'Sharper hits that stand in front of the band.', inserts: [
    fx('transient', { attack: 35, sustain: -15 }), eq([CUT, 30], [LOW, 80, 2], [BELL, 400, -3, 1], [HIGH, 8000, 1.5]), fx('compressor', { threshold: -18, ratio: 3, attack: 25, release: 90, makeup: 1 }), fx('limiter', { gain: 0, ceiling: -1 })] },
  { id: 'drums-lofi', name: 'Dusty Beat', for: 'drums', about: 'Soft and worn, like a beat from an old record.', inserts: [
    eq([CUT, 45], [LOW, 110, 2], [TOP, 7500]), fx('tape', { mix: 80 }), fx('compressor', { threshold: -24, ratio: 4, attack: 12, release: 140, makeup: 6 })] },
];

// ---------- a few knobs for each ----------

/** Name of the knob, the controls it moves, and how far up from where the chain has them, as a share of their way. Below 0 is down. */
const KNOBS: readonly { name: string; moves: readonly (readonly [type: string, param: string, by: number])[] }[] = [
  { name: 'Space', moves: [['reverb', 'mix', 0.3], ['delay', 'mix', 0.3], ['pingpong', 'mix', 0.3], ['slapback', 'mix', 0.3]] },
  { name: 'Drive', moves: [['amp', 'drive', 0.25], ['tape', 'mix', 0.4], ['tube', 'mix', 0.4], ['lofi', 'mix', 0.4]] },
  { name: 'Width', moves: [['chorus', 'mix', 0.3], ['doubler', 'mix', 0.3]] },
  { name: 'Wah', moves: [['wah', 'sense', 0.25]] },
  { name: 'Low octave', moves: [['octaver', 'down', 0.25]] },
  { name: 'Evenness', moves: [['compressor', 'threshold', -0.15]] },
];
/** Knobs for a chain. In the middle each leaves the chain as it is, and it moves as far one way as the other. */
export function chainMacros(chain: { inserts: readonly { type: string; params?: Readonly<Record<string, number>> }[] }): MacroRecipe[] {
  return KNOBS.flatMap(({ name, moves }) => {
    const maps = chain.inserts.flatMap((i, at) => moves.filter((m) => m[0] === i.type).flatMap(([, param, by]) => {
      const d = effectOf(i.type)?.params.find((x) => x.id === param);
      if (!d) return [];
      const now = toUnit(d, fillParams([d], i.params)[param]), far = Math.min(Math.abs(by), now, 1 - now) * Math.sign(by);
      return Math.abs(far) < 0.01 ? [] : [{ at, param, from: now - far, to: now + far }];
    }));
    return maps.length ? [{ name, value: 0.5, maps }] : [];
  });
}
