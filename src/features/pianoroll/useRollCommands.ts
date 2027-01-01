import { useRef } from 'react';
import { engine } from '../../audio/engine';
import { canTouch } from '../../state/playing';
import { soundOfTrack } from '../../audio/library/assign';
import { announce } from '../../app/announce';
import { useCommands, type Command } from '../../app/commands';
import { getUi, selectNotes, setUi, type Studio } from '../../app/studio';
import { setPlayScope } from '../../app/transport';
import {
  deleteNotes, duplicateOffset, humanizeTiming, humanizeVelocity, inScale, legatoNotes, makeNote, MIN_NOTE_TICKS, moveInScale, moveNotes, noteSpan, PITCH_MAX, PITCH_MIN,
  placeNotes, quantizeNotes, scaleVelocity, snapDown, snapNear, splitNotes, type NoteEvent,
} from '../../music/notes';
import { PPQ, secondsToTicks, type GridValue } from '../../music/timing';
import { activePass, locate } from './geometry';
import type { Roll } from './controller';
import { pasteNotes } from './gesture';
import { getRoll, setRoll, useRoll, type PanelId } from './store';
import type { Commit } from './useCommit';
import { sectionKey } from '../../state/schema';
import type { Segment } from '../../audio/arrange';
import { stampPitches } from './tools/chords';
import { applyGroove } from './tools/groove';
import { nearestInScale, toScale } from './tools/scale';
import { panelPart, TOOLS } from './tools/panel';

interface Args {
  studio: Studio;
  notes: NoteEvent[];
  selected: ReadonlySet<string>;
  grid: number; snap: boolean; bar: number; beat: number; length: number; content: number;
  newLength: number;
  segments: readonly Segment[]; sectionIndex: number;
  roll: React.RefObject<Roll | null>;
  commit: Commit;
  /** False for drums and pads, whose rows are sounds and not notes of a scale. */
  melodic: boolean;
}

/** How far humanising moves a note at most. About what separates a tight player from a machine. */
const LOOSE_SECONDS = 0.012;

/** The grid one step finer or coarser. Triplets stay triplets. */
const GRIDS: readonly (readonly GridValue[])[] = [['1/1', '1/2', '1/4', '1/8', '1/16', '1/32'], ['1/4T', '1/8T', '1/16T']];
const nextGrid = (now: GridValue, by: 1 | -1): GridValue | undefined => { const list = GRIDS.find((l) => l.includes(now))!; return list[list.indexOf(now) + by]; };

const plural = (n: number) => `${n} note${n === 1 ? '' : 's'}`;

