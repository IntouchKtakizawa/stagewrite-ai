// What happens to chords when the metre under them changes: every chord stays in the bar it was in.
import type { Chord } from './theory';
import { barTicks, groupStarts, PPQ, STEP_TICKS, type TimeSignature } from './timing';

/** The longest a chord can be, in quarters. */
const LONGEST = 32;

/** New places inside one bar for changes at `places`, in the same order and none on top of another. Null when there are more of them than steps. */
function placesIn(places: readonly number[], from: TimeSignature, to: TimeSignature): number[] | null {
  const size = barTicks(to), scale = size / barTicks(from), spots = Array.from({ length: Math.ceil(size / STEP_TICKS) - 1 }, (_, i) => (i + 1) * STEP_TICKS);
  if (places.length > spots.length) return null;
  const felt = new Set(groupStarts(to)), was = new Set(groupStarts(from));
  // A change on a felt beat goes to the nearest felt beat that is free. One between beats goes to the nearest eighth.
  const cost = (place: number, spot: number) => Math.abs(spot - place * scale) + (felt.has(spot) || !was.has(place) ? 0 : PPQ * 4) + (spot % (PPQ / 2) && place % (PPQ / 2) === 0 ? PPQ : 0);
  // best[i][j]: the first i changes placed on spots before j.
  const best = [new Array<number>(spots.length + 1).fill(0)];
  for (let i = 1; i <= places.length; i++) {
    const row = [Infinity];
    for (let j = 1; j <= spots.length; j++) row.push(Math.min(row[j - 1], best[i - 1][j - 1] + cost(places[i - 1], spots[j - 1])));
    best.push(row);
  }
  const out: number[] = [];
  for (let i = places.length, j = spots.length; i > 0; j--) if (best[i][j] !== best[i][j - 1]) { out.unshift(spots[j - 1]); i--; }
  return out;
}

/** The chords in the new metre. A chord that filled whole bars still does, and the last one in a bar fills it up. */
export function refitChords(chords: readonly Chord[], from: TimeSignature, to: TimeSignature): Chord[] {
  const was = barTicks(from), size = barTicks(to), ends: number[] = [];
  let at = 0;
  for (const c of chords) ends.push(at += c.beats * PPQ);
  const moved = new Map<number, number>();
  for (const bar of new Set(ends.map((t) => Math.floor(t / was)))) {
    const inside = ends.filter((t) => t % was && Math.floor(t / was) === bar), spots = placesIn(inside.map((t) => t % was), from, to);
    if (!spots) return [...chords];
    inside.forEach((t, i) => moved.set(t, bar * size + spots[i]));
  }
  let last = 0;
  return chords.map((c, i) => {
    const end = moved.get(ends[i]) ?? (ends[i] / was) * size, beats = Math.min(LONGEST, (end - last) / PPQ);
    last = end;
    return beats === c.beats ? c : { ...c, beats };
  });
}
