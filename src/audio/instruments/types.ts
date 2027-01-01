import type { NotePlay } from '../performance/types';
export interface PatchNote { pitch: number; time: number; dur: number; /** 0..1 */ vel: number; /** Seconds into the note, when playback starts in the middle of it. */ offset?: number; /** It may be bent. A recording then lasts up to this many times as long. */ slack?: number; /** Of one step of a pattern: semitones above the pad, and how far to the left or right of it. */ tune?: number; pan?: number; /** Knobs that lines move. */ led?: Led; /** How a recorded instrument of the library plays it. */ play?: NotePlay; /** Best recordings it may use, in place of what this device is set to. */ tier?: 1 | 2 | 3 }

/** The knobs of a channel that lines move while its notes sound, and the signal of each. */
export interface Led { ids: ReadonlySet<string>; signal(id: string): AudioNode }
