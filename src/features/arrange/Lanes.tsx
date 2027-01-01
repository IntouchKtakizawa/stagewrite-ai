import { memo, useMemo, useRef, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import type { Arrangement, ChordSpan } from '../../audio/arrange';
import { enterEditor } from '../../app/panes';
import { setUi, showEditor, useStudio, useUi } from '../../app/studio';
import { useTransport } from '../../app/transport';
import { ChordName, useMediaQuery } from '../../components/ui';
import { chordFunction, chordSymbol } from '../../music/theory';
import { isBand, playsPads, updatePlayback } from '../../state/project';
import { openPattern } from '../band/openPattern';
import { namesIn } from '../../state/keys';
import { tempoOf } from '../../music/tempo';
import type { Channel } from '../band/channels';
import type { Target } from './automation';
import { owners, showTakes } from '../takes/rows';
import { TakeRow } from '../takes/TakeRow';
import type { Takes } from '../takes/useTakes';
import { AutomationLane } from './AutomationLane';
import { PatternRow } from './PatternRow';
import { StackRow } from './StackRow';
import type { Chosen } from '../band/selection';
import { ClipRow } from './ClipRow';
import { LiveClip } from './LiveClip';
import type { useClipActions } from './useClipActions';
import { useClipDrag } from './useClipDrag';
import { chooseRegions, chosenRegions, useRegions } from './dragSelect';
import { fineMarks } from './snap';
import { useArrange } from './view';
import { follows, beatMarks, fitChordName, rulerMarks, visible, type Grid, type Span } from './layout';
import { bandNotes, drumPath, partPath, pitchPath, trackRange, within } from './preview';

interface RegionProps { id: string; row: number; seg: number; section: number; left: number; width: number; length: number; path: string; ghost: boolean; selected: boolean; label: string; hint?: string }

/** One pass of a section on one track. Positions come in as numbers so an unchanged region never renders again. */
const Region = memo(function Region({ id, row, seg, section, left, width, length, path, ghost, selected, label, hint }: RegionProps) {
  return (
    <div role="gridcell" id={id} data-row={row} data-seg={seg} data-section={section} className={`arr-region ${path ? '' : 'blank'} ${ghost ? 'ghost' : ''} ${selected ? 'selected' : ''}`} aria-selected={selected} aria-label={label} style={{ left, width }}>
      {path && <svg viewBox={`0 0 ${length} 100`} preserveAspectRatio="none" aria-hidden><path d={path} /></svg>}
      {hint && <span className="arr-region-hint">{hint}</span>}
    </div>
  );
});

function ChordRow({ arrangement, span, ppt, active, selected }: { arrangement: Arrangement; span: Span; ppt: number; active: number; selected: boolean }) {
  const { project: p, flats, spell } = useStudio();
  /** Chords are named in the key of their section. */
  const names = p.sections.map((s) => namesIn(p, s, { flats, spell })), nameOf = (c: ChordSpan) => chordSymbol(c.chord, names[c.sectionIndex]?.flats, names[c.sectionIndex]?.spell);
  const now = useTransport((s) => (s.pos && s.pos.chordIndex >= 0 ? `${s.pos.sectionIndex}/${s.pos.pass}/${s.pos.chordIndex}` : ''));
  const seen = visible(arrangement.chords, span, (c: ChordSpan) => c.start + c.length);
  const segs = visible(arrangement.segments, span, (s) => s.start + s.length);
  const small = seen.some((c) => fitChordName(nameOf(c), c.length * ppt)?.small);
  return (
    <>
      {segs.map((s) => {
        const mine = seen.filter((c) => c.sectionIndex === s.sectionIndex && c.start >= s.start && c.start < s.start + s.length);
        const on = selected && s.sectionIndex === active && s.pass === 0;
        const name = p.sections[s.sectionIndex]?.name;
        return (
          <div key={`${s.sectionId}/${s.pass}`} role="gridcell" id={`arr-0-${s.sectionIndex}-${s.pass}`} data-row={0} data-section={s.sectionIndex} aria-selected={on} aria-label={`Chords, ${name}${s.pass ? `, repeat ${s.pass + 1}` : ''}: ${mine.length ? mine.map((c) => nameOf(c)).join(', ') : 'none'}`}
            className={`arr-chords ${s.pass ? 'ghost' : ''} ${on ? 'selected' : ''} ${mine.length ? '' : 'blank'}`} style={{ left: s.start * ppt, width: s.length * ppt }}>
            {mine.map((c) => {
              const width = c.length * ppt;
              const name = fitChordName(nameOf(c), width, small);
              return (
                <span key={c.chordIndex} data-chord={c.chord.id} title={nameOf(c)} className={`arr-chord ${now === `${s.sectionIndex}/${s.pass}/${c.chordIndex}` ? 'now' : ''}`}
                  style={{ left: (c.start - s.start) * ppt, width, '--fn': `var(--fn-${chordFunction(c.chord, names[c.sectionIndex].key.tonic, names[c.sectionIndex].key.mode)})` } as CSSProperties}>
                  {name && <b className={name.small ? 'small' : undefined}><ChordName symbol={name.text} /></b>}
                </span>
              );
            })}
          </div>
        );
      })}
    </>
  );
}

interface Props { /** The control whose line is shown on each channel, or null to edit regions. */ lines: ReadonlyMap<string, { target: Target }> | null; arrangement: Arrangement; channels: Channel[]; rows: readonly number[]; rowH: number; ppt: number; zoom: number; span: Span; width: number; snapping: Grid; active: number; selectedId: string | null; /** The row of the selected channel, which may be that of its folder. */ selectedRow: number; chosen: Chosen; edges: readonly number[]; clipActions: ReturnType<typeof useClipActions>; takes: Takes; onClipMenu: (anchor: DOMRect, /** The part of a track that is played from its section, when it is not a region. */ part?: { id: string; section: number; open: () => void }) => void; onSelect: (section: number) => void }

export function Lanes({ lines, arrangement, channels, rows, rowH, ppt, zoom, span, width, snapping, active, selectedId, selectedRow, chosen, edges, clipActions, takes, onClipMenu, onSelect }: Props) {
  const finger = useMediaQuery('(pointer: coarse)');
  const { api, project: p, toast } = useStudio();
  const band = useMemo(() => bandNotes(arrangement), [arrangement]);
  const segs = visible(arrangement.segments, span, (s) => s.start + s.length);
  const pb = p.playback;
  const { metres } = arrangement, tempo = useMemo(() => tempoOf(p), [p.bpm, p.tempo]); // eslint-disable-line react-hooks/exhaustive-deps
  const drag = useClipDrag(useMemo(() => owners(channels), [channels]), rowH, ppt, snapping, edges, !!lines);
  const clipIds = useUi((s) => s.clipIds), blockIds = useUi((s) => s.blockIds), chosenOnes = useRegions(p), { snap: snapChoice, tool } = useArrange();
  const onPads = useMemo(() => new Set(p.tracks.filter(playsPads).map((t) => t.id)), [p.tracks]);
  const height = channels.length * rowH;

  const grid = useMemo(() => {
    const line = (t: number) => `M${Math.round(t * ppt) + 0.5} 0V${height}`;
    return { bars: rulerMarks(span, metres, zoom).map((m) => line(m.tick)).join(''), beats: beatMarks(span, metres, ppt).map(line).join(''), fine: fineMarks(span, metres, zoom, ppt, snapChoice).map(line).join('') };
  }, [span, metres, zoom, ppt, height, snapChoice]);

  const open = (id: string) => showEditor(channels.find((c) => c.id === id)?.kind === 'audio' ? 'audio' : id === 'drums' || onPads.has(id) ? 'drums' : isBand(id) ? 'chords' : 'piano');
  // Dragging captures the pointer, so the click that ends it lands on the lanes and not on the clip.
  const dragged = useRef(false);
  const onClick = (e: MouseEvent) => {
    if (dragged.current) { dragged.current = false; return; }
    const t = e.target as HTMLElement;
    // The press already chose the clip.
    if (t.closest('[data-clip]')) {
      const c = t.closest('[data-grip="takes"]') && p.clips.find((x) => x.id === t.closest<HTMLElement>('[data-clip]')!.dataset.clip);
      if (c) { setUi({ trackId: c.trackId, clipIds: new Set([c.id]) }); showTakes(c.trackId); }
      return;
    }
    // The press already chose the block.
    if (t.closest('[data-block]')) return;
    if (chosenOnes.size) setUi({ clipIds: new Set() });
    const cell = t.closest<HTMLElement>('[data-row]');
    if (!cell) return;
    const c = channels[Number(cell.dataset.row)];
    if (c.kind === 'stack') { chosen.all(c.members!); return; }
    if (c.take) { chosen.choose(c.take.track, 'only'); return; }
    chosen.choose(c.id, 'only');
    if (cell.dataset.section === undefined) return;
    onSelect(Number(cell.dataset.section));
    const chordId = t.closest<HTMLElement>('[data-chord]')?.dataset.chord;
    // Opening a section clears the chord selection first.
    if (chordId) requestAnimationFrame(() => setUi({ chordId }));
  };
  const onDouble = (e: MouseEvent) => {
    if ((e.target as HTMLElement).closest('[data-clip]')) { showEditor('audio'); return; }
    const pressed = (e.target as HTMLElement).closest<HTMLElement>('[data-block]'), one = pressed && p.blocks.find((b) => b.id === pressed.dataset.block);
    if (one) { openPattern(one.trackId, one.patternId); showEditor('drums'); return; }
    const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-section]');
    if (cell) open(channels[Number(cell.dataset.row)].id);
  };
  const onMenu = (e: MouseEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-clip], [data-block]');
    // The menu key opens it for the selected region, which is not where the event happens.
    const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-section]') ?? (e.clientX || chosenOnes.size ? null : document.getElementById(`arr-${selectedRow}-${active}-0`));
    if (!el && cell) {
      e.preventDefault();
      const c = channels[Number(cell.dataset.row)], section = Number(cell.dataset.section), r = cell.getBoundingClientRect();
      chosen.choose(c.id, 'only'); setUi({ clipIds: new Set() }); onSelect(section);
      onClipMenu(e.clientX ? new DOMRect(e.clientX, e.clientY, 0, 0) : new DOMRect(r.left + 8, r.bottom - 8, 0, 0), { id: c.id, section, open: () => open(c.id) });
      return;
    }
    const id = el?.dataset.clip ?? el?.dataset.block ?? [...chosenOnes][0], at = el ?? document.getElementById(`clip-${id}`) ?? document.getElementById(`block-${id}`);
    if (!id || !at || (!el && e.clientX)) return;
    e.preventDefault();
    if (!chosenOnes.has(id)) { chooseRegions(p, [id]); setUi({ trackId: [...p.clips, ...p.blocks].find((c) => c.id === id)?.trackId ?? null }); }
    const r = at.getBoundingClientRect();
    onClipMenu(e.clientX ? new DOMRect(e.clientX, e.clientY, 0, 0) : new DOMRect(r.left + 8, r.bottom - 8, 0, 0));
  };
  /** On a track with recordings, left and right walk through them. */
  const onClipKey = (e: KeyboardEvent): boolean => {
    if (clipActions.key(e.nativeEvent)) return true;
    if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return false;
    return channels[selectedRow]?.kind === 'audio' && clipActions.walk(e.key === 'ArrowRight' ? 1 : -1);
  };
  const onKey = (e: KeyboardEvent) => {
    // A take that has the focus is not the recording on the timeline.
    if ((e.target as Element).closest('[data-take]')) return;
    if (onClipKey(e)) { e.preventDefault(); return; }
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    const by = e.key === 'ArrowDown' ? 1 : -1;
    if (e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); chosen.extend(by); return; }
    let row = e.key === 'ArrowDown' || e.key === 'ArrowUp' ? selectedRow + by : null;
    while (row !== null && (channels[row]?.kind === 'stack' || channels[row]?.kind === 'take')) row += by;
    const sec = e.key === 'ArrowRight' ? active + 1 : e.key === 'ArrowLeft' ? active - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? p.sections.length - 1 : null;
    if (row === null && sec === null && e.key !== 'Enter') return;
    e.preventDefault();
    if (row !== null && channels[row]) { chosen.choose(channels[row].id, 'only'); setUi({ clipIds: new Set() }); }
    if (sec !== null && p.sections[sec]) onSelect(sec);
    if (e.key === 'Enter' && selectedId) { open(selectedId); enterEditor(); }
  };

  /** Where a press began that was on something a section plays, which cannot be dragged. */
  const pressed = useRef<string | null>(null);
  const onDown = (e: PointerEvent) => { dragged.current = false; const cell = (e.target as Element).closest<HTMLElement>('[data-row][data-section]:not(.blank)'); pressed.current = cell && tool === 'move' ? channels[Number(cell.dataset.row)].id : null; drag.onPointerDown(e); };
  const onUp = (e: PointerEvent) => {
    dragged.current = drag.onPointerUp(e);
    if (dragged.current && drag.box && pressed.current && !chosenRegions().size) { chosen.choose(pressed.current, 'only'); toast(follows(channels.find((c) => c.id === pressed.current)!.name)); }
  };
  const current = channels[selectedRow], bare = !current || (current.kind !== 'instrument' && current.kind !== 'drum') || (current.id === 'drums' && !pb.drumsOn) || (current.id === 'bass' && pb.bass === 'off');

  const off = (id: string, text: string, patch: Parameters<typeof updatePlayback>[1]) => (
    <span className="arr-off" role="gridcell" key={id}>{text}<button type="button" onClick={(e) => { e.stopPropagation(); api.update((prev) => updatePlayback(prev, patch)); }}>Turn on</button></span>
  );

  return (
    <div className="arr-lanes" role="grid" aria-label="Regions. Arrow keys choose a track and a section, with Shift they move a chosen region, Enter opens the editor" aria-rowcount={channels.length} tabIndex={0} data-owns-arrows
      data-tool={tool} aria-multiselectable
      aria-activedescendant={clipIds.size ? `clip-${[...clipIds][0]}` : blockIds.size ? `block-${[...blockIds][0]}` : selectedRow < 0 ? undefined : bare ? `arr-row-${selectedRow}` : `arr-${selectedRow}-${active}-0`} style={{ height, width }} onClick={onClick} onDoubleClick={onDouble} onContextMenu={onMenu} onKeyDown={onKey}
      onPointerDown={onDown} onPointerMove={drag.onPointerMove} onPointerUp={onUp} onPointerCancel={drag.cancel}>
      <svg className="arr-grid" width={width} height={height} aria-hidden><path className="beats fine" d={grid.fine} /><path className="beats" d={grid.beats} /><path className="bars" d={grid.bars} /></svg>
      {rows.map((row) => {
        const c = channels[row];
        const drumsOff = c.id === 'drums' && !pb.drumsOn, bassOff = c.id === 'bass' && pb.bass === 'off';
        const range = c.band ? band.bassRange : trackRange(p.sections, c.id);
        return (
          <div key={c.id} id={`arr-row-${row}`} role="row" aria-rowindex={row + 1} aria-label={c.name} data-row={row} className={`arr-lane ${c.take ? 'takes' : ''} ${lines ? 'automated' : ''} ${c.id === selectedId || chosen.has(c.id) ? 'selected' : ''} ${c.mute ? 'muted' : ''}`} style={{ top: row * rowH, height: rowH, '--c': c.colour } as CSSProperties}>
            {c.kind === 'bus' ? null : c.take ? <TakeRow trackId={c.take.track} number={c.take.number} clips={drag.clips} tempo={tempo} ppt={ppt} span={span} takes={takes} /> : c.kind === 'stack' ? <StackRow members={c.members!} closed={!!c.closed} arrangement={arrangement} ppt={ppt} span={span} /> : c.kind === 'audio' ? <><ClipRow clips={drag.clips.filter((x) => x.trackId === c.id)} tempo={tempo} ppt={ppt} span={span} selected={clipIds} note={drag.note} noteAt={drag.noteAt} /><LiveClip trackId={c.id} ppt={ppt} /></>
              : c.id === 'chords' ? <ChordRow arrangement={arrangement} span={span} ppt={ppt} active={active} selected={c.id === selectedId} />
              : drumsOff ? off(c.id, 'Drums are off', { drumsOn: true })
              : bassOff ? off(c.id, 'Bass is off', { bass: 'root' })
              : segs.map((s) => {
                const section = p.sections[s.sectionIndex];
                if (!section) return null;
                const notes = section.notes[c.id];
                const path = c.id === 'drums' ? drumPath(within(band.drums, s)) : c.id === 'bass' ? pitchPath(within(band.bass, s), s.length, range) : notes?.length ? partPath(notes, s.length, range) : '';
                const selected = c.id === selectedId && s.sectionIndex === active && s.pass === 0;
                const width = s.length * ppt;
                return (
                  <Region key={`${s.sectionId}/${s.pass}`} id={`arr-${row}-${s.sectionIndex}-${s.pass}`} row={row} seg={s.start} section={s.sectionIndex} left={s.start * ppt} width={width} length={s.length} path={path} ghost={s.pass > 0} selected={selected}
                    label={`${c.name}, ${section.name}${s.pass ? `, repeat ${s.pass + 1}` : ''}${c.band ? '' : `, ${notes?.length ?? 0} notes`}`} hint={!path && !lines && !c.band && !onPads.has(c.id) && selected && width > (finger ? 190 : 250) ? `Double-${finger ? 'tap' : 'click or press Enter'} to write notes` : undefined} />
                );
              })}
            {lines && <div role="gridcell" className="arr-auto-cell"><AutomationLane key={lines.get(c.id)!.target.id} channel={c} target={lines.get(c.id)!.target.id} name={lines.get(c.id)!.target.name} ppt={ppt} span={span} grid={snapping} height={rowH - 1} /></div>}
            {!lines && !onPads.has(c.id) && (c.kind === 'bus' || (c.kind === 'audio' && !c.take && !drag.clips.some((x) => x.trackId === c.id))) && <span role="gridcell" className="sr-only">Empty</span>}
            {onPads.has(c.id) && <PatternRow blocks={drag.blocks.filter((b) => b.trackId === c.id)} ppt={ppt} span={span} selected={blockIds} onSelect={(id) => { chooseRegions(p, [id]); setUi({ trackId: c.id }); }} />}
          </div>
        );
      })}
      {drag.finger?.says && <output className="arr-bubble" style={{ left: drag.finger.x, top: drag.finger.y }}>{drag.finger.says}</output>}
      {drag.box && <i className="arr-marquee" style={{ left: Math.min(drag.box.x0, drag.box.x1), top: Math.min(drag.box.y0, drag.box.y1), width: Math.abs(drag.box.x1 - drag.box.x0), height: Math.abs(drag.box.y1 - drag.box.y0) }} />}
    </div>
  );
}
