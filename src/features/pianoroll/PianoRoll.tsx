import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Arrangement } from '../../audio/arrange';
import { engine } from '../../audio/engine';
import { soundOfTrack } from '../../audio/library/assign';
import { MenuPopup } from '../../components/Menu';
import { useLive } from '../perform/live';
import { ControlLane } from '../perform/ControlLane';
import { useLane } from '../perform/lane';
import { LiveNotice } from '../perform/LiveNotice';
import { prettySymbol, useMediaQuery } from '../../components/ui';
import { keyNow, runCommand } from '../../app/commands';
import { selectNotes, useNoteTrack, useStudio, useUi } from '../../app/studio';
import { useNames } from '../../app/names';
import { usePlayhead, useTransport } from '../../app/transport';
import { chordSymbol } from '../../music/theory';
import { barAt } from '../../music/metre';
import { sectionSig } from '../../state/schema';
import { barTicks, beatTicks, gridTicks, PPQ } from '../../music/timing';
import { LIMITS, partNotes, playedForYou, sectionTicks, type Track } from '../../state/project';
import { Roll, type Callbacks, type Model } from './controller';
import { activePass, indexNotes, locate } from './geometry';
import { describeNote } from './names';
import { setRoll, useRoll } from './store';
import { nameChord } from './tools/chords';
import { ArpPanel } from './tools/ArpPanel';
import { ChordsPanel } from './tools/ChordsPanel';
import { anchorOf, panelPart } from './tools/panel';
import { otherParts } from './tools/parts';
import { ToolPanel } from './tools/ToolPanel';
import { TouchPanel } from './tools/TouchPanel';
import { sortNotes } from '../../music/notes';
import { NoteOptions } from './NoteOptions';
import { GRID_VALUES } from '../../music/timing';
import { Toolbar } from './Toolbar';
import { useNoteMenu } from './useCommandButtons';
import { useCommit } from './useCommit';
import { setLoop, useRollCommands } from './useRollCommands';
import './pianoroll.css';

export function PianoRoll({ arrangement }: { arrangement: Arrangement }) {
  const { project: p } = useStudio(), track = useNoteTrack();
  if (!track) {
    return (
      <div className="pr-none">
        <p>{p.tracks.length ? 'This track holds recordings. The piano roll writes notes on an instrument track.' : `${playedForYou(p) || 'This song has no tracks.'} The piano roll writes notes on a track of your own.`}</p>
        <button type="button" className="btn primary" onClick={() => runCommand('song.track')}>Add track</button>
      </div>
    );
  }
  return <Editor arrangement={arrangement} track={track} />;
}

/** How many selected notes are listed for screen readers. A longer list would be no use to anyone. */
const LISTED = 24;