/** Everything that can be done to notes without a pointer. */
export function useRollCommands({ studio, notes, selected, grid, snap, bar, beat, length, content, newLength, segments, sectionIndex, roll, commit, melodic }: Args) {
  const r = useRoll();
  /** The chord that was added last from the keyboard: where it was asked for, and its lowest note. */
  const stamped = useRef<{ ids: string[]; pitch: number; low: number } | null>(null);
  const { project: p, section, track, toast } = studio, home = sectionKey(p, section);
  const some = selected.size > 0;
  /** Tools that shape a part work on all of it when nothing is selected. */
  const target = (): ReadonlySet<string> => (some ? selected : new Set(notes.map((n) => n.id)));
  const chosen = () => notes.filter((n) => selected.has(n.id));
  /** One undo step for a run of the same edit on the same notes. */
  const runKey = (what: string) => `${what}:${selected.size}:${[...selected].slice(0, 4).join()}`;

  const edit = (fn: (n: NoteEvent[]) => NoteEvent[], opts: { key?: string; select?: Iterable<string> } = {}) => {
    const done = commit(fn, opts);
    if (done) roll.current?.revealNext();
    return done;
  };
  const hear = (list: NoteEvent[]) => {
    if (!track || engine.playing) return;
    // Hearing a whole chord helps; hearing a whole verse at once does not.
    const first = list.filter((n) => selected.has(n.id));
    for (const n of first.filter((x) => x.start === first[0].start).slice(0, 6)) void engine.preview(track.instrument, n.pitch, n.vel / 127, undefined, undefined, soundOfTrack(studio.api.current(), track));
  };
  const pitchEdit = (what: string, fn: (n: NoteEvent[]) => NoteEvent[]) => {
    const next = fn(notes);
    if (edit(fn, { key: runKey(what) })) hear(next);
  };
  const shift = (d: number) => pitchEdit('pitch', (list) => {
    const s = noteSpan(list, selected);
    // An octave that does not fit would come out as some other interval, so it is not done at all.
    return !s || s.low + d < PITCH_MIN || s.high + d > PITCH_MAX ? list : moveNotes(list, selected, 0, d);
  });
  const degree = (d: 1 | -1) => pitchEdit('pitch', (l) => moveInScale(l, selected, d, home.tonic, home.mode));
  /** While notes stay in the scale, the arrow keys follow it, and the free key moves by semitones. */
  const stay = melodic && r.stay;
  const nudge = (dir: 1 | -1) => edit((list) => {
    const s = chosen().map((n) => n.start), last = Math.max(...s);
    // Keys never push notes over the end; only drawing or dragging there makes a section longer.
    if (dir > 0 && last < length && last + grid >= length) return list;
    if (dir > 0 && last + grid >= content) return list;
    return moveNotes(list, selected, dir * grid, 0);
  }, { key: runKey('nudge') });
  const stretch = (dir: 1 | -1) => edit((list) => list.map((n) => {
    if (!selected.has(n.id)) return n;
    // Shorter goes down in grid steps. A note of one step or less is halved instead of vanishing.
    const dur = Math.max(Math.min(n.dur, Math.max(MIN_NOTE_TICKS, Math.min(grid, n.dur / 2))), n.dur + dir * grid);
    return { ...n, dur: Math.round(dur) };
  }), { key: runKey('length') });

  const here = () => locate(segments, sectionIndex, engine.tick)?.local ?? 0;
  const place = (clip: readonly NoteEvent[], at: number, end: number) => {
    const put = pasteNotes(notes, clip, at, end);
    if (put.ids.size) edit(() => put.notes, { select: put.ids });
    if (put.dropped) {
      const room = end < content;
      toast(`${plural(put.dropped)} would start after the end of ${section.name}, so ${put.dropped === 1 ? 'it was' : 'they were'} left out.`,
        room ? { label: 'Extend section', run: () => {
          const more = pasteNotes(notes, clip, at, content);
          // Redo the whole paste, so the notes already placed are replaced and not doubled.
          commit((list) => placeNotes(list.filter((n) => !put.ids.has(n.id)), more.notes.filter((n) => more.ids.has(n.id))), { select: more.ids });
        } } : undefined);
    }
  };
  const copy = () => {
    const list = chosen();
    if (!list.length) return;
    setRoll({ clip: list.map((n) => ({ ...n, start: n.start - list[0].start })) });
  };

  const remove = () => {
    const n = chosen().length;
    if (edit((l) => deleteNotes(l, selected), { select: [] })) announce(`${n === 1 ? 'Note' : plural(n)} removed, ${plural(notes.length - n)} left`);
  };

  const step = (dir: 1 | -1) => {
    if (!notes.length) return;
    const list = chosen();
    let i: number;
    if (list.length) {
      const edge = dir > 0 ? list[list.length - 1] : list[0];
      i = Math.min(notes.length - 1, Math.max(0, notes.indexOf(edge) + dir));
    } else {
      const at = here();
      i = dir > 0 ? notes.findIndex((n) => n.start >= at) : notes.findLastIndex((n) => n.start <= at);
      if (i < 0) i = dir > 0 ? 0 : notes.length - 1;
    }
    roll.current?.revealNext();
    selectNotes([notes[i].id]);
    if (track && !engine.playing) void engine.preview(track.instrument, notes[i].pitch, notes[i].vel / 127, undefined, undefined, soundOfTrack(studio.api.current(), track));
  };

  const quantise = () => {
    const q = getRoll(), groove = q.grooves.find((g) => g.id === q.groove), ids = target();
    const moved = edit((l) => (groove ? applyGroove(l, ids, groove, { bar, strength: q.strength / 100, velocity: q.touch / 100, limit: length })
      : quantizeNotes(l, ids, { grid, bar, limit: length, strength: q.strength / 100, swing: q.swing / 100, ends: q.ends })));
    if (!moved) toast('These notes are in time already.');
  };
  const openPanel = (id: PanelId) => { if (track) setRoll({ panel: { id, part: panelPart(section.id, track.id) } }); };

  /** Keyboard step entry: add a note, then move on by its length, so N N N writes three notes in a row. */
  const addHere = () => {
    if (!track) return;
    const raw = here();
    const at = Math.min(length - 1, snap ? snapDown(raw + 1, grid, bar) : Math.round(raw));
    const like = chosen().at(-1) ?? notes.findLast((n) => n.start <= at);
    let pitch = like?.pitch ?? (track.clef === 'bass' ? 48 : 60);
    if (!like) while (!inScale(pitch, home.tonic, home.mode)) pitch++;
    const stamp = melodic ? r.stamp : 'note';
    if (stamp !== 'note') {
      // The next chord stands where the last one did, or as far from it as that one has been moved since.
      const before = chosen(), was = stamped.current;
      if (before.length) pitch = was && was.ids.length === before.length && before.every((n) => was.ids.includes(n.id)) ? was.pitch + before[0].pitch - was.low : before[0].pitch;
    }
    if (melodic && r.stay) pitch = nearestInScale(pitch, home);
    let from = 0;
    const under = section.chords.find((c) => { const to = from + c.beats * PPQ, here = at >= from && at < to; from = to; return here; });
    const made = stampPitches(stamp, pitch, home, r.inversion, under).map((x) => makeNote({ start: at, pitch: x, dur: Math.max(MIN_NOTE_TICKS, Math.min(newLength, length - at)), vel: like?.vel ?? 90 }));
    if (!made.length) return;
    const [n] = made;
    stamped.current = { ids: made.map((x) => x.id), pitch, low: n.pitch };
    edit((list) => placeNotes(list, made), { select: made.map((x) => x.id) });
    if (engine.playing) return;
    for (const x of made) void engine.preview(track.instrument, x.pitch, x.vel / 127, undefined, undefined, soundOfTrack(studio.api.current(), track));
    const pass = activePass(segments, sectionIndex, engine.tick);
    if (pass && at + n.dur < pass.length) engine.seek(pass.start + at + n.dur);
  };

  const split = () => {
    const at = locate(segments, sectionIndex, engine.tick);
    const tick = at ? Math.round(at.local) : -1;
    if (!at || !edit((list) => splitNotes(list, selected, tick))) toast('No selected note crosses the playhead, so nothing was split.');
  };

  const loopSelection = () => {
    const s = noteSpan(notes, selected), pass = activePass(segments, sectionIndex, engine.tick);
    if (!s || !pass) return;
    const end = snapNear(s.end - 1, beat, bar);
    setLoop(studio, pass, { start: snapDown(s.start, beat, bar), end: Math.min(length, end >= s.end ? end : snapDown(s.end - 1, beat, bar) + beat) });
  };

  const commands: Command[] = [
    { id: 'edit.cut', label: 'Cut', menu: 'Edit', group: 'clipboard', keys: ['Mod+X'], enabled: some, run: () => { copy(); remove(); } },
    { id: 'edit.copy', label: 'Copy', menu: 'Edit', group: 'clipboard', keys: ['Mod+C'], enabled: some, run: copy },
    { id: 'edit.paste', label: 'Paste at playhead', menu: 'Edit', group: 'clipboard', keys: ['Mod+V'], enabled: r.clip.length > 0 && !!track, run: () => { const at = here(); place(r.clip, snap ? Math.min(snapDown(length - 1, grid, bar), snapNear(at, grid, bar)) : Math.round(at), length); } },
    { id: 'edit.duplicate', label: 'Duplicate', menu: 'Edit', group: 'clipboard', keys: ['Mod+D'], enabled: some, run: () => {
      const s = noteSpan(notes, selected)!, list = chosen();
      place(list.map((n) => ({ ...n, start: n.start - s.start })), s.start + duplicateOffset(s, grid, beat, bar), length);
    } },
    { id: 'edit.delete', label: 'Delete', menu: 'Edit', group: 'clipboard', keys: ['Backspace', 'Delete'], enabled: some, run: remove },
    { id: 'edit.selectAll', label: 'Select all notes', menu: 'Edit', group: 'select', keys: ['Mod+A'], enabled: notes.length > 0, run: () => selectNotes(notes.map((n) => n.id)) },
    { id: 'edit.selectNone', label: 'Select none', menu: 'Edit', group: 'select', keys: ['Escape'], enabled: some, run: () => selectNotes([]) },
    { id: 'edit.next', label: 'Select next note', menu: 'Edit', group: 'select', keys: some ? ['Alt+ArrowRight'] : ['Alt+ArrowRight', 'ArrowRight'], enabled: notes.length > 0, repeat: true, run: () => step(1) },
    { id: 'edit.previous', label: 'Select previous note', menu: 'Edit', group: 'select', keys: some ? ['Alt+ArrowLeft'] : ['Alt+ArrowLeft', 'ArrowLeft'], enabled: notes.length > 0, repeat: true, run: () => step(-1) },

    { id: 'notes.select', label: 'Select tool', menu: 'Notes', group: 'tool', keys: ['V'], checked: r.tool === 'select', run: () => setRoll({ tool: 'select' }) },
    { id: 'notes.draw', label: 'Draw tool', menu: 'Notes', group: 'tool', keys: ['B'], checked: r.tool === 'draw', run: () => setRoll({ tool: 'draw' }) },
    { id: 'notes.add', label: 'Add note at playhead', menu: 'Notes', group: 'tool', keys: ['N'], enabled: !!track, repeat: true, run: addHere },
    { id: 'notes.quantise', label: 'Quantise', menu: 'Notes', group: 'time', keys: ['Q'], enabled: notes.length > 0, run: quantise },
    ...([['finer', 'Finer grid', '>', 1], ['coarser', 'Coarser grid', '<', -1]] as const).map(([id, label, key, by]): Command => { const next = nextGrid(getUi().grid, by); return { id: `notes.${id}`, label, menu: 'Notes', group: 'time', keys: [key], enabled: !!next, why: 'the grid goes no further', run: () => { const to = nextGrid(getUi().grid, by); if (to) setUi({ grid: to }); } }; }),
    { id: 'notes.left', label: 'Nudge left', menu: 'Notes', group: 'time', keys: ['ArrowLeft'], enabled: some, repeat: true, run: () => nudge(-1) },
    { id: 'notes.right', label: 'Nudge right', menu: 'Notes', group: 'time', keys: ['ArrowRight'], enabled: some, repeat: true, run: () => nudge(1) },
    { id: 'notes.longer', label: 'Longer', menu: 'Notes', group: 'time', keys: ['Shift+ArrowRight'], enabled: some, repeat: true, run: () => stretch(1) },
    { id: 'notes.shorter', label: 'Shorter', menu: 'Notes', group: 'time', keys: ['Shift+ArrowLeft'], enabled: some, repeat: true, run: () => stretch(-1) },
    { id: 'notes.legato', label: 'Legato', menu: 'Notes', group: 'time', keys: ['Shift+L'], enabled: selected.size > 1, run: () => edit((l) => legatoNotes(l, selected)) },
    { id: 'notes.split', label: 'Split at playhead', menu: 'Notes', group: 'time', keys: ['Shift+S'], enabled: some, run: split },
    { id: 'notes.up', label: stay ? 'Up a scale step' : 'Up a semitone', menu: 'Notes', group: 'pitch', keys: ['ArrowUp'], enabled: some, repeat: true, run: () => (stay ? degree(1) : shift(1)) },
    { id: 'notes.down', label: stay ? 'Down a scale step' : 'Down a semitone', menu: 'Notes', group: 'pitch', keys: ['ArrowDown'], enabled: some, repeat: true, run: () => (stay ? degree(-1) : shift(-1)) },
    { id: 'notes.octaveUp', label: 'Up an octave', menu: 'Notes', group: 'pitch', keys: ['Shift+ArrowUp'], enabled: some, repeat: true, run: () => shift(12) },
    { id: 'notes.octaveDown', label: 'Down an octave', menu: 'Notes', group: 'pitch', keys: ['Shift+ArrowDown'], enabled: some, repeat: true, run: () => shift(-12) },
    { id: 'notes.scaleUp', label: stay ? 'Up a semitone' : 'Up a scale step', menu: 'Notes', group: 'pitch', keys: ['Mod+ArrowUp'], enabled: some, repeat: true, run: () => (stay ? shift(1) : degree(1)) },
    { id: 'notes.scaleDown', label: stay ? 'Down a semitone' : 'Down a scale step', menu: 'Notes', group: 'pitch', keys: ['Mod+ArrowDown'], enabled: some, repeat: true, run: () => (stay ? shift(-1) : degree(-1)) },
    { id: 'notes.stay', label: 'Stay in the scale', menu: 'Notes', group: 'pitch', checked: melodic && r.stay, enabled: melodic, why: 'the rows of this track are sounds', run: () => setRoll({ stay: !r.stay }) },
    { id: 'notes.toScale', label: some ? 'Move the selected notes into the scale' : 'Move all notes into the scale', menu: 'Notes', group: 'pitch', enabled: melodic && notes.length > 0, run: () => { const ids = target(); if (!edit((l) => toScale(l, ids, home))) toast('These notes are in the scale already.'); } },
    { id: 'notes.louder', label: 'Louder', menu: 'Notes', group: 'velocity', keys: ['Mod+Shift+ArrowUp'], enabled: some, repeat: true, run: () => edit((l) => scaleVelocity(l, selected, 5), { key: runKey('velocity') }) },
    { id: 'notes.softer', label: 'Softer', menu: 'Notes', group: 'velocity', keys: ['Mod+Shift+ArrowDown'], enabled: some, repeat: true, run: () => edit((l) => scaleVelocity(l, selected, -5), { key: runKey('velocity') }) },
    { id: 'notes.looseTime', label: 'Humanise timing', menu: 'Notes', group: 'velocity', enabled: some, run: () => edit((l) => humanizeTiming(l, selected, Math.round(secondsToTicks(LOOSE_SECONDS, p.bpm)), length)) },
    { id: 'notes.looseVelocity', label: 'Humanise velocity', menu: 'Notes', group: 'velocity', enabled: some, run: () => edit((l) => humanizeVelocity(l, selected, 9)) },
    ...TOOLS.map((t): Command => ({ id: `notes.${t.id}`, label: `${t.label}…`, menu: 'Notes', group: 'tools', enabled: notes.length > 0 && (t.id !== 'arpeggiate' || melodic), why: notes.length ? 'the rows of this track are sounds' : 'this part has no notes', run: () => openPanel(t.id) })),
    { id: 'notes.touch', label: 'How they are played…', menu: 'Notes', group: 'tools', enabled: some && !!track && canTouch(p, track), why: some ? 'the sound of this track leaves nothing to choose' : 'select notes first', run: () => openPanel('touch') },
    { id: 'notes.chords', label: 'Find chords…', menu: 'Notes', group: 'tools', enabled: melodic && notes.length > 0, why: notes.length ? 'the rows of this track are sounds' : 'this part has no notes', run: () => openPanel('chords') },
    { id: 'notes.arp', label: 'Arpeggiator of the track…', menu: 'Notes', group: 'tools', checked: !!track?.arp, enabled: melodic, why: 'the rows of this track are sounds', run: () => openPanel('arp') },
    { id: 'notes.loop', label: 'Loop the selected notes', menu: 'Notes', group: 'loop', enabled: some, run: loopSelection },

    { id: 'view.zoomIn', label: 'Zoom in', menu: 'View', group: 'zoom', keys: ['=', '+'], repeat: true, run: () => roll.current?.zoom(1.25, 1) },
    { id: 'view.zoomOut', label: 'Zoom out', menu: 'View', group: 'zoom', keys: ['-'], repeat: true, run: () => roll.current?.zoom(0.8, 1) },
    { id: 'view.taller', label: 'Taller rows', menu: 'View', group: 'zoom', keys: [']'], repeat: true, run: () => roll.current?.zoom(1, 1.2) },
    { id: 'view.shorter', label: 'Shorter rows', menu: 'View', group: 'zoom', keys: ['['], repeat: true, run: () => roll.current?.zoom(1, 1 / 1.2) },
    { id: 'view.fit', label: selected.size > 1 ? 'Zoom to selected notes' : 'Zoom to fit', menu: 'View', group: 'zoom', keys: ['F'], run: () => roll.current?.fit() },
    { id: 'view.scale', label: 'Highlight the scale', menu: 'View', group: 'roll', checked: r.scale, run: () => setRoll({ scale: !r.scale }) },
    { id: 'view.ghosts', label: 'Show notes of other tracks', menu: 'View', group: 'roll', checked: r.ghosts, run: () => setRoll({ ghosts: !r.ghosts }) },
    { id: 'view.velocity', label: 'Velocity lane', menu: 'View', group: 'roll', checked: r.velocity, run: () => setRoll({ velocity: !r.velocity }) },
    { id: 'roll.follow', label: 'Follow the playhead in the piano roll', menu: 'View', group: 'roll', checked: r.follow, run: () => setRoll({ follow: !r.follow }) },
  ];
  useCommands(commands);
}

/** Set the loop from a range inside one pass of the section, and make sure it is the loop that plays. */
export function setLoop(studio: Studio, pass: Segment, range: { start: number; end: number } | null) {
  if (!range) { if (getUi().loopRegion) setUi({ loopRegion: null }); return; }
  setUi({ loopRegion: { start: pass.start + range.start, end: pass.start + range.end } });
  setPlayScope('song');
  if (!studio.project.playback.loop) studio.api.update((prev) => ({ ...prev, playback: { ...prev.playback, loop: true } }));
}
