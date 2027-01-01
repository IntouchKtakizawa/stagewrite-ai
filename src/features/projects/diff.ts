// What is different between two versions of a song, in words a musician uses.
import { chordSymbol, MODES, noteName, prefersFlats } from '../../music/theory';
import { barsUntil } from '../../music/metre';
import { tsFullLabel } from '../../music/timing';
import { layoutSong } from '../../audio/arrange';
import { effectOf } from '../../audio/fx/registry';
import { BAND_CHANNELS, type AudioClip, type Insert } from '../../state/daw';
import { sameSong } from '../../state/library';
import { bandName } from '../../state/project';
import { channelName } from '../../state/mixer';
import { hasTouch, type NoteTouch } from '../../state/performance';
import type { Project, Section } from '../../state/schema';

const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : more}`;
export const barsOf = (p: Project) => { const { metres, total } = layoutSong(p); return barsUntil(metres, total); };
export const keyLabelOf = (p: Pick<Project, 'tonic' | 'mode'>) => `${noteName(p.tonic, prefersFlats(p.tonic, p.mode)).replace('#', '♯').replace(/([A-G])b/, '$1♭')} ${MODES[p.mode].label.toLowerCase()}`;
const list = (names: string[]) => {
  const q = names.map((n) => `"${n}"`);
  if (q.length > 3) return `${q.slice(0, 3).join(', ')} and ${q.length - 3} more`;
  return q.length > 1 ? `${q.slice(0, -1).join(', ')} and ${q[q.length - 1]}` : q[0];
};

interface Tally { added: number; removed: number }
const touchOf = (n: NoteTouch) => (hasTouch(n) ? [n.art ?? '', n.string ?? '', n.stroke ?? '', n.human ?? ''].join() : '');
/** Notes that are in one version and not the other, whatever their ids. With `touch`, how they are played counts too. */
function noteChanges(a: Project, b: Project, touch = false): Tally {
  const count = new Map<string, number>();
  const each = (p: Project, by: number) => {
    for (const s of p.sections) for (const [t, notes] of Object.entries(s.notes)) for (const n of notes) {
      const k = `${s.id}|${t}|${n.pitch}|${n.start}|${n.dur}|${n.vel}|${touch ? touchOf(n) : ''}`;
      count.set(k, (count.get(k) ?? 0) + by);
    }
  };
  each(a, -1); each(b, 1);
  let added = 0, removed = 0;
  for (const n of count.values()) if (n > 0) added += n; else removed -= n;
  return { added, removed };
}

/** Compared by id first, and by place in the song when a copy has given the parts new ids. */
function compareParts<T extends { id: string; name: string }>(a: T[], b: T[], word: 'section' | 'track' | 'bus' | 'pattern', out: string[]) {
  const [One, More] = { section: ['Section', 'Sections'], track: ['Track', 'Tracks'], bus: ['Bus', 'Buses'], pattern: ['Pattern', 'Patterns'] }[word];
  const ids = new Set(a.map((x) => x.id));
  if (a.length && b.length && !b.some((x) => ids.has(x.id))) {
    if (a.length !== b.length) out.push(`${many(b.length, word)} instead of ${a.length}`);
    return;
  }
  const inB = new Set(b.map((x) => x.id));
  const added = b.filter((x) => !ids.has(x.id)), gone = a.filter((x) => !inB.has(x.id));
  if (added.length) out.push(`${added.length > 1 ? More : One} ${list(added.map((x) => x.name))} added`);
  if (gone.length) out.push(`${gone.length > 1 ? More : One} ${list(gone.map((x) => x.name))} removed`);
  const old = new Map(a.map((x) => [x.id, x.name]));
  for (const x of b) { const was = old.get(x.id); if (was !== undefined && was !== x.name) out.push(`${One} "${was}" renamed "${x.name}"`); }
  const keptA = a.filter((x) => inB.has(x.id)).map((x) => x.id).join(), keptB = b.filter((x) => ids.has(x.id)).map((x) => x.id).join();
  if (keptA !== keptB) out.push(`${More} in a different order`);
}

const chordText = (s: Section) => s.chords.map((c) => `${chordSymbol(c)}:${c.beats}`).join(' ');

/** Compares lists of things without names by id. */
function tally<T extends { id: string }>(a: readonly T[], b: readonly T[]): Tally & { changed: number; kept: [T, T][] } {
  const old = new Map(a.map((x) => [x.id, x])), now = new Set(b.map((x) => x.id));
  const kept = b.flatMap((x): [T, T][] => { const was = old.get(x.id); return was ? [[was, x]] : []; });
  return { added: b.length - kept.length, removed: a.filter((x) => !now.has(x.id)).length, changed: kept.filter(([x, y]) => JSON.stringify(x) !== JSON.stringify(y)).length, kept };
}
/** The same things under other ids, as in a copy: only the number of them can be compared. */
const strangers = (a: readonly { id: string }[], b: readonly { id: string }[]) => a.length > 0 && b.length > 0 && !b.some((x) => a.some((y) => y.id === x.id));
const did = (t: Tally & { changed: number }, one: string, out: string[], change = 'changed') => {
  if (t.added) out.push(`${many(t.added, one)} added`);
  if (t.removed) out.push(`${many(t.removed, one)} removed`);
  if (t.changed) out.push(`${many(t.changed, one)} ${change}`);
};

function clipChanges(a: Project, b: Project, out: string[]) {
  if (strangers(a.clips, b.clips)) { if (a.clips.length !== b.clips.length) out.push(`${many(b.clips.length, 'recording')} on the timeline instead of ${a.clips.length}`); return; }
  const { kept, ...t } = tally(a.clips, b.clips);
  did({ ...t, changed: 0 }, 'recording', out);
  const moved = kept.filter(([x, y]) => x.start !== y.start || x.trackId !== y.trackId).length;
  const rest = (c: AudioClip) => JSON.stringify({ ...c, start: 0, trackId: '' });
  const edited = kept.filter(([x, y]) => rest(x) !== rest(y)).length;
  if (moved) out.push(`${many(moved, 'recording')} moved`);
  if (edited) out.push(`${many(edited, 'recording')} edited`);
}

function studioChanges(a: Project, b: Project, out: string[]) {
  clipChanges(a, b, out);
  for (const id of BAND_CHANNELS) if (a.band.includes(id) !== b.band.includes(id)) out.push(`"${bandName(b.band.includes(id) ? b : a, id)}" ${b.band.includes(id) ? 'back' : 'deleted'}`);
  const place = (p: Project) => JSON.stringify([p.order, p.looks, p.stacks]);
  if (!strangers(a.tracks, b.tracks) && place(a) !== place(b)) out.push('Tracks arranged, named or coloured differently');
  // Buses, and what is on the channels. A copy has other ids, so names stand in for them there.
  const channels = (p: Project) => new Map([...BAND_CHANNELS.map((id) => [id, bandName(p, id)]), ['master', 'Master'], ...p.tracks.map((t) => [t.id, t.name]), ...p.buses.map((t) => [t.id, t.name])] as [string, string][]);
  const names = new Map([...channels(a), ...channels(b)]);
  if (!strangers(a.buses, b.buses)) {
    compareParts(a.buses, b.buses, 'bus', out);
    const level = (p: Project) => JSON.stringify(p.buses.filter((x) => a.buses.some((y) => y.id === x.id) && b.buses.some((y) => y.id === x.id)).map((x) => [x.id, x.volume, x.pan, x.mute, x.solo]).sort());
    if (level(a) !== level(b)) out.push('Bus levels changed');
  } else if (a.buses.length !== b.buses.length) out.push(`${many(b.buses.length, 'bus', 'buses')} instead of ${a.buses.length}`);
  const copied = strangers(a.tracks, b.tracks);
  if (!copied) {
    const effectName = (i: Insert) => effectOf(i.type)?.name ?? i.type;
    const settings = new Set<string>(), routing = new Set<string>(), inputs = new Set<string>(), knobs = new Set<string>();
    for (const id of new Set([...Object.keys(a.strips), ...Object.keys(b.strips)])) {
      const was = a.strips[id], is = b.strips[id], channel = names.get(id) ?? 'a channel';
      // A track that came or went took its effects along, which has been said already.
      if (![a, b].every((p) => channels(p).has(id))) continue;
      const x = was?.inserts ?? [], y = is?.inserts ?? [];
      for (const i of y) if (!x.some((q) => q.id === i.id)) out.push(`${effectName(i)} added to "${channel}"`);
      for (const i of x) if (!y.some((q) => q.id === i.id)) out.push(`${effectName(i)} removed from "${channel}"`);
      if (x.some((i) => { const now = y.find((q) => q.id === i.id); return now && JSON.stringify(now) !== JSON.stringify(i); }) || x.filter((i) => y.some((q) => q.id === i.id)).map((i) => i.id).join() !== y.filter((i) => x.some((q) => q.id === i.id)).map((i) => i.id).join()) settings.add(channel);
      if ((was?.trim ?? 0) !== (is?.trim ?? 0) || !!was?.invert !== !!is?.invert) inputs.add(channel);
      if (JSON.stringify(was?.macros ?? []) !== JSON.stringify(is?.macros ?? [])) knobs.add(channel);
      if (JSON.stringify([was?.sends ?? [], was?.output ?? 'master']) !== JSON.stringify([is?.sends ?? [], is?.output ?? 'master'])) routing.add(channel);
    }
    if (settings.size) out.push(`Effect settings changed on ${list([...settings])}`);
    if (inputs.size) out.push(`Input level or polarity changed on ${list([...inputs])}`);
    if (knobs.size) out.push(`Macro knobs changed on ${list([...knobs])}`);
    if (routing.size) out.push(`Sends or output changed on ${list([...routing])}`);
  }
  if (!strangers(a.automation, b.automation)) {
    const { added, removed, changed } = tally(a.automation, b.automation);
    did({ added, removed, changed }, 'automation line', out);
  } else if (a.automation.length !== b.automation.length) out.push(`${many(b.automation.length, 'automation line')} instead of ${a.automation.length}`);
  if (!strangers(a.patterns, b.patterns)) {
    compareParts(a.patterns, b.patterns, 'pattern', out);
    const edited = tally(a.patterns, b.patterns).kept.filter(([x, y]) => JSON.stringify({ ...x, name: '' }) !== JSON.stringify({ ...y, name: '' }));
    if (edited.length) out.push(`Steps changed in ${list(edited.map(([, y]) => y.name))}`);
  } else if (a.patterns.length !== b.patterns.length) out.push(`${many(b.patterns.length, 'pattern')} instead of ${a.patterns.length}`);
  if (!strangers(a.blocks, b.blocks) && tally(a.blocks, b.blocks).added + tally(a.blocks, b.blocks).removed + tally(a.blocks, b.blocks).changed) out.push('Patterns placed differently on the timeline');
  const tempo = (p: Project) => JSON.stringify(p.tempo.map((t) => [t.tick, t.bpm, !!t.glide]));
  if (tempo(a) !== tempo(b)) out.push(!b.tempo.length ? 'Tempo changes removed' : !a.tempo.length ? `${many(b.tempo.length, 'tempo change')} added` : 'Tempo changes edited');
  const marks = (p: Project) => JSON.stringify(p.markers.map((m) => [m.tick, m.name]));
  if (marks(a) !== marks(b)) out.push(a.markers.length === b.markers.length ? 'Markers moved or renamed' : `${many(Math.abs(b.markers.length - a.markers.length), 'marker')} ${b.markers.length > a.markers.length ? 'added' : 'removed'}`);
  if (a.master.style !== b.master.style) out.push(b.master.style === 'clean' ? 'Clean master instead of the classic one' : 'Classic master instead of the clean one');
  if (a.master.volume !== b.master.volume) out.push('Master level changed');
}

/** How the song is played, which the notes do not show. */
function playingChanges(a: Project, b: Project, out: string[]) {
  const x = a.performance, y = b.performance;
  if (!x || !y) { if (x || y) out.push(y ? 'Recorded instruments and a performance added' : 'Recorded instruments and the performance removed'); return; }
  const same = (p: unknown, q: unknown) => JSON.stringify(p ?? null) === JSON.stringify(q ?? null);
  const changed = (p: Readonly<Record<string, unknown>>, q: Readonly<Record<string, unknown>>, ids: readonly string[]) => ids.filter((id) => !same(p[id], q[id]));
  const channels = changed(x.channels, y.channels, [...BAND_CHANNELS, ...b.tracks.filter((t) => a.tracks.some((u) => u.id === t.id)).map((t) => t.id)]);
  const sections = b.sections.filter((s) => a.sections.some((u) => u.id === s.id)), touched = new Set(changed(x.sections, y.sections, sections.map((s) => s.id)));
  if (!same(x.song, y.song)) out.push('Playing style of the song changed');
  if (channels.length) out.push(`Recordings or playing style changed on ${list(channels.map((id) => channelName(b, id)))}`);
  if (touched.size) out.push(`Human touch changed in ${list(sections.filter((s) => touched.has(s.id)).map((s) => s.name))}`);
  if (x.seed !== y.seed) out.push('Another take of the performance');
}

/** What changed going from `a` to `b`. Never empty: identical songs say so. */
export function describeChanges(a: Project, b: Project): string[] {
  const out: string[] = [];
  if (a.name !== b.name) out.push(`Name "${b.name}" instead of "${a.name}"`);
  if (a.tonic !== b.tonic || a.mode !== b.mode) out.push(`Key ${keyLabelOf(b)} instead of ${keyLabelOf(a)}`);
  if (a.bpm !== b.bpm) out.push(`Tempo ${b.bpm} instead of ${a.bpm} BPM`);
  if (tsFullLabel(a.timeSig) !== tsFullLabel(b.timeSig)) out.push(`Metre ${tsFullLabel(b.timeSig)} instead of ${tsFullLabel(a.timeSig)}`);
  const bars = barsOf(b) - barsOf(a);
  if (bars) out.push(`${many(Math.abs(bars), 'bar')} ${bars > 0 ? 'longer' : 'shorter'}`);
  compareParts(a.sections, b.sections, 'section', out);
  const again = b.sections.filter((s) => { const was = a.sections.find((x) => x.id === s.id); return was && was.repeat !== s.repeat; });
  if (again.length) out.push(`${list(again.map((s) => s.name))} repeated a different number of times`);
  compareParts(a.tracks, b.tracks, 'track', out);
  const old = new Map(a.sections.map((s) => [s.id, s]));
  const reworked = b.sections.filter((s) => { const was = old.get(s.id); return was && chordText(was) !== chordText(s); });
  const metre = (s: Section) => (s.timeSig ? tsFullLabel(s.timeSig) : ''), counted = b.sections.filter((s) => { const was = old.get(s.id); return was && metre(was) !== metre(s); });
  if (counted.length) out.push(`Metre changed in ${list(counted.map((s) => s.name))}`);
  const home = (s: Section) => (s.key ? keyLabelOf(s.key) : ''), rekeyed = b.sections.filter((s) => { const was = old.get(s.id); return was && home(was) !== home(s); });
  if (rekeyed.length) out.push(`Key changed in ${list(rekeyed.map((s) => s.name))}`);
  if (reworked.length) out.push(`Chords changed in ${list(reworked.map((s) => s.name))}`);
  /** Kept sections and tracks in which something has changed, by name. */
  const differs = <T extends { id: string; name: string }>(x: T[], y: T[], part: (t: T) => unknown) => y.filter((t) => { const was = x.find((q) => q.id === t.id); return was && JSON.stringify(part(was) ?? null) !== JSON.stringify(part(t) ?? null); }).map((t) => t.name);
  const beats = differs(a.sections, b.sections, (s) => s.drums), moves = differs(a.sections, b.sections, (s) => s.controls), colours = differs(a.sections, b.sections, (s) => s.colour), arps = differs(a.tracks, b.tracks, (t) => t.arp);
  if (beats.length) out.push(`Drum beat changed in ${list(beats)}`);
  if (moves.length) out.push(`Pedal, wheel or pitch bend changed in ${list(moves)}`);
  if (colours.length) out.push(`Colour changed of ${list(colours)}`);
  if (arps.length) out.push(`Arpeggiator changed on ${list(arps)}`);
  const { added, removed } = noteChanges(a, b);
  if (added && removed) out.push(`${many(Math.max(added, removed), 'note')} changed${added !== removed ? `, ${many(Math.abs(added - removed), 'note')} ${added > removed ? 'more' : 'fewer'}` : ''}`);
  else if (added) out.push(`${many(added, 'note')} added`);
  else if (removed) out.push(`${many(removed, 'note')} removed`);
  const played = noteChanges(a, b, true).added - added;
  if (played > 0) out.push(`${many(played, 'note')} played in another way`);
  playingChanges(a, b, out);
  studioChanges(a, b, out);
  if (a.notes !== b.notes) out.push('Lyrics changed');
  if (a.memo !== b.memo) out.push('Project notes changed');
  if (JSON.stringify(a.playback) !== JSON.stringify(b.playback)) out.push('Band or drum settings changed');
  const sound = (p: Project) => JSON.stringify(p.tracks.map((t) => [t.instrument, t.volume, t.pan, t.mute, t.solo, t.patch]));
  if (a.tracks.length === b.tracks.length && sound(a) !== sound(b)) out.push('Track instruments or levels changed');
  if (a.folder !== b.folder || a.favourite !== b.favourite) out.push('Folder or favourite changed');
  // Whatever has no words of its own still has to show, or a version that differs could not be restored.
  if (!out.length && a.id === b.id && !sameSong(a, b)) out.push('Small details changed');
  return out.length ? out : ['The same music'];
}
