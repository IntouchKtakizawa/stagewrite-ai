// Ready-made rows of effects for a channel. Plain data: put them on a channel with `newInsert`.
// Correction of the pitch stays chromatic here, because a chain cannot know the key of the song.

import type { MacroRecipe } from '../../state/macros';
import { effectOf } from './registry';
import { fillParams, toUnit } from './types';

export interface Chain { id: string; name: string; for: 'voice' | 'guitar' | 'bass' | 'keys' | 'synth' | 'strings' | 'drums'; about: string; inserts: readonly { type: string; params: Readonly<Record<string, number>> }[] }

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
    eq([CUT, 380, 0, 1], [CUT, 330], [BELL, 1700, 5, 1], [TOP, 3200, 0, 1], [TOP, 3300]), fx('compressor', { threshold: -30, ratio: 8, attack: 2, release: 60, makeup: 11.5 }), fx('gain', { width: 0 })] },
  { id: 'voice-vintage-radio', name: 'Vintage Radio Vocal', for: 'voice', about: 'An old set with valves and a small loudspeaker.', inserts: [
    eq([CUT, 210], [BELL, 900, 3, 0.8], [BELL, 2400, 2, 1.2], [TOP, 4600]), fx('tube', { mix: 70 }), fx('compressor', { threshold: -26, ratio: 6, attack: 6, release: 160, makeup: 8.5 }), fx('gain', { width: 0 }), fx('reverb', { size: 25, decay: 0.35, predelay: 0, early: 90, damp: 3500, lowcut: 250, mix: 10 })] },
  { id: 'voice-lofi', name: 'Lo-Fi Vocal', for: 'voice', about: 'Worn, dull and unsteady, like a cassette.', inserts: [
    eq([CUT, 150], [BELL, 1200, 2, 0.8], [TOP, 6500]), fx('compressor', { threshold: -26, ratio: 4, attack: 8, release: 120, makeup: 11.5 }), fx('lofi', { mix: 60 }), fx('reverb', { size: 40, decay: 0.7, predelay: 0, damp: 3500, lowcut: 200, mix: 14 })] },
  { id: 'voice-wide-backing', name: 'Wide Backing Vocal', for: 'voice', about: 'Several takes at the sides, leaving the middle to the lead.', inserts: [
    eq([CUT, 170], [BELL, 350, -3, 0.9], [BELL, 2800, -1.5, 0.8], [HIGH, 10000, 3]), fx('compressor', { threshold: -30, ratio: 5, attack: 4, release: 100, makeup: 14 }), fx('doubler', { voices: 1, mix: 80, detune: 15, drift: 70, time: 24, width: 100 }), fx('reverb', { size: 100, decay: 2, predelay: 15, lowcut: 300, mix: 20 })] },
  { id: 'voice-spoken', name: 'Spoken Voice', for: 'voice', about: 'For speech and podcasts: every word at the same level, close and dry.', inserts: [
    eq([CUT, 80], [LOW, 160, 1], [BELL, 380, -2.5, 1], [BELL, 3200, 2, 0.9]), fx('expander'), fx('compressor', { threshold: -26, ratio: 4, attack: 6, release: 140, makeup: 6 }), fx('deesser'), fx('limiter', { gain: 2, ceiling: -1.5 })] },
  { id: 'voice-modern-rap', name: 'Modern Rap Vocal', for: 'voice', about: 'Close, hard and very even, so that every word stands on the beat.', inserts: [
    eq([CUT, 90], [BELL, 300, -3, 1], [BELL, 2200, 1.5, 0.9], [BELL, 5000, 2.5, 0.8], [HIGH, 11000, 2]), fx('compressor', { threshold: -28, ratio: 6, attack: 2, release: 60, makeup: 11 }), fx('deesser'), fx('tube', { mix: 35 }), fx('slapback', { mix: 8 }), fx('reverb', { size: 30, decay: 0.5, predelay: 8, early: 70, lowcut: 300, mix: 8 })] },
  { id: 'voice-melodic-trap', name: 'Melodic Trap Vocal', for: 'voice', about: 'Firmly in tune, with dark echoes behind every line. Set the key in the pitch correction, and the time of the echoes to the tempo of the song.', inserts: [
    fx('tune', { mode: 1, strength: 100, speed: 18, vibrato: 20 }), eq([CUT, 110], [BELL, 320, -3, 1], [BELL, 4200, 2, 0.8], [HIGH, 12000, 3]), fx('compressor', { threshold: -27, ratio: 5, attack: 3, release: 70, makeup: 11 }), fx('deesser'), fx('tapedelay', { time: 375, feedback: 38, width: 70, lowcut: 300, highcut: 3500, mix: 18 }), fx('reverb', { size: 110, decay: 2.4, predelay: 25, damp: 6500, lowcut: 300, mix: 16 })] },
  { id: 'voice-hard-tune', name: 'Heavy Pitch Correction', for: 'voice', about: 'Every note jumps straight to its place, as an effect that is meant to be heard. Set the key in the pitch correction.', inserts: [
    fx('tune', { mode: 2, strength: 100, speed: 0, vibrato: 0 }), eq([CUT, 100], [BELL, 300, -2, 1], [HIGH, 10000, 2.5]), fx('compressor', { threshold: -25, ratio: 4, attack: 4, release: 80, makeup: 8 }), fx('deesser')] },
  { id: 'voice-natural-tune', name: 'Natural Pitch Correction', for: 'voice', about: 'Helps held notes into tune and leaves slides and vibrato alone. Set the key in the pitch correction.', inserts: [
    fx('tune', { mode: 0, strength: 65, speed: 110, vibrato: 90 }), eq([CUT, 75], [BELL, 280, -1, 1]), fx('compressor', { threshold: -20, ratio: 2, attack: 12, release: 150, makeup: 3 })] },
  { id: 'voice-airy-pop', name: 'Airy Pop Vocal', for: 'voice', about: 'Light and breathy, with a shine on top and soft copies at the sides.', inserts: [
    eq([CUT, 130], [BELL, 350, -3, 0.9], [BELL, 6000, 1.5, 0.7], [HIGH, 11500, 5]), fx('compressor', { threshold: -27, ratio: 3.5, attack: 6, release: 90, makeup: 9 }), fx('deesser'), fx('doubler', { voices: 1, mix: 24, detune: 8, time: 20, width: 100 }), fx('reverb', { size: 90, decay: 2, predelay: 35, damp: 12000, lowcut: 350, mix: 16 })] },
  { id: 'voice-aggressive-rap', name: 'Aggressive Rap', for: 'voice', about: 'Shouted through a desk that is turned up too far.', inserts: [
    eq([CUT, 120], [BELL, 400, -3, 1], [BELL, 1800, 3, 0.9]), fx('compressor', { threshold: -30, ratio: 8, attack: 1.5, release: 50, makeup: 12 }), fx('distortion', { drive: 14, mix: 30 }), fx('deesser'), fx('slapback', { mix: 10 }), fx('limiter', { gain: 0, ceiling: -1 })] },
  { id: 'voice-robotic', name: 'Robotic Vocal', for: 'voice', about: 'A machine that speaks in steps, always on a note. Give its vocoder another channel, and that one speaks.', inserts: [
    fx('tune', { mode: 2, strength: 100, speed: 0, vibrato: 0 }), fx('compressor', { threshold: -26, ratio: 5, attack: 3, release: 80, makeup: 8.5 }), fx('vocoder', { bands: 1, play: 0, octave: 2, wave: 35, detune: 3, attack: 2, release: 25, sibilance: 60 }), fx('reverb', { size: 30, decay: 0.5, predelay: 0, early: 80, lowcut: 200, mix: 9 })] },
  { id: 'voice-electronic', name: 'Electronic Vocal', for: 'voice', about: 'Half singer, half synthesiser, wide and with echoes.', inserts: [
    fx('tune', { mode: 1, strength: 100, speed: 12, vibrato: 10 }), eq([CUT, 110], [HIGH, 10000, 2]), fx('compressor', { threshold: -26, ratio: 4, attack: 4, release: 90, makeup: 13.5 }), fx('vocoder', { bands: 3, play: 0, detune: 22, wave: 30, release: 70, mix: 45 }), fx('chorus', { mix: 22 }), fx('pingpong', { mix: 14 }), fx('reverb', { size: 100, decay: 2, predelay: 20, lowcut: 250, mix: 14 })] },
  { id: 'voice-harmonies', name: 'Background Harmonies', for: 'voice', about: 'One singer becomes a small choir, a fifth above and a fourth below. For thirds, set the key in the harmony.', inserts: [
    fx('harmoniser', { scale: 0, first: 3, firstLevel: -5, second: 6, secondLevel: -5, human: 50, spread: 80 }), eq([CUT, 160], [BELL, 350, -2.5, 0.9], [BELL, 2800, -1.5, 0.8], [HIGH, 10000, 2]), fx('compressor', { threshold: -28, ratio: 4, attack: 5, release: 110, makeup: 9 }), fx('doubler', { voices: 1, mix: 45, detune: 12, drift: 60, time: 22, width: 100 }), fx('reverb', { size: 110, decay: 2.2, predelay: 12, lowcut: 300, mix: 22 })] },
  { id: 'voice-plate', name: 'Plate Reverb Vocal', for: 'voice', about: 'The dense, bright reverb of a steel plate behind a lead.', inserts: [
    eq([CUT, 90], [BELL, 300, -2, 1], [HIGH, 10000, 1.5]), fx('compressor', { threshold: -23, ratio: 3, attack: 8, release: 120, makeup: 6 }), fx('deesser'), fx('reverb', { size: 60, decay: 1.9, predelay: 20, damp: 11000, early: 0, lowcut: 220, mix: 24 })] },

  // Rap and R&B: channel presets for lead vocals and separately recorded ad-libs.
  { id: 'voice-midnight-rnb', name: 'Midnight R&B', for: 'voice', about: 'Warm and intimate for soft rap and melodic R&B, with a short tape echo and dark plate. Set the key for pitch correction.', inserts: [
    fx('expander', { threshold: -48, ratio: 1.6, range: 10, release: 250 }), fx('tune', { mode: 0, strength: 55, speed: 120, vibrato: 90 }), eq([CUT, 75], [BELL, 280, -2, 1], [BELL, 3200, 1, 0.8], [HIGH, 9500, 1.5]), fx('compressor', { threshold: -23, ratio: 3, attack: 12, release: 170, makeup: 7 }), fx('deesser', { freq: 6000, range: 6 }), fx('tube', { drive: 6, bias: 55, mix: 30 }), fx('tapedelay', { time: 250, feedback: 22, width: 70, lowcut: 250, highcut: 4000, mix: 10 }), fx('reverb', { size: 70, decay: 2.1, predelay: 35, damp: 4500, lowcut: 250, early: 15, mix: 17 })] },
  { id: 'voice-modern-trap', name: 'Modern Trap', for: 'voice', about: 'Fast, audible pitch correction, bright compressed lead vocals and rhythmic stereo echoes. Set the key and adjust the delay to your tempo.', inserts: [
    fx('gate', { threshold: -50, range: 12, attack: 2, hold: 100, release: 180 }), fx('tune', { mode: 2, strength: 100, speed: 5, vibrato: 5 }), eq([CUT, 100], [BELL, 310, -3, 1], [BELL, 4500, 2, 0.8], [HIGH, 11500, 3]), fx('compressor', { threshold: -27, ratio: 5, attack: 3, release: 85, makeup: 11 }), fx('deesser', { freq: 6500, range: 8 }), fx('delay', { left: 250, right: 375, cross: 25, feedback: 30, lowcut: 300, highcut: 5000, mix: 12 }), fx('reverb', { size: 85, decay: 1.8, predelay: 35, damp: 7000, lowcut: 300, mix: 12 })] },
  { id: 'voice-clean-rap', name: 'Clean Rap', for: 'voice', about: 'Punchy and articulate spoken rap, with no pitch correction and only a hint of room.', inserts: [
    fx('expander', { threshold: -48, ratio: 2, range: 12, attack: 2, release: 180 }), eq([CUT, 85], [BELL, 290, -2.5, 1], [BELL, 3500, 2, 0.9], [HIGH, 10000, 1.5]), fx('compressor', { threshold: -25, ratio: 4, attack: 10, release: 90, makeup: 8 }), fx('deesser', { freq: 5800, range: 7 }), fx('reverb', { size: 30, decay: 0.45, predelay: 12, lowcut: 250, early: 75, mix: 6 })] },
  { id: 'voice-dreamy-rap', name: 'Dreamy Rap', for: 'voice', about: 'A clear central lead surrounded by soft doubles, wide echoes and a long dark hall. Set the delay to your tempo.', inserts: [
    eq([CUT, 105], [BELL, 350, -2, 0.9], [HIGH, 9200, 2]), fx('compressor', { threshold: -24, ratio: 3.5, attack: 10, release: 150, makeup: 8 }), fx('deesser', { freq: 6000, range: 6 }), fx('doubler', { voices: 1, mix: 25, detune: 10, drift: 50, time: 23, width: 95 }), fx('pingpong', { time: 375, feedback: 42, width: 100, lowcut: 260, highcut: 3800, mix: 17 }), fx('reverb', { size: 160, decay: 3.8, predelay: 45, damp: 5000, lowcut: 280, early: 20, mix: 24 })] },
  { id: 'voice-adlib', name: 'Ad-lib', for: 'voice', about: 'A separate ad-lib track with shifted vocal colour, wide doubles and panning echoes; leaves room for the lead. Set the delay to your tempo.', inserts: [
    eq([CUT, 155], [BELL, 320, -2, 1], [BELL, 3000, -1.5, 0.8], [HIGH, 9500, 2]), fx('shifter', { pitch: 3, formants: 2, mix: 25 }), fx('compressor', { threshold: -27, ratio: 4, attack: 5, release: 110, makeup: 10 }), fx('deesser', { freq: 6200, range: 7 }), fx('doubler', { voices: 1, mix: 45, detune: 14, drift: 65, time: 28, width: 100 }), fx('pingpong', { time: 250, feedback: 38, width: 100, lowcut: 350, highcut: 4500, mix: 18 }), fx('reverb', { size: 105, decay: 2.3, predelay: 18, damp: 6000, lowcut: 320, mix: 19 })] },
  { id: 'voice-natural-studio', name: 'Natural Studio', for: 'voice', about: 'Transparent vocal cleanup, minimal pitch correction, gentle dynamics and a dry, natural tone. Set the key for singing.', inserts: [
    fx('expander', { threshold: -52, ratio: 1.5, range: 8, release: 300 }), fx('tune', { mode: 0, strength: 25, speed: 180, vibrato: 100 }), eq([CUT, 70], [BELL, 280, -1.5, 1], [HIGH, 10500, 1]), fx('compressor', { threshold: -20, ratio: 2, attack: 18, release: 180, makeup: 3.5 }), fx('deesser', { freq: 6000, ratio: 2.5, range: 4 })] },

  // ----------------------------------------------------------------------------------------------- guitar
  { id: 'guitar-indie-clean', name: 'Indie Clean', for: 'guitar', about: 'Bright, bouncy and clean, with some chorus.', inserts: [
    fx('compressor', { threshold: -26, ratio: 4, attack: 20, release: 120, makeup: 4 }), fx('amp', { model: 0, drive: 3.5, bass: 4, middle: 5, treble: 6.5, presence: 5, master: 4 }), fx('cab', { cabinet: 1, mic: 0, position: 30, distance: 5, lowcut: 90 }), fx('chorus', { mix: 25 }), fx('reverb', { size: 45, decay: 0.9, lowcut: 200, mix: 13 })] },
  { id: 'guitar-dream-pop', name: 'Dream Pop', for: 'guitar', about: 'Shimmering layers that melt into each other.', inserts: [
    fx('compressor', { threshold: -28, ratio: 4, attack: 12, release: 200, makeup: 5 }), fx('amp', { model: 0, drive: 5, bass: 4, middle: 5, treble: 6, presence: 5, master: 4, level: 4 }), fx('cab', { cabinet: 1, mic: 2, position: 40, distance: 12, lowcut: 120 }), fx('chorus', { mix: 45 }), fx('pingpong', { mix: 26 }), fx('reverb', { size: 160, decay: 4, predelay: 25, damp: 7500, lowcut: 220, mix: 32 })] },
  { id: 'guitar-classic-rock', name: 'Classic Rock', for: 'guitar', about: 'A cranked amplifier with a big closed cabinet.', inserts: [
    fx('amp', { model: 1, drive: 5.5, bass: 5, middle: 6.5, treble: 6, presence: 5, master: 6, sag: 55, level: -4.5 }), fx('cab', { cabinet: 2, mic: 0, position: 25, distance: 4, lowcut: 80 }), eq([BELL, 400, -1.5, 1], [BELL, 2600, 1.5, 0.9]), fx('reverb', { size: 50, decay: 0.8, early: 70, lowcut: 200, mix: 9 })] },
  { id: 'guitar-modern-metal', name: 'Modern Metal', for: 'guitar', about: 'Tight, heavy and silent between the notes.', inserts: [
    fx('gate'), eq([CUT, 110], [BELL, 900, 3, 0.7]), fx('amp', { model: 2, drive: 5.5, bass: 5, middle: 4.5, treble: 6, presence: 6, master: 4, sag: 10, level: -1 }), fx('cab', { cabinet: 2, mic: 0, position: 35, distance: 3, lowcut: 75, highcut: 9500 }), eq([BELL, 300, -2, 1.1], [BELL, 4200, -1.5, 2])] },
  { id: 'guitar-blues', name: 'Blues', for: 'guitar', about: 'On the edge: clean when played softly, singing when played hard.', inserts: [
    fx('amp', { model: 1, drive: 2, bass: 5, middle: 6, treble: 5.5, presence: 4, master: 6, sag: 80, level: -3 }), fx('cab', { cabinet: 0, mic: 1, position: 25, distance: 8, lowcut: 85 }), fx('reverb', { size: 55, decay: 1.4, predelay: 5, damp: 5000, lowcut: 200, mix: 15 })] },
  { id: 'guitar-ambient', name: 'Ambient', for: 'guitar', about: 'Every note grows into a cloud.', inserts: [
    fx('compressor', { threshold: -32, ratio: 6, attack: 25, release: 400, makeup: 7 }), fx('amp', { model: 0, drive: 3, bass: 4, middle: 5, treble: 5, presence: 3, master: 3, level: 7.5 }), fx('cab', { cabinet: 1, mic: 1, position: 50, distance: 20, lowcut: 130 }), fx('delay', { mix: 35 }), fx('reverb', { size: 200, decay: 9, predelay: 50, damp: 5000, lowcut: 250, early: 0, mix: 50 })] },
  { id: 'guitar-lofi', name: 'Lo-Fi', for: 'guitar', about: 'Small, warm and slightly out of shape.', inserts: [
    fx('amp', { model: 0, drive: 7, bass: 5, middle: 7, treble: 4, presence: 2, master: 5, sag: 70, level: -4 }), fx('cab', { cabinet: 0, mic: 1, position: 60, distance: 15, lowcut: 140, highcut: 5000 }), fx('lofi', { mix: 60 }), fx('reverb', { size: 35, decay: 0.6, damp: 3500, lowcut: 200, mix: 14 })] },
  { id: 'guitar-acoustic', name: 'Acoustic Enhancement', for: 'guitar', about: 'For a recorded acoustic guitar: less boom and quack, more air.', inserts: [
    eq([CUT, 75], [BELL, 190, -2.5, 1.1], [BELL, 1500, -2, 0.9], [BELL, 5200, 1.5, 0.8], [HIGH, 10500, 3]), fx('compressor', { threshold: -22, ratio: 2.5, attack: 25, release: 150, makeup: 4 }), fx('doubler', { mix: 14, detune: 5, time: 14, drift: 30 }), fx('reverb', { size: 70, decay: 1.3, predelay: 15, lowcut: 250, mix: 10 })] },
  { id: 'guitar-echo', name: 'Amp and Echo', for: 'guitar', about: 'A warm amplifier with a tape echo behind it.', inserts: [
    fx('compressor', { threshold: -24, ratio: 3, attack: 15, release: 150, makeup: 3 }), fx('amp', { model: 1, drive: 3, bass: 5, middle: 6, treble: 6, presence: 5, master: 5 }), fx('cab', { cabinet: 1, mic: 0, position: 30, distance: 5, lowcut: 90 }), fx('tapedelay', { time: 375, feedback: 42, width: 40, mix: 26 }), fx('reverb', { size: 60, decay: 1.2, lowcut: 220, mix: 10 })] },

  // ------------------------------------------------------------------------------------------------- bass
  { id: 'bass-clean', name: 'Clean Bass', for: 'bass', about: 'Round, even and deep.', inserts: [
    fx('compressor', { threshold: -24, ratio: 4, attack: 20, release: 150, makeup: 3 }), fx('amp', { model: 3, drive: 2.5, bass: 6, middle: 5, treble: 4.5, presence: 3, master: 4, level: -6 }), fx('cab', { cabinet: 4, mic: 0, position: 35, distance: 6, lowcut: 32 })] },
  { id: 'bass-rock', name: 'Rock Bass', for: 'bass', about: 'Growl that cuts through guitars.', inserts: [
    fx('amp', { model: 3, drive: 7, bass: 6, middle: 6.5, treble: 6, presence: 6, master: 5 }), fx('cab', { cabinet: 5, mic: 0, position: 25, distance: 5, lowcut: 40 }), fx('compressor', { threshold: -22, ratio: 5, attack: 12, release: 100, makeup: 0.5 })] },
  { id: 'bass-octave', name: 'Octave Bass', for: 'bass', about: 'A guitar or a high bass line with a deep one underneath, one note at a time.', inserts: [
    fx('octaver', { down: 75, dry: 80, tone: 20 }), fx('compressor', { threshold: -24, ratio: 4, attack: 10, release: 120, makeup: 7.5 }), eq([CUT, 30], [LOW, 80, 2], [BELL, 300, -2, 1]), fx('limiter', { gain: 0, ceiling: -1 })] },
  { id: 'bass-funk', name: 'Auto-wah Bass', for: 'bass', about: 'A filter that opens with every hard note.', inserts: [
    fx('compressor', { threshold: -22, ratio: 3, attack: 15, release: 100, makeup: 6.5 }), fx('wah', { mode: 1, position: 0, sense: 75, low: 170, high: 1200, q: 3, mix: 65 }), eq([CUT, 35], [LOW, 90, 2.5])] },
  { id: 'bass-808', name: '808 Drive', for: 'bass', about: 'A deep 808 that is also heard on a telephone: overtones on top, the low end left whole.', inserts: [
    eq([CUT, 25], [LOW, 60, 1.5], [BELL, 250, -2, 0.9]), fx('overdrive', { drive: 18, mix: 35 }), fx('compressor', { threshold: -20, ratio: 4, attack: 15, release: 120, makeup: 4.5 }), fx('limiter', { gain: 0, ceiling: -1 })] },
  { id: 'bass-808-hard', name: 'Hard 808', for: 'bass', about: 'Crushed and loud, for the front of a trap beat.', inserts: [
    fx('distortion', { drive: 20, mix: 45 }), eq([CUT, 28], [LOW, 55, 2.5], [TOP, 6000]), fx('compressor', { threshold: -24, ratio: 8, attack: 8, release: 80, makeup: 6.5 }), fx('limiter', { gain: 0, ceiling: -1 })] },
  { id: 'bass-synth-wide', name: 'Wide Synth Bass', for: 'bass', about: 'Chorus and grit above, and the lowest notes in the middle, where they belong.', inserts: [
    fx('tube', { mix: 50 }), fx('chorus', { mix: 30 }), fx('imager', { width: 130, bass: 1, bassTo: 150 }), fx('compressor', { threshold: -22, ratio: 3, attack: 15, release: 120, makeup: 5.5 })] },

  // ------------------------------------------------------------------------------------------------- keys
  { id: 'keys-room', name: 'Small Room', for: 'keys', about: 'Piano, organ or synth as if played in the room with you.', inserts: [
    eq([CUT, 40], [BELL, 300, -1.5, 0.9], [HIGH, 9000, 1]), fx('reverb', { size: 35, decay: 0.6, predelay: 4, damp: 7500, early: 75, lowcut: 150, mix: 22 })] },
  { id: 'keys-hall', name: 'Concert Hall', for: 'keys', about: 'A long, open reverb behind a piano or strings.', inserts: [
    eq([CUT, 40], [BELL, 320, -1.5, 0.9]), fx('gain', { gain: 2.5 }), fx('reverb', { size: 150, decay: 3, predelay: 26, damp: 5500, early: 30, lowcut: 180, mix: 30 })] },
  { id: 'keys-warm', name: 'Warm Keys', for: 'keys', about: 'Round and soft, with the edge taken off.', inserts: [
    eq([CUT, 35], [LOW, 180, 1.5], [BELL, 3200, -2, 0.8], [HIGH, 8000, -2]), fx('tape', { mix: 60 }), fx('compressor', { threshold: -20, ratio: 2, attack: 20, release: 180, makeup: 2 })] },
  { id: 'keys-dream', name: 'Floating Keys', for: 'keys', about: 'Wide and slow, with echoes from side to side.', inserts: [
    eq([CUT, 90], [HIGH, 8000, 1]), fx('gain', { gain: 6.5 }), fx('chorus', { mix: 35 }), fx('pingpong', { mix: 16 }), fx('reverb', { size: 160, decay: 4, predelay: 30, damp: 5000, lowcut: 220, mix: 32 })] },
  { id: 'keys-distorted', name: 'Distorted Piano', for: 'keys', about: 'A piano pushed through a broken amplifier, with its notes still clear.', inserts: [
    eq([CUT, 70], [BELL, 350, -3, 0.9]), fx('distortion', { drive: 16, mix: 45 }), fx('compressor', { threshold: -24, ratio: 4, attack: 10, release: 140, makeup: 6.5 }), eq([BELL, 3000, 1.5, 0.8], [TOP, 8000]), fx('reverb', { size: 50, decay: 0.9, lowcut: 250, mix: 12 })] },
  { id: 'keys-lofi', name: 'Lo-Fi Keys', for: 'keys', about: 'An old sample of a piano or electric piano: dull, swaying and a little dusty.', inserts: [
    eq([CUT, 90], [BELL, 900, 1.5, 0.8], [TOP, 5500]), fx('lofi', { wow: 45, flutter: 25, hiss: 10, crackle: 10, mix: 75 }), fx('compressor', { threshold: -24, ratio: 4, attack: 12, release: 150, makeup: 6.5 }), fx('reverb', { size: 40, decay: 0.7, damp: 3500, lowcut: 200, mix: 12 })] },
  { id: 'keys-slowed', name: 'Slowed Sample', for: 'keys', about: 'Three semitones down with everything in it, as if the record ran too slowly.', inserts: [
    fx('shifter', { pitch: -3, keep: 0 }), eq([CUT, 60], [LOW, 150, 1], [TOP, 7000]), fx('tape', { mix: 70 }), fx('reverb', { size: 90, decay: 2, damp: 4000, lowcut: 220, mix: 18 })] },

  // ------------------------------------------------------------------------------------------------ synth
  { id: 'synth-chorus', name: 'Synth Chorus', for: 'synth', about: 'One synth becomes several, spread from side to side.', inserts: [
    eq([CUT, 80], [HIGH, 9000, 1]), fx('chorus', { voices: 3, depth: 3, mix: 50 }), fx('gain', { gain: 4.5 }), fx('reverb', { size: 80, decay: 1.5, lowcut: 250, mix: 14 })] },
  { id: 'synth-phaser', name: 'Slow Phaser', for: 'synth', about: 'A pad or arpeggio that keeps turning.', inserts: [
    fx('phaser', { rate: 0.15, stages: 2, feedback: 45, mix: 50 }), fx('gain', { gain: 7 }), fx('tapedelay', { time: 375, feedback: 45, width: 80, mix: 18 }), fx('reverb', { size: 120, decay: 2.5, lowcut: 250, mix: 16 })] },
  { id: 'synth-distorted', name: 'Distorted Synth', for: 'synth', about: 'Rough and close, for a lead or a riff.', inserts: [
    eq([CUT, 90]), fx('distortion', { drive: 20, mix: 65 }), eq([BELL, 350, -2, 0.9], [BELL, 2500, 1.5, 0.9], [TOP, 11000]), fx('compressor', { threshold: -22, ratio: 4, attack: 8, release: 100, makeup: 2.5 })] },
  { id: 'synth-lead', name: 'Wide Lead', for: 'synth', about: 'A lead in front of the beat, with echoes that answer at the sides.', inserts: [
    eq([CUT, 120], [BELL, 3000, 1.5, 0.8]), fx('compressor', { threshold: -22, ratio: 3, attack: 10, release: 100, makeup: 5.5 }), fx('doubler', { mix: 25, detune: 8, time: 16, width: 100 }), fx('tapedelay', { time: 375, feedback: 40, width: 100, lowcut: 300, mix: 20 }), fx('reverb', { size: 90, decay: 1.8, lowcut: 300, mix: 14 })] },
  { id: 'synth-lofi-pad', name: 'Worn Pad', for: 'synth', about: 'A soft pad from an old tape, for a slow beat.', inserts: [
    eq([CUT, 110], [TOP, 6000]), fx('lofi', { wow: 55, flutter: 20, hiss: 8, crackle: 5, mix: 70 }), fx('gain', { gain: 7 }), fx('chorus', { mix: 25 }), fx('reverb', { size: 140, decay: 3, damp: 4500, lowcut: 250, mix: 24 })] },

  // ---------------------------------------------------------------------------------------------- strings
  { id: 'strings-wide', name: 'Wide Strings', for: 'strings', about: 'Strings all around the song, in a hall.', inserts: [
    eq([CUT, 60], [BELL, 400, -2, 0.9], [HIGH, 9000, 1.5]), fx('doubler', { voices: 1, mix: 30, detune: 7, drift: 50, time: 24, width: 100 }), fx('imager', { width: 125 }), fx('gain', { gain: 3 }), fx('reverb', { size: 150, decay: 3, predelay: 24, damp: 6500, early: 25, lowcut: 200, mix: 28 })] },
  { id: 'strings-film', name: 'Film Strings', for: 'strings', about: 'Dark and large, far behind everything else.', inserts: [
    eq([CUT, 40], [LOW, 150, 1.5], [BELL, 2800, -2, 0.8], [HIGH, 8000, -1.5]), fx('compressor', { threshold: -24, ratio: 2, attack: 40, release: 300, makeup: 5.5 }), fx('reverb', { size: 190, decay: 4.5, predelay: 35, damp: 4800, lowcut: 180, mix: 36 })] },
  { id: 'strings-sampled', name: 'Sampled Strings', for: 'strings', about: 'As if cut out of an old soul record, for a beat to be built on.', inserts: [
    eq([CUT, 140], [BELL, 1400, 2, 0.8], [TOP, 6500]), fx('tape', { mix: 80 }), fx('lofi', { wow: 30, hiss: 10, crackle: 15, mix: 50 }), fx('compressor', { threshold: -24, ratio: 4, attack: 15, release: 150, makeup: 5.5 })] },

  // ------------------------------------------------------------------------------------------------ drums
  { id: 'drums-room', name: 'Drum Room', for: 'drums', about: 'A beat with a live room around it.', inserts: [
    fx('compressor', { threshold: -20, ratio: 2.5, attack: 20, release: 120, makeup: 4 }), fx('reverb', { size: 60, decay: 0.8, predelay: 5, damp: 7000, early: 70, lowcut: 180, mix: 20 })] },
  { id: 'drums-punch', name: 'Punchy Drums', for: 'drums', about: 'Sharper hits that stand in front of the band.', inserts: [
    fx('transient', { attack: 35, sustain: -15 }), eq([CUT, 30], [LOW, 80, 2], [BELL, 400, -3, 1], [HIGH, 8000, 1.5]), fx('compressor', { threshold: -18, ratio: 3, attack: 25, release: 90, makeup: 1 }), fx('limiter', { gain: 0, ceiling: -1 })] },
  { id: 'drums-lofi', name: 'Dusty Beat', for: 'drums', about: 'Soft and worn, like a beat from an old record.', inserts: [
    eq([CUT, 45], [LOW, 110, 2], [TOP, 7500]), fx('tape', { mix: 80 }), fx('compressor', { threshold: -24, ratio: 4, attack: 12, release: 140, makeup: 6 })] },
  { id: 'drums-parallel', name: 'Parallel Punch', for: 'drums', about: 'Half of the beat is squashed flat and mixed under the other half: dense, and the hits stay sharp.', inserts: [
    fx('transient', { attack: 30, sustain: 10 }), fx('compressor', { threshold: -34, ratio: 10, attack: 3, release: 60, makeup: 10, mix: 40 }), eq([CUT, 30], [LOW, 70, 1.5], [BELL, 380, -2.5, 1]), fx('limiter', { gain: 0, ceiling: -1 })] },
  { id: 'drums-trap', name: 'Trap Drums', for: 'drums', about: 'Short, hard hits with a little dirt on top.', inserts: [
    fx('transient', { attack: 40, sustain: -25 }), fx('overdrive', { drive: 12, mix: 25 }), eq([CUT, 28], [LOW, 60, 2], [HIGH, 9000, 2]), fx('limiter', { gain: 0, ceiling: -1 })] },
  { id: 'drums-dub', name: 'Dub Drums', for: 'drums', about: 'Echoes on tape that run away behind the beat.', inserts: [
    fx('compressor', { threshold: -20, ratio: 3, attack: 15, release: 120, makeup: 6 }), fx('tapedelay', { time: 375, feedback: 60, width: 60, drive: 12, lowcut: 280, highcut: 3000, mix: 22 }), fx('reverb', { size: 60, decay: 1, lowcut: 300, mix: 10 })] },
];

