// Taking a stretch of time out of the whole song, or making room in it: sections with their chords and notes, and
// everything that lies on the timeline. The timeline itself is done in ripple.ts.
import { uid, type Chord } from '../music/theory';
import { barTicks, PPQ, sameTs } from '../music/timing';
import type { NoteEvent } from '../music/notes';
import { emptySection } from './project';
import { cutTime, insertTime } from './ripple';
import { LIMITS, sectionSig, sectionTicks, type ControlPoint, type Project, type Section } from './schema';

/** A song after the edit, or why it cannot be done. */
export type Timed = { project: Project } | { why: string };
export const WHOLE_BARS = 'Chords and notes go by whole bars. Put both ends of the loop region on bar lines and try again.';
const FULL = 'The song has no room for this.';

/** What is left of a note that is cut in front is played only when it is longer than this. */
const REST = 60;
interface Piece { section: Section; /** The pass it is part of, as section and round. */ of: string; whole: boolean; ticks: number }

/** The part of one pass between two ticks. Null when a chord would be cut where no chord can end. */
function part(p: Project, s: Section, from: number, to: number): Section | null {
  const chords: Chord[] = [];
  let at = 0;
  for (const c of s.chords) {
    const end = at + c.beats * PPQ, beats = (Math.min(end, to) - Math.max(at, from)) / PPQ;
    at = end;
    if (beats <= 0) continue;
    if (!Number.isInteger(beats * 4)) return null;
    chords.push(beats === c.beats ? c : { ...c, beats });
  }
  const drum = (id: string) => p.tracks.find((t) => t.id === id)?.kind === 'drum';
  const notes = Object.fromEntries(Object.entries(s.notes).map(([id, list]) => [id, list.flatMap((n): NoteEvent[] => {
    const start = Math.max(from, n.start), end = Math.min(to, n.start + n.dur);
    if (start >= to || end <= start || (start > n.start && (drum(id) || end - start < REST))) return [];
    return [{ ...n, start: start - from, dur: n.start + n.dur > to || start > n.start ? end - start : n.dur }];
  })] as const).filter(([, list]) => list.length));
  const controls = Object.entries(s.controls ?? {}).map(([id, list]): [string, ControlPoint[]] => {
    // A pedal that was down before the cut is still down after it.
    const held = new Map(list.filter((c) => c.tick < from).map((c) => [c.control, c])), inside = list.filter((c) => c.tick >= from && c.tick < to);
    return [id, [...[...held.values()].filter((h) => !inside.some((c) => c.control === h.control && c.tick === from)).map((c) => ({ ...c, tick: 0 })), ...inside.map((c) => ({ ...c, tick: c.tick - from }))]];
  }).filter(([, list]) => list.length);
  const { controls: _all, ...rest } = s;
  return { ...rest, repeat: 1, chords, notes, bars: barsOf(p, s, to - from), ...(controls.length ? { controls: Object.fromEntries(controls) } : {}) };
}
const barsOf = (p: Project, s: Section, ticks: number) => Math.max(1, Math.floor(ticks / barTicks(sectionSig(p, s))));

/** The song between two ticks. Rounds that stay whole and follow each other stay one section. */
function between(p: Project, from: number, to: number): Piece[] | null {
  const out: Piece[] = [];
  let at = 0;
  for (const s of p.sections) {
    const ticks = sectionTicks(s, p.timeSig);
    for (let pass = 0; pass < s.repeat; pass++, at += ticks) {
      const a = Math.max(from, at), b = Math.min(to, at + ticks), last = out[out.length - 1];
      if (b <= a) continue;
      if (b - a === ticks) {
        if (pass && last?.whole && last.section.id === s.id) last.section = { ...last.section, repeat: last.section.repeat + 1 };
        else out.push({ section: { ...s, repeat: 1 }, of: `${s.id} ${pass}`, whole: true, ticks });
        continue;
      }
      const section = part(p, s, a - at, b - at);
      if (!section) return null;
      out.push({ section, of: `${s.id} ${pass}`, whole: false, ticks: b - a });
    }
  }
  return out;
}

