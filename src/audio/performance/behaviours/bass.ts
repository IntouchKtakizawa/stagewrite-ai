// One line under the band: it says where the beat is, so it strays least and leaves room between its notes.
import { STEP_TICKS } from '../../../music/timing';
import { TUNINGS } from '../../../music/voicings';
import { boardOf } from '../fretboard';
import { assign, connect, damp, deadNote, hitOf, settle, squeaks, strokes, swungTick, type Hit, type Spots } from '../fretted';
import { barAt, countTakes, gather, heed, humanise, playOf, weightAt } from '../human';
import { EARLIEST, type Behaviour, type Part, type PerformedNote } from '../types';

const TWO = 0, PICK = 1, PICK_DOWN = 2, THUMB = 3, UPRIGHT = 4;
/** Fret the hand likes to be at, for each position. */
const HOME = [0, 5, 9];

/** Dead notes on the sixteenth before a note, where nothing sounds but the note before it. */
function ghosts(part: Part, hits: readonly Hit[], spots: Spots, board: ReturnType<typeof boardOf>, amount: number): Hit[] {
  const out: Hit[] = [];
  hits.forEach((h, i) => {
    out.push(h);
    const next = hits[i + 1], t = next && next.tick - (barAt(part, next.tick).at % STEP_TICKS) - STEP_TICKS;
    if (!next || h.notes.length > 1 || t < h.tick + STEP_TICKS * 0.75) return;
    const tick = swungTick(part, t), from = h.notes[0];
    // A note that is written to go on is not stopped for it.
    if (h.end > next.tick + 24 || !spots.has(from) || part.tempo.between(tick, next.tick) < 0.07 || part.chance({ ...from, tick }, 'ghost') >= amount * 0.7) return;
    out.push({ ...hitOf([deadNote(part, board, spots, from, tick, from.vel * (0.3 + 0.08 * part.chance({ ...from, tick }, 'ghost loud')), 'ghost', 'dead', 'mute')]), dead: true });
  });
  return out;
}

/** The hand that plucks: two fingers take turns, a pick goes by the metre, a thumb is soft and dark. */
function pluck(part: Part, hits: readonly Hit[], way: number) {
  if (way === PICK || way === PICK_DOWN) strokes(part, hits);
  let bar = -1, turn = 0;
  for (const h of hits) {
    const now = barAt(part, h.tick).bar;
    if (now !== bar) { bar = now; turn = 0; }
    for (const n of h.notes) {
      const p = playOf(n), touch = Math.min(1, part.touch(n));
      if (way === PICK_DOWN && !n.touch?.stroke) p.stroke = 'down';
      if (way === THUMB) { p.layer = n.vel * 0.75; p.release ??= 0.12; }
      if (way === UPRIGHT) p.release ??= 0.3;
      n.vel *= 1 - touch * (way === TWO ? (turn % 2 ? 0.08 : 0) : way === PICK ? (p.stroke === 'up' ? 0.07 : 0) : way === THUMB ? 0.06 : 0);
    }
    turn++;
  }
}

/** Only what is written to be held together overlaps. Otherwise a note makes room for the next one. */
function leaveRoom(part: Part, hits: readonly Hit[], share: number) {
  const { tempo } = part;
  for (let i = 0; i + 1 < hits.length; i++) {
    const h = hits[i], next = hits[i + 1], to = next.notes[0];
    for (const n of h.notes) {
      const touch = Math.min(1, part.touch(n)), start = tempo.seconds(n.tick) + playOf(n).shift, stop = tempo.seconds(next.tick) + playOf(to).shift, over = tempo.seconds(n.tick + n.dur) + playOf(n).shift - stop;
      if (!touch || h.dead || over > 0.35 * (stop - start) && over > 0.25) continue;
      const gap = playOf(to).from || to.touch?.art === 'legato' ? 0 : Math.min(0.11 * share, (stop - start) * 0.4 * share) * touch;
      if (over > -gap) { n.dur = Math.max(20, tempo.tick(stop - gap - playOf(n).shift) - n.tick); if (n.held !== undefined) n.held = Math.min(n.held, n.dur); }
    }
  }
}

