import { memo, useMemo, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import type { Arrangement, ChordSpan } from '../../audio/arrange';
import { setUi, showEditor, useStudio } from '../../app/studio';
import { useTransport } from '../../app/transport';
import { ChordName, useMediaQuery } from '../../components/ui';
import { chordFunction, chordSymbol } from '../../music/theory';
import { isBand, updatePlayback } from '../../state/project';
import type { Channel } from '../band/channels';
import { beatMarks, fitChordName, rulerMarks, visible, type Span } from './layout';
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
  const now = useTransport((s) => (s.pos && s.pos.chordIndex >= 0 ? `${s.pos.sectionIndex}/${s.pos.pass}/${s.pos.chordIndex}` : ''));
  const seen = visible(arrangement.chords, span, (c: ChordSpan) => c.start + c.length);
  const segs = visible(arrangement.segments, span, (s) => s.start + s.length);
  const small = seen.some((c) => fitChordName(chordSymbol(c.chord, flats, spell), c.length * ppt)?.small);
  return (
    <>
      {segs.map((s) => {
        const mine = seen.filter((c) => c.sectionIndex === s.sectionIndex && c.start >= s.start && c.start < s.start + s.length);
        const on = selected && s.sectionIndex === active && s.pass === 0;
        const name = p.sections[s.sectionIndex]?.name;
        return (
          <div key={`${s.sectionId}/${s.pass}`} role="gridcell" id={`arr-0-${s.sectionIndex}-${s.pass}`} data-row={0} data-section={s.sectionIndex} aria-selected={on} aria-label={`Chords, ${name}${s.pass ? `, repeat ${s.pass + 1}` : ''}: ${mine.length ? mine.map((c) => chordSymbol(c.chord, flats, spell)).join(', ') : 'none'}`}
            className={`arr-chords ${s.pass ? 'ghost' : ''} ${on ? 'selected' : ''} ${mine.length ? '' : 'blank'}`} style={{ left: s.start * ppt, width: s.length * ppt }}>
            {mine.map((c) => {
              const width = c.length * ppt;
              const name = fitChordName(chordSymbol(c.chord, flats, spell), width, small);
              return (
                <span key={c.chordIndex} data-chord={c.chord.id} title={chordSymbol(c.chord, flats, spell)} className={`arr-chord ${now === `${s.sectionIndex}/${s.pass}/${c.chordIndex}` ? 'now' : ''}`}
                  style={{ left: (c.start - s.start) * ppt, width, '--fn': `var(--fn-${chordFunction(c.chord, p.tonic, p.mode)})` } as CSSProperties}>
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

interface Props { arrangement: Arrangement; channels: Channel[]; rows: readonly number[]; rowH: number; ppt: number; zoom: number; span: Span; width: number; active: number; selectedId: string | null; onSelect: (section: number) => void }

export function Lanes({ arrangement, channels, rows, rowH, ppt, zoom, span, width, active, selectedId, onSelect }: Props) {
  const finger = useMediaQuery('(pointer: coarse)');
  const { api, project: p } = useStudio();
  const band = useMemo(() => bandNotes(arrangement), [arrangement]);
  const segs = visible(arrangement.segments, span, (s) => s.start + s.length);
  const pb = p.playback;
  const selectedRow = channels.findIndex((c) => c.id === selectedId);
  const height = channels.length * rowH;

  const grid = useMemo(() => {
    const line = (t: number) => `M${Math.round(t * ppt) + 0.5} 0V${height}`;
    return { bars: rulerMarks(span, p.timeSig, zoom).map((m) => line(m.tick)).join(''), beats: beatMarks(span, p.timeSig, zoom).map(line).join('') };
  }, [span, p.timeSig, zoom, ppt, height]);

  const open = (id: string) => showEditor(id === 'drums' ? 'drums' : isBand(id) ? 'chords' : 'piano');
  const onClick = (e: MouseEvent) => {
    const t = e.target as HTMLElement;
    const cell = t.closest<HTMLElement>('[data-row]');
    if (!cell) return;
    setUi({ trackId: channels[Number(cell.dataset.row)].id });
    if (cell.dataset.section === undefined) return;
    onSelect(Number(cell.dataset.section));
    const chordId = t.closest<HTMLElement>('[data-chord]')?.dataset.chord;
    // Opening a section clears the chord selection first.
    if (chordId) requestAnimationFrame(() => setUi({ chordId }));
  };
  const onDouble = (e: MouseEvent) => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-section]');
    if (cell) open(channels[Number(cell.dataset.row)].id);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    const row = e.key === 'ArrowDown' ? selectedRow + 1 : e.key === 'ArrowUp' ? selectedRow - 1 : null;
    const sec = e.key === 'ArrowRight' ? active + 1 : e.key === 'ArrowLeft' ? active - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? p.sections.length - 1 : null;
    if (row === null && sec === null && e.key !== 'Enter') return;
    e.preventDefault();
    if (row !== null && channels[row]) setUi({ trackId: channels[row].id });
    if (sec !== null && p.sections[sec]) onSelect(sec);
    if (e.key === 'Enter' && selectedId) open(selectedId);
  };

  const off = (id: string, text: string, patch: Parameters<typeof updatePlayback>[1]) => (
    <span className="arr-off" role="gridcell" key={id}>{text}<button type="button" onClick={(e) => { e.stopPropagation(); api.update((prev) => updatePlayback(prev, patch)); }}>Turn on</button></span>
  );

  return (
    <div className="arr-lanes" role="grid" aria-label="Regions. Arrow keys choose a track and a section, Enter opens the editor" aria-rowcount={channels.length} tabIndex={0} data-owns-arrows
      aria-activedescendant={selectedRow >= 0 ? `arr-${selectedRow}-${active}-0` : undefined} style={{ height, width }} onClick={onClick} onDoubleClick={onDouble} onKeyDown={onKey}>
      <svg className="arr-grid" width={width} height={height} aria-hidden><path className="beats" d={grid.beats} /><path className="bars" d={grid.bars} /></svg>
      {rows.map((row) => {
        const c = channels[row];
        const drumsOff = c.id === 'drums' && !pb.drumsOn, bassOff = c.id === 'bass' && pb.bass === 'off';
        const range = c.band ? band.bassRange : trackRange(p.sections, c.id);
        return (
          <div key={c.id} role="row" aria-rowindex={row + 1} aria-label={c.name} data-row={row} className={`arr-lane ${c.id === selectedId ? 'selected' : ''} ${c.mute ? 'muted' : ''}`} style={{ top: row * rowH, height: rowH, '--c': c.colour } as CSSProperties}>
            {c.id === 'chords' ? <ChordRow arrangement={arrangement} span={span} ppt={ppt} active={active} selected={c.id === selectedId} />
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
                    label={`${c.name}, ${section.name}${s.pass ? `, repeat ${s.pass + 1}` : ''}${c.band ? '' : `, ${notes?.length ?? 0} notes`}`} hint={!path && !c.band && selected && width > 190 ? `Double-${finger ? 'tap' : 'click'} to write notes` : undefined} />
                );
              })}
          </div>
        );
      })}
    </div>
  );
}
