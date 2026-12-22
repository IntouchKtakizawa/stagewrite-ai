// Accompaniment: the chords of the section played as a pattern, with each hand position close to the last.
import { chordPitchClasses } from '../theory';
import { barTicks, PPQ, STEP_TICKS } from '../timing';
import { pianoVoicing } from '../voicings';
import { floorBar, groupsOf } from './meter';
import { pick, seeded } from './random';
import { chordAt, homeChord, type ChordShape, type Key } from './scale';
import { shapeVelocity, type LineContext, type NoteDraft } from './line';

export type CompPattern = 'held' | 'broken' | 'updown' | 'alberti' | 'offbeat';

/** Put a voicing inside the range, moving notes by whole octaves only. */
function fitVoicing(voicing: number[], low: number, high: number): number[] {
  const out = voicing.map((n) => { let p = n; while (p < low) p += 12; while (p > high) p -= 12; return p; });
  return [...new Set(out)].filter((p) => p >= low && p <= high).sort((a, b) => a - b);
}

export function voicingsFor(chords: readonly ChordShape[], low: number, high: number): number[][] {
  let prev: number[] | undefined;
  const shift = Math.round((low + high) / 2 / 12 - 65 / 12) * 12;
  return chords.map((c) => { prev = pianoVoicing(c, prev); const v = fitVoicing(prev.map((n) => n + shift), low, high); return v.length ? v : [Math.round((low + high) / 2 / 12) * 12 + chordPitchClasses(c)[0]]; });
}

export function writeComping(o: LineContext & { pattern: CompPattern }): NoteDraft[] {
  const { ts, spans, start, end, low, high, pattern } = o;
  const key: Key = o, rand = seeded(o.seed);
  const bar = barTicks(ts), groups = groupsOf(ts);
  // Stretches of one chord inside the range. Where the section has no chords the home chord is held.
  const edges = [...new Set([start, end, ...spans.flatMap((s) => [s.start, s.end])])].filter((t) => t >= start && t <= end).sort((a, b) => a - b);
  const parts = edges.slice(0, -1).map((s, i) => ({ start: s, end: edges[i + 1], chord: chordAt(spans, s) ?? homeChord(key) }));
  // Seeds differ in how the pattern runs, not only in the notes.
  const speed = pattern === 'held' || pattern === 'offbeat' ? 0 : pick(groups[0] % PPQ === 0 && groups[0] === PPQ ? [2, 2, 1] : [2], rand) * STEP_TICKS;
  const turn = pick([0, 1, 2], rand), lift = rand() < 0.5;
  const voicings = voicingsFor(parts.map((p) => p.chord), low, high).map((v) => (lift && v.length > 2 && v[0] + 12 <= high ? [...v.slice(1), v[0] + 12].sort((a, b) => a - b) : v));
  const out: NoteDraft[] = [];
  const hit = (v: number[], at: number, dur: number) => { for (const pitch of v) out.push({ start: at, dur, pitch, vel: 74 }); };
  parts.forEach((p, i) => {
    const v = voicings[i];
    if (pattern === 'held') {
      const halves = turn === 0;
      for (let b = floorBar(p.start, ts); b < p.end; b += bar) {
        const from = Math.max(p.start, b), to = Math.min(p.end, b + bar);
        const middle = b + bar / 2;
        if (halves && Number.isInteger(bar / 2 / STEP_TICKS) && from < middle && middle < to && groups.length % 2 === 0) { hit(v, from, middle - from); hit(v, middle, to - middle); } else hit(v, from, to - from);
      }
      return;
    }
    if (pattern === 'offbeat') {
      for (let b = floorBar(p.start, ts); b < p.end; b += bar) {
        let t = b;
        for (const g of groups) { const at = t + Math.floor(g / STEP_TICKS / 2) * STEP_TICKS; if (at >= p.start && at < p.end) hit(v, at, Math.min(p.end - at, STEP_TICKS * (turn ? 1 : 2))); t += g; }
      }
      return;
    }
    const seq = pattern === 'broken' ? (turn === 1 ? [...v].reverse() : v)
      : pattern === 'updown' ? [...v, ...v.slice(1, -1).reverse()]
        : v.length > 2 ? [v[0], v[v.length - 1], v[Math.floor(v.length / 2)], v[v.length - 1]] : v;
    let k = 0;
    for (let t = p.start; t < p.end; t += speed) {
      // The figure starts again with the bar, so it stays readable in any metre.
      if (t % bar === 0) k = 0;
      out.push({ start: t, dur: Math.min(speed, p.end - t), pitch: seq[k++ % seq.length], vel: 70 });
    }
  });
  return out.length ? shapeVelocity(out, ts, 68) : out;
}
