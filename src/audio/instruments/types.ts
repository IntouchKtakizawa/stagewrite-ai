export interface PatchNote { pitch: number; time: number; dur: number; /** 0..1 */ vel: number; /** Seconds into the note, when playback starts in the middle of it. */ offset?: number }
