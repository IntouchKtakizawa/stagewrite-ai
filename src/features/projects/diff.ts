// What is different between two versions of a song, in words a musician uses.
import { chordSymbol, MODES, noteName, prefersFlats } from '../../music/theory';
import { barTicks, tsLabel } from '../../music/timing';
import { layoutSong } from '../../audio/arrange';
import type { Project, Section } from '../../state/schema';

const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : more}`;
export const barsOf = (p: Project) => Math.ceil(layoutSong(p).total / barTicks(p.timeSig));
export const keyLabelOf = (p: Pick<Project, 'tonic' | 'mode'>) => `${noteName(p.tonic, prefersFlats(p.tonic, p.mode)).replace('#', '♯').replace(/([A-G])b/, '$1♭')} ${MODES[p.mode].label.toLowerCase()}`;
const list = (names: string[]) => {
  const q = names.map((n) => `"${n}"`);
  if (q.length > 3) return `${q.slice(0, 3).join(', ')} and ${q.length - 3} more`;
  return q.length > 1 ? `${q.slice(0, -1).join(', ')} and ${q[q.length - 1]}` : q[0];
};

interface Tally { added: number; removed: number }
/** Notes that are in one version and not the other, whatever their ids. */
function noteChanges(a: Project, b: Project): Tally {
  const count = new Map<string, number>();
  const each = (p: Project, by: number) => {
    for (const s of p.sections) for (const [t, notes] of Object.entries(s.notes)) for (const n of notes) {
      const k = `${s.id}|${t}|${n.pitch}|${n.start}|${n.dur}|${n.vel}`;
      count.set(k, (count.get(k) ?? 0) + by);
    }
  };
  each(a, -1); each(b, 1);
  let added = 0, removed = 0;
  for (const n of count.values()) if (n > 0) added += n; else removed -= n;
  return { added, removed };
}

/** Compared by id first, and by place in the song when a copy has given the parts new ids. */
function compareParts<T extends { id: string; name: string }>(a: T[], b: T[], word: string, out: string[]) {
  const ids = new Set(a.map((x) => x.id));
  if (!b.some((x) => ids.has(x.id))) {
    if (a.length !== b.length) out.push(`${many(b.length, word)} instead of ${a.length}`);
    return;
  }
  const inB = new Set(b.map((x) => x.id));
  const added = b.filter((x) => !ids.has(x.id)), gone = a.filter((x) => !inB.has(x.id));
  if (added.length) out.push(`${word === 'section' ? 'Section' : 'Track'}${added.length > 1 ? 's' : ''} ${list(added.map((x) => x.name))} added`);
  if (gone.length) out.push(`${word === 'section' ? 'Section' : 'Track'}${gone.length > 1 ? 's' : ''} ${list(gone.map((x) => x.name))} removed`);
  const old = new Map(a.map((x) => [x.id, x.name]));
  for (const x of b) { const was = old.get(x.id); if (was !== undefined && was !== x.name) out.push(`${word === 'section' ? 'Section' : 'Track'} "${was}" renamed "${x.name}"`); }
  const keptA = a.filter((x) => inB.has(x.id)).map((x) => x.id).join(), keptB = b.filter((x) => ids.has(x.id)).map((x) => x.id).join();
  if (keptA !== keptB) out.push(`${word === 'section' ? 'Sections' : 'Tracks'} in a different order`);
}

const chordText = (s: Section) => s.chords.map((c) => `${chordSymbol(c)}:${c.beats}`).join(' ');

/** What changed going from `a` to `b`. Never empty: identical songs say so. */
export function describeChanges(a: Project, b: Project): string[] {
  const out: string[] = [];
  if (a.name !== b.name) out.push(`Name "${b.name}" instead of "${a.name}"`);
  if (a.tonic !== b.tonic || a.mode !== b.mode) out.push(`Key ${keyLabelOf(b)} instead of ${keyLabelOf(a)}`);
  if (a.bpm !== b.bpm) out.push(`Tempo ${b.bpm} instead of ${a.bpm} BPM`);
  if (tsLabel(a.timeSig) !== tsLabel(b.timeSig)) out.push(`Metre ${tsLabel(b.timeSig)} instead of ${tsLabel(a.timeSig)}`);
  const bars = barsOf(b) - barsOf(a);
  if (bars) out.push(`${many(Math.abs(bars), 'bar')} ${bars > 0 ? 'longer' : 'shorter'}`);
  compareParts(a.sections, b.sections, 'section', out);
  const again = b.sections.filter((s) => { const was = a.sections.find((x) => x.id === s.id); return was && was.repeat !== s.repeat; });
  if (again.length) out.push(`${list(again.map((s) => s.name))} repeated a different number of times`);
  compareParts(a.tracks, b.tracks, 'track', out);
  const old = new Map(a.sections.map((s) => [s.id, s]));
  const reworked = b.sections.filter((s) => { const was = old.get(s.id); return was && chordText(was) !== chordText(s); });
  if (reworked.length) out.push(`Chords changed in ${list(reworked.map((s) => s.name))}`);
  const { added, removed } = noteChanges(a, b);
  if (added && removed) out.push(`${many(Math.max(added, removed), 'note')} changed${added !== removed ? `, ${many(Math.abs(added - removed), 'note')} ${added > removed ? 'more' : 'fewer'}` : ''}`);
  else if (added) out.push(`${many(added, 'note')} added`);
  else if (removed) out.push(`${many(removed, 'note')} removed`);
  if (a.notes !== b.notes) out.push('Lyrics changed');
  if (JSON.stringify(a.playback) !== JSON.stringify(b.playback)) out.push('Band or drum settings changed');
  const sound = (p: Project) => JSON.stringify(p.tracks.map((t) => [t.instrument, t.volume, t.pan, t.mute, t.solo]));
  if (a.tracks.length === b.tracks.length && sound(a) !== sound(b)) out.push('Track instruments or levels changed');
  if (a.folder !== b.folder || a.favourite !== b.favourite) out.push('Folder or favourite changed');
  return out.length ? out : ['The same music'];
}
