// Chords that are strummed or picked, for guitar and ukulele alike.
import { boardOf } from '../fretboard';
import { assign, bandHits, connect, damp, deadStrokes, hitOf, pick, settle, squeaks, strokes, strum, type Hit } from '../fretted';
import { countTakes, gather, heed, humanise, type Habits } from '../human';
import type { Part, PerformedNote } from '../types';

export interface Hands { tunings: readonly { strings: readonly number[] }[]; top: number; habits: Partial<Habits>; /** Strings, from the lowest, that squeak under fingers. */ wound: number }
/** Shortest chord that a picking pattern is played on, in ticks. */
const HELD = 420;

export function playChords(part: Part, hands: Hands): PerformedNote[] {
  const p = part.params, tuning = Math.round(p.tuning ?? 0), own = part.info?.strings, pattern = Math.round(p.pattern ?? 0) - 1;
  // A recorded instrument knows its strings. Another tuning is asked for on purpose.
  const strings = !tuning && hands.wound && own && own.length >= 6 ? own : hands.tunings[tuning].strings, board = boardOf(strings, Math.round(p.capo ?? 0), hands.top);
  heed(part.notes);
  const groups = gather(part.notes.filter((n) => n.vel > 0));
  let hits: Hit[], spots;
  if (part.band && part.channel === 'chords') {
    const band = bandHits(part, groups, board, Math.round(p.voicing ?? 0));
    ({ hits, spots } = band);
    if (pattern >= 0) hits = band.held.flatMap(({ span, hits: mine }) => {
      const whole = mine.find((h) => h.notes.length > 1);
      if (!whole) return mine;
      const from = mine[0].tick, loud = Math.max(...mine.map((h) => h.notes[0].vel));
      return pick(part, board, spots!, whole.notes.map((n) => { n.vel = loud; return n; }), from, Math.max(from + 60, span.start + span.length), pattern, false).map((h) => ({ ...h, frets: whole.frets }));
    });
    // The upper strings are what an up-stroke is heard by.
    else if (board.open.length > 4) { strokes(part, hits); for (const h of hits) if (h.up && h.notes.length > 4 && part.touch(h.notes[0])) h.notes = h.notes.slice(-4); }
  } else {
    spots = assign(part, groups, board, { fret: p.lead > 30 ? 5 : 0, pull: p.lead > 30 ? 0.1 : 0.02 });
    hits = groups.map(hitOf);
    if (pattern >= 0) {
      const chords = hits.map((h) => h.notes.length > 2 && h.end - h.tick >= HELD);
      hits = hits.flatMap((h, i) => {
        if (!chords[i]) return [h];
        let j = i + 1;
        while (j < hits.length && !chords[j] && hits[j].tick < h.end) j++;
        return pick(part, board, spots!, h.notes, h.tick, Math.min(h.end, chords[j] ? hits[j].tick : Infinity), pattern, true);
      });
    }
  }
  hits.sort((a, b) => a.tick - b.tick);
  hits = deadStrokes(part, hits, spots, board, (p.dead ?? 0) / 100);
  if (pattern < 0) strokes(part, hits); else for (const h of hits) if (h.notes.length > 1 && h.notes.some((n) => n.touch?.stroke)) strokes(part, [h]);
  part.notes = hits.flatMap((h) => h.notes);
  humanise(part, hands.habits, { spread: false });
  damp(part, hits, (p.mute ?? 0) / 100);
  strum(part, hits, spots, board, p.strum);
  const lead = (p.lead ?? 0) / 100;
  connect(part, hits, spots, { slur: 0.75, slide: 0.35 * lead, bend: 0.4 * lead, cents: 34 * lead });
  // High on the neck a string is short and fat, and open strings speak best.
  for (const h of hits) for (const n of h.notes) { const s = spots.get(n); if (s) n.vel = Math.min(1, n.vel * (1 + Math.min(1, part.touch(n)) * (s.f ? -0.006 * Math.min(12, s.f) : 0.03))); }
  settle(part, hits, spots);
  const notes = [...part.notes, ...squeaks(part, hits, spots, board, (p.noise ?? 0) / 100, hands.wound)];
  countTakes(notes);
  return notes;
}
