// Lets the desk move a plugin's parameter as if it were an AudioParam. Plugins of the WAM format have
// none: they take events with a time, so a ramp becomes a row of them.

/** What the desk needs of a parameter that automation moves. */
export interface Driven { value: number; readonly minValue: number; readonly maxValue: number; setValueAtTime(value: number, time: number): unknown; linearRampToValueAtTime(value: number, time: number): unknown; cancelScheduledValues(time: number): unknown }
export interface PluginEvent { type: 'wam-automation'; time: number; data: { id: string; value: number; normalized: false } }
interface Events { scheduleEvents(...events: PluginEvent[]): void; clearEvents(): unknown }

/** Seconds between two events of a ramp. Plugins smooth over what is left. */
const STEP = 0.01;

export class PluginDrive {
  private waiting: PluginEvent[] = [];
  /** Sent, and perhaps not reached yet. */
  private sent: PluginEvent[] = [];
  private clear = false;
  private planned = false;
  private params = new Map<string, Driven>();
  private readonly node: Events;
  private readonly now: () => number;
  constructor(node: Events, now: () => number) { this.node = node; this.now = now; }

  param(id: string, min: number, max: number, start: number): Driven {
    const known = this.params.get(id);
    if (known) return known;
    let last = { time: 0, value: start };
    const add = (value: number, time: number) => { this.waiting.push({ type: 'wam-automation', time, data: { id, value, normalized: false } }); last = { time, value }; this.plan(); };
    const p: Driven = {
      get value() { return last.value; }, minValue: min, maxValue: max,
      setValueAtTime: add,
      linearRampToValueAtTime(value, time) {
        const { time: t0, value: v0 } = last, n = value === v0 ? 1 : Math.max(1, Math.ceil((time - t0) / STEP));
        for (let i = 1; i <= n; i++) add(v0 + ((value - v0) * i) / n, t0 + ((time - t0) * i) / n);
      },
      cancelScheduledValues: (time) => {
        const stays = (e: PluginEvent) => e.data.id !== id || e.time < time;
        this.waiting = this.waiting.filter(stays);
        // A plugin can only forget everything at once. What should have stayed is sent again.
        if (this.sent.some((e) => !stays(e))) { this.sent = this.sent.filter(stays); this.clear = true; this.plan(); }
      },
    };
    this.params.set(id, p);
    return p;
  }

  private plan() { if (!this.planned) { this.planned = true; queueMicrotask(() => this.flush()); } }
  /** Send what was planned. */
  flush() {
    this.planned = false;
    const now = this.now();
    this.sent = this.sent.filter((e) => e.time >= now);
    if (this.clear) { void this.node.clearEvents(); this.waiting = [...this.sent, ...this.waiting]; this.sent = []; this.clear = false; }
    if (!this.waiting.length) return;
    // In order of time: a plugin takes them as they come once it has begun to sort them.
    this.waiting.sort((a, b) => a.time - b.time);
    this.node.scheduleEvents(...this.waiting);
    this.sent.push(...this.waiting);
    this.waiting = [];
  }
}
