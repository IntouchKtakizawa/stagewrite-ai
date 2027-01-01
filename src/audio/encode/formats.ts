// The kinds of sound file there are. Everything the app says about a kind comes from its row here: the choices
// in the export dialog, the size it expects, the name and type of the file. A kind that is added needs a row
// here and the function that makes it in `ENCODERS` in index.ts, which does not compile without one.

export type SoundType = 'wav' | 'flac' | 'mp3' | 'm4a' | 'opus';
/** Thousands of bits a second of the kinds that leave something out. */
export type Kbps = 128 | 160 | 192 | 256 | 320;
export interface SoundFormat {
  label: string;
  /** For the save dialog. */
  description: string;
  mime: string;
  extension: `.${string}`;
  /** Other endings that are right for the same contents. */
  aliases?: readonly `.${string}`[];
  /** Rates to choose from. None: every sample is kept, and there is a bit depth to choose instead. */
  kbps: readonly Kbps[];
  /** The only sample rate it has, where it does not take both. */
  rate?: 48000;
  /** Made by the browser, and only by some of them: `lossyType` says which one there is. Without this, it is always offered. */
  browser?: true;
}
const BROWSER_RATES = [128, 192, 256] as const;
/** In the order in which they are offered. */
export const SOUND_FORMATS: Readonly<Record<SoundType, SoundFormat>> = {
  wav: { label: 'WAV', description: 'WAV audio', mime: 'audio/wav', extension: '.wav', aliases: ['.wave'], kbps: [] },
  flac: { label: 'FLAC', description: 'FLAC audio', mime: 'audio/flac', extension: '.flac', kbps: [] },
  mp3: { label: 'MP3', description: 'MP3 audio', mime: 'audio/mpeg', extension: '.mp3', kbps: [128, 192, 256, 320] },
  m4a: { label: 'M4A', description: 'M4A audio', mime: 'audio/mp4', extension: '.m4a', kbps: BROWSER_RATES, browser: true },
  opus: { label: 'Opus', description: 'Opus audio', mime: 'audio/ogg', extension: '.opus', aliases: ['.ogg', '.oga'], kbps: BROWSER_RATES, rate: 48000, browser: true },
};
export const SOUND_TYPES = Object.keys(SOUND_FORMATS) as SoundType[];
export const isSmall = (type: SoundType) => SOUND_FORMATS[type].kbps.length > 0;
/** The rate that is nearest to the wanted one among those a kind has. */
export const nearestKbps = (type: SoundType, wanted: Kbps): Kbps => SOUND_FORMATS[type].kbps.reduce((a, b) => (Math.abs(b - wanted) < Math.abs(a - wanted) ? b : a), SOUND_FORMATS[type].kbps[0] ?? wanted);
