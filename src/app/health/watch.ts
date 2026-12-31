// Notices when playback skips. Browsers that count it are asked (AudioContext.playbackStats); in the others
// the audio clock falls behind the clock of the page whenever the sound was not ready in time.
export interface Stats { underrunEvents: number; underrunDuration: number }
export interface Reading {
  /** Seconds on the audio clock. */
  time: number;
  /** Seconds on the clock of the page, read at the same moment. */
  wall: number;
  stats: Stats | null;
}
export interface Dropouts {
  /** Interruptions, or null where the browser does not count them. */
  count: number | null;
  /** Seconds of sound that were lost. */
  lost: number;
  /** Whether it happened often enough of late to be worth a word. */
  trouble: boolean;
}
export const NO_DROPOUTS: Dropouts = { count: null, lost: 0, trouble: false };

/** Starting up is allowed to stumble. */
const SETTLE = 1.2;
/** The two clocks are read in steps, so a small difference means nothing. */
const SLACK = 0.08;
/** Longer than this between two readings means that the page slept, and nothing can be said about it. */
const ASLEEP = 8;
/** This many bad readings within so many seconds are trouble. One is bad luck. */
const OFTEN = 2, WITHIN = 30;

export class DropoutWatch {
  private began = -1;
  private last: Reading | null = null;
  /** How far the audio clock was behind when that was last accepted. */
  private behind = 0;
  private suspect = false;
  private bad: number[] = [];
  private out: Dropouts = NO_DROPOUTS;

  /** Playback starts, or goes on after something that may well interrupt it. What was counted before stays. */
  begin() { this.began = -1; this.last = null; this.suspect = false; }
  /** Forget everything, after something was done about it. */
  clear() { this.begin(); this.bad = []; this.out = NO_DROPOUTS; }
  get now(): Dropouts { return this.out; }

  read(r: Reading): Dropouts {
    const { last } = this;
    if (this.began < 0 || !last || r.wall - last.wall > ASLEEP || r.time < last.time) { this.began = r.wall; this.accept(r); return this.out; }
    if (r.wall - this.began < SETTLE) { this.accept(r); return this.out; }
    let count = 0, lost = 0;
    if (r.stats && last.stats) {
      count = Math.max(0, r.stats.underrunEvents - last.stats.underrunEvents);
      lost = count ? Math.max(0, r.stats.underrunDuration - last.stats.underrunDuration) : 0;
      this.last = r;
    } else {
      const late = r.wall - r.time - this.behind;
      // Seen twice, so that one odd reading of a clock is not taken for a gap.
      if (late > SLACK && this.suspect) { lost = late; this.accept(r); }
      else {
        this.suspect = late > SLACK;
        // Two clocks never run at quite the same speed.
        if (!this.suspect) this.behind += late * 0.2;
        this.last = r;
      }
    }
    if (lost > 0 || count) this.bad.push(r.wall);
    this.bad = this.bad.filter((t) => r.wall - t < WITHIN);
    const trouble = this.bad.length >= OFTEN;
    if (lost > 0 || count || trouble !== this.out.trouble) this.out = { count: r.stats ? (this.out.count ?? 0) + count : null, lost: this.out.lost + lost, trouble };
    return this.out;
  }
  private accept(r: Reading) { this.last = r; this.behind = r.wall - r.time; this.suspect = false; }
}