export const bass: Behaviour = {
  id: 'bass',
  params: [
    { id: 'technique', name: 'Played with', min: 0, max: 4, def: 0, unit: '', step: 1, options: ['Two fingers', 'Pick', 'Pick, all down', 'Thumb', 'Upright'], group: 'Right hand' },
    { id: 'position', name: 'Place on the neck', min: 0, max: 2, def: 0, unit: '', step: 1, options: ['Low', 'Middle', 'High'], group: 'Left hand' },
    { id: 'gap', name: 'Room between notes', min: 0, max: 100, def: 30, unit: '%', group: 'Right hand' },
    { id: 'lock', name: 'Lock to the kick', min: 0, max: 100, def: 60, unit: '%', group: 'Right hand' },
    { id: 'mute', name: 'Palm mute', min: 0, max: 100, def: 0, unit: '%', group: 'Right hand' },
    { id: 'ghost', name: 'Ghost notes', min: 0, max: 100, def: 0, unit: '%', group: 'Right hand' },
    { id: 'slide', name: 'Slides into long notes', min: 0, max: 100, def: 0, unit: '%', group: 'Left hand' },
    { id: 'noise', name: 'Fret noise', min: 0, max: 100, def: 15, unit: '%', group: 'Left hand' },
  ],
  presets: [
    { id: 'finger', name: 'Fingers', about: 'Two fingers in turn, round and even.', params: {} },
    { id: 'bass-tight', name: 'Tight pocket', about: 'Short notes, right on the beat.', params: { gap: 65, lock: 90, tight: 85, noise: 5 } },
    { id: 'neosoul', name: 'Neo-soul pocket', about: 'Behind the beat, with ghost notes and slides.', params: { push: 15, lock: 35, ghost: 40, slide: 35, gap: 40, articulation: 140, position: 1 } },
    { id: 'rock', name: 'Picked rock', about: 'A pick, always down, with hard accents.', params: { technique: PICK_DOWN, gap: 15, accent: 130, tight: 70 } },
    { id: 'jazz', name: 'Upright walking', about: 'One finger on a double bass. Notes ring into each other and lean forward a little.', params: { technique: UPRIGHT, gap: 5, push: -4, slide: 15, groove: 130, lock: 50, ghost: 8 } },
  ],
  perform(part) {
    const p = part.params, way = Math.round(p.technique ?? 0), own = part.info?.strings, board = boardOf(own && own.length >= 4 ? own : TUNINGS.bass.strings, 0, 20), lock = (p.lock ?? 0) / 100;
    heed(part.notes);
    const groups = gather(part.notes.filter((n) => n.vel > 0)), home = HOME[Math.round(p.position ?? 0)], spots = assign(part, groups, board, { fret: home, pull: home ? 0.12 : 0.03 });
    const hits = ghosts(part, groups.map(hitOf), spots, board, (p.ghost ?? 0) / 100);
    part.notes = hits.flatMap((h) => h.notes);
    humanise(part, { stray: 9 * (1 - 0.5 * lock), stress: 0.08, arch: 0.07, lengths: 0.04 }, { spread: false });
    // The drums of the song are not known here, so it is the strong beats that hold the bass: that is where the kick is.
    const push = (p.push ?? 0) / 1000;
    // With drums it is the kick that the bass holds on to, and without them the strong beats.
    const hold = (tick: number) => (part.kicks.size ? (part.kicks.has(Math.round(tick)) ? 1 : 0.4 * weightAt(part, tick)) : weightAt(part, tick));
    for (const n of part.notes) { const play = playOf(n); play.shift = Math.max(-EARLIEST, push + (play.shift - push) * (1 - 0.8 * lock * hold(n.tick))); }
    pluck(part, hits, way);
    damp(part, hits, (p.mute ?? 0) / 100);
    connect(part, hits, spots, { slur: 0.35, slide: (p.slide ?? 0) / 100, bend: 0, cents: way === UPRIGHT ? 8 : 0 });
    leaveRoom(part, hits, (p.gap ?? 0) / 100);
    settle(part, hits, spots);
    const notes: PerformedNote[] = [...part.notes, ...squeaks(part, hits, spots, board, (p.noise ?? 0) / 100, 4)];
    countTakes(notes);
    return notes;
  },
};