/** Two parts of one pass, one after the other. A chord or note that was cut in two is one again. */
function mend(p: Project, l: Piece, r: Piece): Piece {
  const first = l.section.chords.at(-1), chords = first && r.section.chords[0]?.id === first.id ? [...l.section.chords.slice(0, -1), { ...first, beats: first.beats + r.section.chords[0].beats }, ...r.section.chords.slice(1)] : [...l.section.chords, ...r.section.chords];
  const notes: Record<string, NoteEvent[]> = {}, controls: Record<string, ControlPoint[]> = {};
  for (const id of new Set([...Object.keys(l.section.notes), ...Object.keys(r.section.notes)])) {
    const left = l.section.notes[id] ?? [], right = r.section.notes[id] ?? [], again = new Map(right.map((n) => [n.id, n])), ids = new Set(left.map((n) => n.id));
    notes[id] = [...left.map((n) => (again.has(n.id) ? { ...n, dur: n.dur + again.get(n.id)!.dur } : n)), ...right.filter((n) => !ids.has(n.id)).map((n) => ({ ...n, start: n.start + l.ticks }))];
  }
  for (const id of new Set([...Object.keys(l.section.controls ?? {}), ...Object.keys(r.section.controls ?? {})])) controls[id] = [...(l.section.controls?.[id] ?? []), ...(r.section.controls?.[id] ?? []).map((c) => ({ ...c, tick: c.tick + l.ticks }))];
  const ticks = l.ticks + r.ticks;
  return { ...l, ticks, section: { ...l.section, chords, notes, bars: barsOf(p, l.section, ticks), ...(Object.keys(controls).length ? { controls } : {}) } };
}

/** Sections made of pieces, each under an id of its own. `copies` is told which section a new one comes from. Null when a piece would not be as long as it has to be. */
function settle(p: Project, pieces: readonly Piece[], copies: Map<string, string>): Section[] | null {
  const used = new Set<string>();
  if (pieces.some((x) => sectionTicks(x.section, p.timeSig) !== x.ticks)) return null;
  return pieces.map(({ section: s }) => {
    if (!used.has(s.id)) { used.add(s.id); return s; }
    const id = uid();
    copies.set(id, s.id);
    return { ...s, id, chords: s.chords.map((c) => ({ ...c, id: uid() })), notes: Object.fromEntries(Object.entries(s.notes).map(([k, v]) => [k, v.map((n) => ({ ...n, id: uid() }))])) };
  });
}
const written = (p: Project) => p.sections.some((s) => s.chords.length || Object.values(s.notes).some((n) => n.length));

/** The second half of a section is played with as much of the human touch as the first. */
function sharedTouch(p: Project, copies: ReadonlyMap<string, string>): Pick<Project, 'performance'> {
  const perf = p.performance, more = [...copies].flatMap(([id, of]) => (perf?.sections[of] === undefined ? [] : [[id, perf.sections[of]] as const]));
  return perf && more.length ? { performance: { ...perf, sections: { ...perf.sections, ...Object.fromEntries(more) } } } : {};
}
function finish(p: Project, sections: Section[] | null, moved: Project, copies: ReadonlyMap<string, string>): Timed {
  // Only the timeline is moved when no section holds anything: there is nothing that could come apart.
  if (!sections && written(p)) return { why: WHOLE_BARS };
  if (moved === p || (sections && sections.length > LIMITS.sections)) return { why: FULL };
  if (!sections) return { project: moved };
  const active = p.sections[p.activeSection]?.id, at = sections.findIndex((s) => s.id === active);
  return { project: { ...moved, ...sharedTouch(p, copies), sections, activeSection: at < 0 ? Math.min(p.activeSection, sections.length - 1) : at } };
}

/** Take the time between two ticks out of the whole song. */
export function cutSong(p: Project, from: number, to: number): Timed {
  if (!(to > from)) return { why: 'There is no time to take out.' };
  const left = between(p, 0, from), right = between(p, to, Infinity);
  let pieces: Piece[] | null = null;
  if (left && right) {
    const l = left.at(-1), r = right[0];
    pieces = !l || !r || l.whole !== r.whole ? [...left, ...right]
      : l.whole && l.section.id === r.section.id ? [...left.slice(0, -1), { ...l, section: { ...l.section, repeat: l.section.repeat + r.section.repeat } }, ...right.slice(1)]
      : !l.whole && l.of === r.of ? [...left.slice(0, -1), mend(p, l, r), ...right.slice(1)] : [...left, ...right];
  }
  const copies = new Map<string, string>(), sections = pieces && settle(p, pieces, copies);
  return finish(p, sections && !sections.length ? [emptySection('Section 1', 1)] : sections, cutTime(p, from, to), copies);
}

/** Make room in the whole song: a section that is cut there goes on after it. */
export function insertSong(p: Project, at: number, length: number): Timed {
  if (!(length > 0)) return { why: 'There is no time to insert.' };
  const left = between(p, 0, at), right = between(p, at, Infinity), beside = right?.[0]?.section ?? left?.at(-1)?.section, ts = sectionSig(p, beside), bars = length / barTicks(ts);
  const gap: Section = { ...emptySection(`Section ${p.sections.length + 1}`, bars), ...(sameTs(ts, p.timeSig) ? {} : { timeSig: ts }), ...(beside?.key ? { key: beside.key } : {}) };
  const pieces = left && right && Number.isInteger(bars) && bars <= LIMITS.bars ? [...left, { section: gap, of: '', whole: true, ticks: length }, ...right] : null;
  const copies = new Map<string, string>();
  return finish(p, pieces && settle(p, pieces, copies), insertTime(p, at, length), copies);
}
