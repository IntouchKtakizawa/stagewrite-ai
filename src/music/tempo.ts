// Where musical time falls in real time. A song has a tempo at its start and may change it later;
// every place that turns ticks into seconds goes through here, so they cannot disagree.
import { PPQ } from './timing';

export interface TempoPoint { id: string; tick: number; bpm: number }

interface Leg { tick: number; at: number; spt: number }

export class TempoMap {
  private legs: Leg[];
  /** Tempo at the start of the song. */
  readonly bpm: number;

  /** `changes` come after the start and in order; anything else is put right here. */
  constructor(bpm: number, changes: readonly Pick<TempoPoint, 'tick' | 'bpm'>[] = []) {
    this.bpm = bpm;
    this.legs = [{ tick: 0, at: 0, spt: 60 / bpm / PPQ }];
    for (const c of [...changes].sort((a, b) => a.tick - b.tick)) {
      const last = this.legs[this.legs.length - 1];
      const spt = 60 / c.bpm / PPQ;
      if (c.tick <= last.tick) last.spt = spt;
      else this.legs.push({ tick: c.tick, at: last.at + (c.tick - last.tick) * last.spt, spt });
    }
  }

  private leg(tick: number): Leg {
    const { legs } = this;
    let i = legs.length - 1;
    while (i > 0 && legs[i].tick > tick) i--;
    return legs[i];
  }

  /** Seconds from the start of the song. */
  seconds(tick: number): number {
    const l = this.leg(tick);
    return l.at + (tick - l.tick) * l.spt;
  }

  tick(seconds: number): number {
    const { legs } = this;
    let i = legs.length - 1;
    while (i > 0 && legs[i].at > seconds) i--;
    return legs[i].tick + (seconds - legs[i].at) / legs[i].spt;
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