function Editor({ arrangement, track }: { arrangement: Arrangement; track: Track }) {
  const studio = useStudio();
  const { project: p, section, auditionChord } = studio, { key, flats, spell } = useNames();
  const gridValue = useUi((s) => s.grid);
  const snap = useUi((s) => s.snap);
  const noteIds = useUi((s) => s.noteIds);
  const loopRegion = useUi((s) => s.loopRegion);
  const scope = useTransport((s) => s.scope);
  const r = useRoll();
  const lit = useLive((s) => s.lit);
  const laneOpen = useLane().open;
  const [cramped, setCramped] = useState(false);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const noteMenu = useNoteMenu();
  const finger = useMediaQuery('(pointer: coarse)');

  const ts = sectionSig(p, section);
  const bar = barTicks(ts), beat = beatTicks(ts), grid = gridTicks(gridValue);
  const notes = partNotes(section, track.id);
  // Undo can remove notes that are still marked as selected.
  const selected = useMemo<ReadonlySet<string>>(() => new Set(noteIds.size ? notes.filter((n) => noteIds.has(n.id)).map((n) => n.id) : []), [notes, noteIds]);
  const length = useMemo(() => sectionTicks(section, p.timeSig), [section, p.timeSig]);
  // One bar past the end can be drawn in, unless the section is as long as a section can be.
  const content = Math.max(length, Math.min((Math.ceil(length / bar) + 1) * bar, LIMITS.bars * bar));
  const { segments, metres } = arrangement;
  const sectionIndex = p.sections.indexOf(section);
  const { commit } = useCommit(studio, section.id, track.id);

  const melodic = track.kind !== 'drum' && track.patch?.type !== 'pads';
  // Patterns can differ from one repeat to the next. The first is as good as any to write against.
  const first = segments.find((s) => s.sectionIndex === sectionIndex);
  const others = useMemo(() => otherParts(p, sectionIndex, first, track.id), [p, sectionIndex, first, track.id]);
  const ghosts = useMemo(() => (r.ghosts ? others.filter((o) => !r.unseen.includes(o.id)).map((o) => ({ index: indexNotes(o.hits.length ? sortNotes([...o.written, ...o.hits]) : o.written), colour: o.colour })) : []), [r.ghosts, r.unseen, others]);
  const chords = useMemo(() => section.chords.reduce<Model['chords']>((list, c) => {
    const last = list.at(-1);
    list.push({ start: last ? last.start + last.length : 0, length: c.beats * PPQ, label: prettySymbol(chordSymbol(c, flats, spell)), chord: c });
    return list;
  }, []), [section.chords, flats, spell]);
  const loop = useMemo(() => {
    if (!loopRegion || scope !== 'song' || !p.playback.loop) return null;
    const seg = segments.find((s) => s.sectionIndex === sectionIndex && loopRegion.start < s.start + s.length && loopRegion.end > s.start);
    return seg ? { start: Math.max(0, loopRegion.start - seg.start), end: Math.min(seg.length, loopRegion.end - seg.start) } : null;
  }, [loopRegion, scope, p.playback.loop, segments, sectionIndex]);
  const scale = useMemo(() => (r.scale && melodic ? key : null), [r.scale, melodic, key]);
  const newLength = r.newLength === 'grid' ? null : gridTicks(r.newLength);

  const model: Model = {
    songId: p.id, sectionId: section.id, trackId: track.id, notes, selected, ghosts, colour: p.tracks.indexOf(track), clef: track.clef, ts, bar, beat, length, content,
    segments, metres, sectionIndex, chords, loop, grid, snap, newLength, scale, flats, stay: melodic && r.stay ? key : null, stamp: melodic ? r.stamp : 'note', inversion: r.inversion, key, tool: r.tool, velocityOpen: r.velocity, follow: r.follow,
  };

  // ---------- the canvas side ----------
  const body = useRef<HTMLDivElement>(null), scroll = useRef<HTMLDivElement>(null), sizer = useRef<HTMLDivElement>(null);
  const gridEl = useRef<HTMLCanvasElement>(null), ruler = useRef<HTMLCanvasElement>(null), keys = useRef<HTMLCanvasElement>(null), velocity = useRef<HTMLCanvasElement>(null);
  const playhead = useRef<HTMLDivElement>(null), tip = useRef<HTMLDivElement>(null);
  const roll = useRef<Roll | null>(null);

  const callbacks: Callbacks = {
    commit: (list, select) => { commit(() => list, { select: select ?? undefined }); },
    select: (ids) => selectNotes(ids),
    audition: (pitch, vel = 90) => { void engine.preview(track.instrument, pitch, vel / 127, undefined, undefined, soundOfTrack(p, track)); },
    chord: (i) => auditionChord(section.chords[i]),
    seek: (tick) => { const pass = activePass(segments, sectionIndex, engine.tick); if (pass) engine.seek(pass.start + Math.min(tick, pass.length - 1)); },
    loop: (range) => { const pass = activePass(segments, sectionIndex, engine.tick); if (pass) setLoop(studio, pass, range); },
    menu: (x, y) => setMenu(new DOMRect(x, y, 0, 0)),
    cramped: setCramped,
  };
  const latest = useRef(callbacks);
  useLayoutEffect(() => { latest.current = callbacks; });
  const create = useEffectEvent(() => {
    const cb: Callbacks = {
      commit: (...a) => latest.current.commit(...a), select: (...a) => latest.current.select(...a), audition: (...a) => latest.current.audition(...a), chord: (...a) => latest.current.chord(...a),
      seek: (...a) => latest.current.seek(...a), loop: (...a) => latest.current.loop(...a), menu: (...a) => latest.current.menu(...a), cramped: (...a) => latest.current.cramped(...a),
    };
    return new Roll({
      body: body.current!, scroll: scroll.current!, sizer: sizer.current!, grid: gridEl.current!, ruler: ruler.current!, keys: keys.current!, velocity: velocity.current!, playhead: playhead.current!, tip: tip.current!,
    }, model, cb);
  });
  useLayoutEffect(() => {
    const made = create();
    roll.current = made;
    return () => { made.destroy(); roll.current = null; };
  }, []);
  useLayoutEffect(() => { roll.current?.setModel(model); });
  usePlayhead((tick) => roll.current?.setPlayhead(tick, engine.playing));

  useRollCommands({ studio, notes, selected, grid, snap, bar, beat, length, content, newLength: newLength ?? grid, segments, sectionIndex, roll, commit, melodic });

  // ---------- panels ----------
  const part = panelPart(section.id, track.id), panel = r.panel?.part === part ? r.panel.id : null;
  const root = useRef<HTMLDivElement>(null), [anchor, setAnchor] = useState<DOMRect | null>(null), [short, setShort] = useState(false);
  useLayoutEffect(() => { setAnchor(panel ? anchorOf(root.current!, panel) : null); setShort(!root.current!.querySelector('.pr-length')); }, [panel]);
  useEffect(() => () => setRoll({ panel: null }), [part]);
  const close = useCallback((refocus: boolean) => { setRoll({ panel: null }); if (refocus) scroll.current?.focus({ preventScroll: true }); }, []);


  // ---------- played by hand ----------
  useEffect(() => {
    const r = roll.current;
    lit.forEach((pitch) => r?.setLit(pitch, true));
    return () => lit.forEach((pitch) => r?.setLit(pitch, false));
  }, [lit]);

  // ---------- words for screen readers ----------
  const firstBar = useCallback(() => { const pass = locate(segments, sectionIndex, engine.tick)?.seg ?? segments.find((s) => s.sectionIndex === sectionIndex); return pass ? barAt(metres, pass.start).bar + 1 : 1; }, [segments, metres, sectionIndex]);
  const chosen = useMemo(() => (selected.size ? notes.filter((n) => selected.has(n.id)) : []), [notes, selected]);
  const chordName = useMemo(() => {
    const c = melodic && chosen.length > 1 && chosen.at(-1)!.start - chosen[0].start < bar ? nameChord(chosen.map((n) => n.pitch)) : null;
    return c && prettySymbol(chordSymbol(c, flats, spell));
  }, [chosen, melodic, bar, flats, spell]);
  const [said, setSaid] = useState('');
  useEffect(() => {
    // Wait until a run of key presses is over, or every step would be read out.
    const t = window.setTimeout(() => setSaid(chosen.length === 0 ? '' : chosen.length === 1 ? describeNote(chosen[0], ts, flats, firstBar()) : `${chosen.length} notes selected${chordName ? `, ${chordName}` : ''}`), 220);
    return () => clearTimeout(t);
  }, [chosen, chordName, ts, flats, firstBar]);

  return (
    <div className="pr" ref={root}>
      <Toolbar cramped={cramped} chord={chordName} others={others} melodic={melodic} />
      <LiveNotice />
      <div className="pr-body" ref={body}>
        <div className="pr-corner" />
        <canvas className="pr-ruler" ref={ruler} aria-hidden data-surface="ruler" />
        <canvas className="pr-keys" ref={keys} aria-hidden data-surface="keys" />
        <div className="pr-scroll" ref={scroll} tabIndex={0} role="application" aria-roledescription="piano roll" aria-describedby="pr-help"
          aria-label={`${track.name}, ${section.name}, ${notes.length} note${notes.length === 1 ? '' : 's'}`}>
          <div className="pr-sizer" ref={sizer}><canvas className="pr-grid" ref={gridEl} data-surface="grid" data-tool={r.tool} /></div>
        </div>
        <div className="pr-gutter" aria-hidden><span>127</span><span>64</span></div>
        <canvas className="pr-velocity" ref={velocity} aria-hidden data-surface="velocity" />
        <div className="pr-heads" aria-hidden><div className="pr-playhead" ref={playhead} data-playhead /></div>
        <div className="pr-tip" ref={tip} aria-hidden />
        {!notes.length && <p className="pr-empty">{r.tool === 'draw' ? (finger ? 'Tap to add a note.' : 'Click to add a note, or drag for a longer one.') : finger ? 'No notes yet. Double-tap to add one, or use the pencil.' : `No notes yet. Double-click to add one, ${keyNow('notes.add', 'N') ? `press ${keyNow('notes.add', 'N')} to add one at the playhead, ` : ''}or ${keyNow('notes.draw', 'B') ? `press ${keyNow('notes.draw', 'B')}` : 'use the pencil'} to draw.`}</p>}
      </div>
      {laneOpen && <ControlLane key={`${section.id}/${track.id}`} section={section} track={track} scroll={scroll} sizer={sizer} content={content} length={length} bar={bar} beat={beat} grid={grid} snap={snap} />}
      <p id="pr-help" className="sr-only">Left and right arrows choose a note. With a note selected, arrows move it, Shift with left and right changes its length, and Alt with left and right goes to the next note. N adds a note at the playhead. While notes stay in the scale, up and down follow it.</p>
      <div className="sr-only" role="status" aria-live="polite">{said}</div>
      {chosen.length > 0 && (
        <ul className="sr-only" aria-label="Selected notes">
          {chosen.slice(0, LISTED).map((n) => <li key={n.id}>{describeNote(n, ts, flats, firstBar())}</li>)}
          {chosen.length > LISTED && <li>and {chosen.length - LISTED} more</li>}
        </ul>
      )}
      {anchor && panel === 'quantise' && <NoteOptions anchor={anchor} gridLabel={GRID_VALUES.find((g) => g.value === gridValue)!.label} count={selected.size} total={notes.length} showLength={short} onQuantise={() => runCommand('notes.quantise')} onClose={close}
        sectionIndex={sectionIndex} trackId={track.id} notes={notes} pass={first} bar={bar} />}
      {anchor && panel === 'chords' && <ChordsPanel anchor={anchor} section={section} notes={notes} selected={selected} length={length} bar={bar} beat={beat} onClose={close} />}
      {anchor && panel === 'arp' && <ArpPanel anchor={anchor} track={track} onClose={close} />}
      {anchor && panel === 'touch' && <TouchPanel anchor={anchor} sectionId={section.id} track={track} notes={notes} selected={selected} onClose={close} />}
      {anchor && panel && panel !== 'quantise' && panel !== 'chords' && panel !== 'arp' && panel !== 'touch' && <ToolPanel key={panel} id={panel} anchor={anchor} sectionId={section.id} trackId={track.id} notes={notes} selected={selected} from={first?.start ?? 0} length={length} bar={bar} onClose={close} />}
      {menu && <MenuPopup items={noteMenu} anchor={menu} label="Notes" onClose={(refocus) => { setMenu(null); if (refocus) scroll.current?.focus({ preventScroll: true }); }} />}
    </div>
  );
}
