import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { runCommand } from '../../app/commands';
import { setUi, useNoteTrack, useStudio } from '../../app/studio';
import { useTransport } from '../../app/transport';
import { engine } from '../../audio/engine';
import { warmPatch } from '../../audio/instruments';
import { soundOfChannel } from '../../audio/library/assign';
import { IconArrowLeft, IconMinus, IconMore, IconPlus, IconRecord } from '../../components/Icons';
import { MenuButton, type MenuItem } from '../../components/Menu';
import { Sym } from '../../components/Sym';
import { prettySymbol, Seg } from '../../components/ui';
import { chordSymbol, diatonicChords, MODES, noteName } from '../../music/theory';
import { CONTROL, noteTracks, playsPads, sectionKey } from '../../state/schema';
import { playedForYou, type Track } from '../../state/project';
import { arm, lift, liftAll, press, turn, useLive } from '../perform/live';
import { useRecordItems } from '../perform/recordItems';
import { pitchName } from '../pianoroll/names';
import { bassOf, EVEN, Fingers, padLayout, pianoLayout, pianoRows, scaleLayout, scaleRows, songChords, velocityAt, voiced } from './play';
import './play.css';

interface Prefs { view: 'keys' | 'chords'; scale: boolean; touch: boolean; octave: number }
const KEY = 'sw5:play', FIRST: Prefs = { view: 'keys', scale: true, touch: true, octave: 3 };
const remembered = (): Prefs => {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>;
    return { view: x.view === 'chords' ? 'chords' : 'keys', scale: x.scale !== false, touch: x.touch !== false, octave: Number.isInteger(x.octave) ? Math.max(0, Math.min(7, x.octave!)) : FIRST.octave };
  } catch { return FIRST; }
};

/** Something to hit: a key, a chord, its bass or a pad. */
interface Cell { id: string; pitches: number[]; label: string }

/** The selected track played with fingers. What is heard and recorded is the same as from a MIDI keyboard. */
export function PlayEditor() {
  const { project: p } = useStudio(), track = useNoteTrack();
  if (track) return <Surface track={track} />;
  const tracks = noteTracks(p);
  return (
    <div className="pl-none">
      <p>{tracks.length ? 'This track holds recordings. Choose one with an instrument to play.' : p.tracks.length ? 'The tracks of this song hold recordings. Add one with an instrument to play.' : `${playedForYou(p) || 'This song has no tracks yet.'} Add a track with an instrument to play yourself.`}</p>
      <div className="pl-choices">
        {tracks.slice(0, 6).map((t) => <button key={t.id} type="button" className="btn" onClick={() => setUi({ trackId: t.id })}>{t.name}</button>)}
        <button type="button" className={`btn ${tracks.length ? 'ghost' : 'primary'}`} onClick={() => runCommand('song.track')}>Add track</button>
      </div>
    </div>
  );
}

