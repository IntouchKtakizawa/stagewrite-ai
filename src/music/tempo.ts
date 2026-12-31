// Where musical time falls in real time. A song has a tempo at its start and may change it later;
// every place that turns ticks into seconds goes through here, so they cannot disagree.
import { PPQ, STEP_TICKS } from './timing';

export interface TempoPoint { id: string; tick: number; bpm: number; /** The tempo gets here gradually, from the change before it. */ glide?: boolean }

/** A gradual change is made of steps no longer than a sixteenth note, and of no more than this many. */
const STEPS = 512;

interface Leg { tick: number; at: number; spt: number }

export class TempoMap {
  private legs: Leg[];
  /** Tempo at the start of the song. */
  readonly bpm: number;

  /** `changes` come after the start and in order; anything else is put right here. */
  constructor(bpm: number, changes: readonly Pick<TempoPoint, 'tick' | 'bpm' | 'glide'>[] = []) {
    this.bpm = bpm;
    this.legs = [{ tick: 0, at: 0, spt: 60 / bpm / PPQ }];
    // Where the last change stands, and its tempo.
    let from = 0, was = bpm;
    for (const c of [...changes].sort((a, b) => a.tick - b.tick)) {
      if (c.glide && c.bpm !== was && c.tick > from) {
        const n = Math.min(STEPS, Math.ceil((c.tick - from) / STEP_TICKS)), at = (k: number) => Math.round(from + ((c.tick - from) * k) / n);
        // Each step goes at the tempo of its middle, so the whole takes as long as a smooth change would.
        for (let k = 0; k < n; k++) this.add(at(k), was + ((c.bpm - was) * (k + 0.5)) / n);
      }
      this.add(c.tick, c.bpm);
      from = c.tick; was = c.bpm;
    }
  }

  private add(tick: number, bpm: number) {
    const last = this.legs[this.legs.length - 1], spt = 60 / bpm / PPQ;
    if (tick <= last.tick) last.spt = spt;
    else this.legs.push({ tick, at: last.at + (tick - last.tick) * last.spt, spt });
  }

  /** Every tempo with the place where it begins, the steps of gradual changes too. */
  get steps(): { tick: number; bpm: number }[] { return this.legs.map((l) => ({ tick: l.tick, bpm: 60 / PPQ / l.spt })); }

  /** The last leg that begins at or before a place. */
  private find(place: number, key: 'tick' | 'at'): Leg {
    const { legs } = this;
    let lo = 0, hi = legs.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (legs[mid][key] <= place) lo = mid; else hi = mid - 1; }
    return legs[lo];
  }

  private leg(tick: number): Leg { return this.find(tick, 'tick'); }

  /** Seconds from the start of the song. */
  seconds(tick: number): number {
    const l = this.leg(tick);
    return l.at + (tick - l.tick) * l.spt;
  }

  tick(seconds: number): number {
    const l = this.find(seconds, 'at');
    return l.tick + (seconds - l.at) / l.spt;
  }

  /** Seconds between two places. */
  between(from: number, to: number): number { return this.seconds(to) - this.seconds(from); }

  /** Tick reached `seconds` after `from`. */
  after(from: number, seconds: number): number { return this.tick(this.seconds(from) + seconds); }

  bpmAt(tick: number): number { return 60 / PPQ / this.leg(tick).spt; }

  /** Seconds per tick at a place. */
  spt(tick: number): number { return this.leg(tick).spt; }

  same(o: TempoMap): boolean {
    return this === o || (this.legs.length === o.legs.length && this.legs.every((l, i) => l.tick === o.legs[i].tick && l.spt === o.legs[i].spt));
  }
}

const maps = new WeakMap<readonly TempoPoint[], TempoMap>();
/** The tempo map of a song. Kept while the song's tempo stays the same. */
export function tempoOf(p: { bpm: number; tempo?: readonly TempoPoint[] }): TempoMap {
  const changes = p.tempo ?? NONE;
  const hit = maps.get(changes);
  if (hit && hit.bpm === p.bpm) return hit;
  const map = new TempoMap(p.bpm, changes);
  maps.set(changes, map);
  return map;
}
const NONE: readonly TempoPoint[] = [];