// ---------- a few knobs for each ----------

/** Name of the knob, the controls it moves, and how far up from where the chain has them, as a share of their way. Below 0 is down. */
const KNOBS: readonly { name: string; moves: readonly (readonly [type: string, param: string, by: number])[] }[] = [
  { name: 'Space', moves: [['reverb', 'mix', 0.3], ['delay', 'mix', 0.3], ['pingpong', 'mix', 0.3], ['slapback', 'mix', 0.3], ['tapedelay', 'mix', 0.3], ['convolution', 'mix', 0.3]] },
  { name: 'Drive', moves: [['amp', 'drive', 0.25], ['tape', 'mix', 0.4], ['tube', 'mix', 0.4], ['lofi', 'mix', 0.4], ['overdrive', 'mix', 0.3], ['distortion', 'mix', 0.3]] },
  { name: 'Width', moves: [['chorus', 'mix', 0.3], ['doubler', 'mix', 0.3], ['imager', 'width', 0.2]] },
  { name: 'Machine', moves: [['vocoder', 'mix', 0.3]] },
  { name: 'Choir', moves: [['harmoniser', 'firstLevel', 0.15], ['harmoniser', 'secondLevel', 0.15]] },
  { name: 'Turning', moves: [['phaser', 'mix', 0.3]] },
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