function Surface({ track }: { track: Track }) {
  const { api, project: p, section, flats, spell, togglePlay } = useStudio(), armed = useLive((s) => s.armed), record = useRecordItems();
  const [prefs, setPrefs] = useState(remembered), [sustain, setSustain] = useState(false), [page, setPage] = useState(0), [size, setSize] = useState({ width: 0, height: 0 });
  const body = useRef<HTMLDivElement>(null);
  const set = (x: Partial<Prefs>) => { const next = { ...prefs, ...x }; setPrefs(next); try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* not essential */ } };
  useLayoutEffect(() => {
    const el = body.current!, o = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  // A sound that is fetched when the key is hit comes too late.
  const { instrument, patch } = track;
  const sound = soundOfChannel(p, track.id);
  useEffect(() => { if (sound) void warmPatch(sound, engine.ensure()); else void engine.preload(instrument); }, [instrument, sound]);
  const pedal = (on: boolean) => { setSustain(on); turn(CONTROL.sustain, on ? 127 : 0); };
  const held = useRef(false);
  useEffect(() => { held.current = sustain; });
  useEffect(() => () => { if (held.current) turn(CONTROL.sustain, 0); }, []);

  // A take that began here ends with the song. The next one waits to be asked for.
  const running = useTransport((s) => s.status !== 'stopped'), taking = armed && running, began = useRef(false);
  useEffect(() => { if (!running) return; return () => { if (began.current) { began.current = false; arm(false); } }; }, [running]);

  const pads = patch?.type === 'pads' ? patch.pads : null, view = pads ? 'pads' : playsPads(track) ? 'keys' : prefs.view, scale = prefs.scale && !playsPads(track), key = sectionKey(p, section);
  const keyName = `${prettySymbol(noteName(key.tonic, flats))} ${MODES[key.mode].label.toLowerCase()}`;
  const written = useMemo(() => songChords(p, section.id), [p, section.id]);
  const chords = useMemo(() => voiced(written ?? diatonicChords(key.tonic, key.mode), p.playback.instrument), [written, key.tonic, key.mode, p.playback.instrument]);

  const list = view === 'pads' ? pads! : view === 'chords' ? chords : [];
  const grid = padLayout(list.length, size.width, size.height, view === 'chords' ? { width: 84, height: 104 } : { width: 76, height: 60 });
  const pages = Math.max(1, Math.ceil(list.length / grid.perPage)), at = Math.min(page, pages - 1), here = [at * grid.perPage, (at + 1) * grid.perPage] as const;
  const rows = view !== 'keys' ? [] : scale ? scaleRows(key, prefs.octave, scaleLayout(size.width, size.height)) : pianoRows(prefs.octave, pianoLayout(size.width, size.height));
  const top = Math.max(0, ...rows.flat());
  const velocity = (y: number) => (prefs.touch ? velocityAt(y) : EVEN);

  const places: MenuItem[] = [
    ...noteTracks(p).map((t) => ({ id: t.id, label: t.name, checked: t.id === track.id, run: () => setUi({ trackId: t.id }) })),
    ...p.sections.map((s, i) => ({ id: s.id, label: s.name, checked: s.id === section.id, rule: i === 0, run: () => { api.update((prev) => (prev.activeSection === i ? prev : { ...prev, activeSection: i }), { record: false }); } })),
  ];
  const more: MenuItem[] = [
    { id: 'touch', label: 'Louder towards the foot of a key', checked: prefs.touch, run: () => set({ touch: !prefs.touch }) },
    ...record,
  ];
  if (pads && !pads.length) return (
    <div className="pl-none"><p>No pad of “{track.name}” has a sound yet.</p><button type="button" className="btn primary" onClick={() => setUi({ editor: 'sampler' })}>Open the sampler</button></div>
  );
  return (
    <div className="pl">
      <div className="pl-bar" role="toolbar" aria-label="Playing">
        <MenuButton items={places} label={`${track.name} in ${section.name}. Choose track and section`} title="Choose track and section" className="btn ghost pl-place">
          <i style={{ background: `var(--track-${Math.max(0, p.tracks.findIndex((t) => t.id === track.id)) % 8})` }} /><span>{track.name}</span>
        </MenuButton>
        {!playsPads(track) && <Seg label="What to play" value={prefs.view} onChange={(v) => set({ view: v })} options={[{ value: 'keys', label: 'Keys' }, { value: 'chords', label: 'Chords' }]} />}
        {view === 'keys' && <>
          {!playsPads(track) && <button type="button" className="btn pl-toggle" aria-pressed={scale} title={`Only the notes of ${keyName}`} onClick={() => set({ scale: !scale })}>In scale</button>}
          <span className="pl-pair">
            <button type="button" className="icon-btn" aria-label="An octave lower" title="An octave lower" disabled={prefs.octave <= 0} onClick={() => set({ octave: prefs.octave - 1 })}><IconMinus size={15} /></button>
            <button type="button" className="icon-btn" aria-label="An octave higher" title="An octave higher" disabled={prefs.octave >= 7 || top + 12 > 127} onClick={() => set({ octave: prefs.octave + 1 })}><IconPlus size={15} /></button>
          </span></>}
        {pages > 1 && <span className="pl-pair">
          <button type="button" className="icon-btn" aria-label="Previous pads" title="Previous pads" disabled={at === 0} onClick={() => setPage(at - 1)}><IconArrowLeft size={16} /></button>
          <span className="mono" role="status">{at + 1}/{pages}</span>
          <button type="button" className="icon-btn pl-next" aria-label="Next pads" title="Next pads" disabled={at === pages - 1} onClick={() => setPage(at + 1)}><IconArrowLeft size={16} /></button>
        </span>}
        {!pads && <button type="button" className="btn pl-toggle" aria-pressed={sustain} title="Notes go on sounding until this is off" onClick={() => pedal(!sustain)}>Sustain</button>}
        <span className="pl-end">
          <button type="button" className="btn pl-record" aria-pressed={taking} title={taking ? 'What you play is written into the song. Press to end the take' : 'Start the song and write what you play into this track'} onClick={() => { if (taking) { arm(false); return; } began.current = true; arm(true); if (!engine.playing) togglePlay(); }}><IconRecord size={16} />{taking ? 'Recording' : 'Record'}</button>
          <MenuButton items={more} label="Playing options" className="icon-btn"><IconMore size={18} /></MenuButton>
        </span>
      </div>
      {view === 'chords' && !written && <p className="pl-note">No chords are written yet. These are the chords of {keyName}.</p>}
      <Board ref_={body} track={track.id} slide={view === 'keys'} velocity={velocity} className={`pl-${view}`} label={view === 'keys' ? (scale ? `Notes of ${keyName}` : 'Keyboard') : view === 'chords' ? 'Chords' : 'Pads'} columns={grid.columns}>
        {(cell) => <>
          {view === 'keys' && (scale
            ? rows.map((row, i) => <div key={i} className="pl-row">{row.map((n) => cell({ id: `${i}.${n}`, pitches: [n], label: pitchName(n, flats) }, <span aria-hidden>{prettySymbol(noteName(n % 12, flats))}{n % 12 === key.tonic && <small>{Math.floor(n / 12) - 1}</small>}</span>, n % 12 === key.tonic ? 'tonic' : ''))}</div>)
            : rows.map((row, i) => <Piano key={i} row={row} index={i} flats={flats} cell={cell} />))}
          {view === 'chords' && chords.slice(...here).map(({ chord, notes }, i) => {
            const symbol = chordSymbol(chord, flats, spell), bass = bassOf(chord);
            return <div key={i} className="pl-chord">{cell({ id: `c${i}`, pitches: notes, label: prettySymbol(symbol) }, <Sym symbol={symbol} />)}{cell({ id: `b${i}`, pitches: [bass], label: `Bass ${pitchName(bass, flats)}` }, <span aria-hidden>{prettySymbol(noteName(bass % 12, flats))} bass</span>, 'bass')}</div>;
          })}
          {pads?.slice(...here).map((x) => cell({ id: String(x.note), pitches: [x.note], label: x.name || pitchName(x.note, false) }, <span aria-hidden>{x.name || pitchName(x.note, false)}</span>))}
        </>}
      </Board>
    </div>
  );
}

const BLACK = [1, 3, 6, 8, 10], isBlack = (n: number) => BLACK.includes(n % 12);
type Draw = (cell: Cell, face: ReactNode, className?: string, style?: { left: string; width: string }) => ReactNode;
function Piano({ row, index, flats, cell }: { row: number[]; index: number; flats: boolean; cell: Draw }) {
  const whites = row.filter((n) => !isBlack(n)), width = 100 / whites.length;
  return (
    <div className="pl-piano">
      {row.map((n) => {
        const before = whites.filter((w) => w < n).length, black = isBlack(n);
        return cell({ id: `${index}.${n}`, pitches: [n], label: pitchName(n, flats) }, n % 12 === 0 && <span aria-hidden>{pitchName(n, flats)}</span>, black ? 'black' : 'white', black ? { left: `${before * width - width * 0.32}%`, width: `${width * 0.64}%` } : { left: `${before * width}%`, width: `${width}%` });
      })}
    </div>
  );
}

/** Takes the fingers of the whole surface, so that one of them can slide from key to key. */
function Board({ ref_, track, slide, velocity, className, label, columns, children }: { ref_: React.RefObject<HTMLDivElement | null>; track: string; slide: boolean; velocity: (y: number) => number; className: string; label: string; columns: number; children: (cell: Draw) => ReactNode }) {
  const lit = useLive((s) => s.lit), cells = useRef(new Map<string, Cell>()), over = useRef(new Map<number, string>());
  const [fingers] = useState(() => new Fingers({ press: (n, v, at) => press(n, v, at), lift: (n, at) => lift(n, at) }));
  // Keys that are gone cannot be let go of, and neither can those of a window that is not seen.
  useEffect(() => {
    const all = () => { fingers.clear(); over.current.clear(); liftAll(true); }, hidden = () => { if (document.hidden) all(); };
    addEventListener('blur', all); addEventListener('pagehide', all); document.addEventListener('visibilitychange', hidden);
    return () => { removeEventListener('blur', all); removeEventListener('pagehide', all); document.removeEventListener('visibilitychange', hidden); all(); };
  }, [fingers, className, track]);
  const under = (e: PointerEvent) => {
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-cell]'), cell = el && ref_.current?.contains(el) ? cells.current.get(el.dataset.cell!) : undefined;
    if (!el || !cell) return null;
    const r = el.getBoundingClientRect();
    return { cell, vel: velocity((e.clientY - r.top) / r.height) };
  };
  const start = (e: PointerEvent) => {
    const hit = under(e);
    if (e.button || !hit) return;
    ref_.current!.setPointerCapture(e.pointerId);
    over.current.set(e.pointerId, hit.cell.id);
    fingers.hold(e.pointerId, hit.cell.pitches, hit.vel, e.timeStamp);
  };
  const move = (e: PointerEvent) => {
    if (!slide || !fingers.has(e.pointerId)) return;
    const hit = under(e);
    if (!hit || over.current.get(e.pointerId) === hit.cell.id) return;
    over.current.set(e.pointerId, hit.cell.id);
    fingers.hold(e.pointerId, hit.cell.pitches, hit.vel, e.timeStamp);
  };
  const end = (e: PointerEvent) => {
    over.current.delete(e.pointerId);
    if (fingers.has(e.pointerId)) fingers.release(e.pointerId, e.timeStamp);
    // On a phone the sound may start, or come back after a call, only when a finger is lifted.
    engine.ensure();
  };
  const seen = new Map<string, Cell>();
  const draw: Draw = (cell, face, extra = '', style) => {
    seen.set(cell.id, cell);
    return (
      <button key={cell.id} type="button" data-cell={cell.id} className={`pl-cell ${extra} ${cell.pitches.every((n) => lit.has(n)) ? 'lit' : ''}`} aria-label={cell.label} style={style}
        // A click without a pointer comes from the keyboard or a screen reader.
        onClick={(e) => { if (e.detail) return; const finger = -1 - cell.pitches[0]; fingers.hold(finger, cell.pitches, EVEN, performance.now()); setTimeout(() => { if (fingers.has(finger)) fingers.release(finger, performance.now()); }, 300); }}>{face}</button>
    );
  };
  const content = children(draw);
  useLayoutEffect(() => { cells.current = seen; });
  return (
    <div ref={ref_} className={`pl-board ${className}`} role="group" aria-label={label} style={{ '--columns': columns } as React.CSSProperties} onMouseDown={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>{content}</div>
  );
}
