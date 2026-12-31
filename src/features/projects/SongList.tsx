import { memo, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type Ref } from 'react';
import { IconMore, IconStar } from '../../components/Icons';
import { channelCount, LIMITS, type Project } from '../../state/project';
import { InlineName } from '../band/InlineName';
import { clock, factsOf, startsDown, when, type FoundIn, type Sort, type SortKey } from './facts';
import { Overview } from './Overview';

export interface ListHandle { focus: () => void; reveal: (id: string) => void }
export const DRAG_TYPE = 'application/x-stagewrite-songs';

interface Props {
  ref?: Ref<ListHandle>;
  songs: Project[];
  where: Map<string, FoundIn>;
  /** When each song was deleted; only in Recently deleted. */
  deletedAt?: Map<string, number>;
  layout: 'list' | 'grid';
  /** Phones: two lines to a row, and a tap opens the song. */
  compact: boolean;
  /** Touch: taps select. */
  picking: boolean;
  /** Null where the order is fixed. */
  sort: Sort | null;
  onSort: (s: Sort) => void;
  selected: ReadonlySet<string>;
  onSelect: (ids: ReadonlySet<string>) => void;
  openId: string;
  renaming: string | null;
  onRenamed: (name: string | null) => void;
  onOpen: (id: string) => void;
  onStar: (id: string) => void;
  onRename: (id: string) => void;
  onDelete: () => void;
  onMenu: (id: string, at: DOMRect) => void;
}

const COLUMNS: { key: SortKey; label: string; className: string }[] = [
  { key: 'name', label: 'Name', className: 'pj-c-name' }, { key: 'key', label: 'Key', className: 'pj-c-key' }, { key: 'tempo', label: 'Tempo', className: 'pj-c-num pj-c-tempo' },
  { key: 'metre', label: 'Metre', className: 'pj-c-num pj-c-metre' }, { key: 'length', label: 'Length', className: 'pj-c-num pj-c-length' },
  { key: 'parts', label: 'Sections, tracks', className: 'pj-c-parts' }, { key: 'edited', label: 'Last edited', className: 'pj-c-edited' },
];
const HEAD = 30, OVERSCAN = 6, CARD = 220, CARD_H = 112;
const domId = (id: string) => `song-${id}`;
const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

/** Only the rows on screen exist, so a thousand songs scroll like ten. */
export function SongList(props: Props) {
  const { songs, layout, compact, picking, sort, selected, openId, renaming, onRenamed, deletedAt, where } = props;
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [line, setLine] = useState(0);
  const [active, setActive] = useState<string | null>(null);
  /** Where a range selected with Shift starts. */
  const anchor = useRef<string | null>(null);
  const typed = useRef({ text: '', at: 0 });

  const grid = layout === 'grid';
  const columns = grid ? Math.max(1, Math.floor((size.width - 8) / CARD)) : 1;
  const height = grid ? CARD_H : compact ? 64 : coarse ? 48 : 40;
  const head = grid || compact ? 0 : HEAD;
  const lines = Math.ceil(songs.length / columns);
  const first = Math.max(0, Math.min(line, lines - 1) - OVERSCAN);
  const last = Math.min(lines, line + Math.ceil(size.height / height) + OVERSCAN);
  const index = useMemo(() => new Map(songs.map((p, i) => [p.id, i])), [songs]);
  const activeAt = active === null ? -1 : index.get(active) ?? -1;

  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setSize((s) => (s.width === el.clientWidth && s.height === el.clientHeight ? s : { width: el.clientWidth, height: el.clientHeight }));
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const reveal = (id: string) => {
    const el = box.current, i = index.get(id);
    if (!el || i === undefined) return;
    const top = Math.floor(i / columns) * height;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + height + head > el.scrollTop + el.clientHeight) el.scrollTop = top + height + head - el.clientHeight;
  };
  useImperativeHandle(props.ref, () => ({ focus: () => box.current?.focus({ preventScroll: true }), reveal: (id) => { setActive(id); anchor.current = id; reveal(id); } }));
  // Give the keyboard back to the list when a name has been typed.
  const wasRenaming = useRef(false);
  useEffect(() => { if (wasRenaming.current && !renaming) box.current?.focus({ preventScroll: true }); wasRenaming.current = !!renaming; }, [renaming]);

  const range = (from: string | null, to: string) => {
    const a = (from !== null ? index.get(from) : undefined) ?? index.get(to)!, b = index.get(to)!;
    return new Set(songs.slice(Math.min(a, b), Math.max(a, b) + 1).map((p) => p.id));
  };
  const toggle = (id: string) => { const next = new Set(selected); if (!next.delete(id)) next.add(id); props.onSelect(next); };

  const go = (i: number, extend: boolean) => {
    const p = songs[Math.max(0, Math.min(songs.length - 1, i))];
    if (!p) return;
    setActive(p.id);
    if (extend) props.onSelect(range(anchor.current, p.id));
    else { anchor.current = p.id; props.onSelect(new Set([p.id])); }
    reveal(p.id);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || !songs.length) return;
    const page = Math.max(1, Math.floor((size.height - head) / height) - 1) * columns;
    const mod = e.metaKey || e.ctrlKey;
    const at = activeAt;
    const current = at >= 0 ? songs[at].id : null;
    const done = () => e.preventDefault();
    if (e.key === 'ArrowDown') { done(); go(at < 0 ? 0 : Math.min(at + columns, songs.length - 1), e.shiftKey); }
    else if (e.key === 'ArrowUp') { done(); go(at < 0 ? 0 : at - columns < 0 ? at : at - columns, e.shiftKey); }
    else if (e.key === 'ArrowRight' && grid) { done(); go(at + 1, e.shiftKey); }
    else if (e.key === 'ArrowLeft' && grid) { done(); go(at < 0 ? 0 : at - 1, e.shiftKey); }
    else if (e.key === 'Home') { done(); go(0, e.shiftKey); }
    else if (e.key === 'End') { done(); go(songs.length - 1, e.shiftKey); }
    else if (e.key === 'PageDown') { done(); go(Math.max(0, at) + page, e.shiftKey); }
    else if (e.key === 'PageUp') { done(); go(at - page, e.shiftKey); }
    else if (e.key === 'Enter') { done(); if (current) props.onOpen(current); }
    else if (e.key === ' ') { done(); if (current) toggle(current); }
    else if (e.key === 'F2') { done(); if (current) props.onRename(current); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { done(); if (selected.size) props.onDelete(); }
    else if (mod && e.key.toLowerCase() === 'a') { done(); props.onSelect(new Set(songs.map((p) => p.id))); }
    else if (e.key === 'Escape' && selected.size) { done(); props.onSelect(new Set()); }
    else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      done();
      const row = current && document.getElementById(domId(current));
      if (row) props.onMenu(current, row.getBoundingClientRect());
    } else if (e.key.length === 1 && !mod && !e.altKey && /[\p{L}\p{N}]/u.test(e.key)) {
      // Typing the start of a name goes to it.
      done();
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
      const hit = songs.findIndex((p) => p.name.toLowerCase().startsWith(typed.current.text));
      if (hit >= 0) go(hit, false);
    }
  };

  const idOf = (e: { target: EventTarget }) => (e.target as Element).closest<HTMLElement>('[data-song]')?.dataset.song;
  const onClick = (e: MouseEvent) => {
    const id = idOf(e);
    if (!id || (e.target as Element).closest('input')) return;
    const button = (e.target as Element).closest<HTMLElement>('[data-act]');
    setActive(id);
    if (button?.dataset.act === 'star') { props.onStar(id); return; }
    if (button?.dataset.act === 'menu') { props.onMenu(id, button.getBoundingClientRect()); return; }
    if (button?.dataset.act === 'check' || picking || e.metaKey || e.ctrlKey) { anchor.current = id; toggle(id); return; }
    if (e.shiftKey) { props.onSelect(range(anchor.current, id)); return; }
    anchor.current = id;
    if (compact || (e.nativeEvent as PointerEvent).pointerType === 'touch') { props.onOpen(id); return; }
    props.onSelect(new Set([id]));
  };
  const onDragStart = (e: DragEvent) => {
    const id = idOf(e);
    if (!id) return;
    const ids = selected.has(id) ? [...selected] : [id];
    if (!selected.has(id)) props.onSelect(new Set(ids));
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(ids));
    e.dataTransfer.effectAllowed = 'move';
  };

  const Item = grid ? Card : Row;
  const item = (p: Project, i: number) => (
    <Item key={p.id} song={p} row={i} selected={selected.has(p.id)} active={p.id === active} open={p.id === openId} compact={compact} picking={picking}
      where={where.get(p.id) ?? null} deleted={deletedAt?.get(p.id)} onRenamed={renaming === p.id ? onRenamed : undefined} />
  );

  return (
    <div ref={box} className={`pj-list ${grid ? 'grid' : ''} ${compact ? 'compact' : ''} ${deletedAt ? 'deleted' : ''}`} role="grid" aria-label="Songs" aria-multiselectable tabIndex={0}
      aria-rowcount={lines + (head ? 1 : 0)} aria-colcount={grid ? columns : undefined}
      aria-activedescendant={activeAt >= first * columns && activeAt < last * columns ? domId(songs[activeAt].id) : undefined}
      onScroll={(e) => { const next = Math.floor(e.currentTarget.scrollTop / height); setLine((l) => (l === next ? l : next)); }}
      onKeyDown={onKeyDown} onClick={onClick} onDragStart={onDragStart}
      onDoubleClick={(e) => { const id = idOf(e); if (id && !(e.target as Element).closest('[data-act], input')) props.onOpen(id); }}
      onContextMenu={(e) => { const id = idOf(e); if (!id) return; e.preventDefault(); setActive(id); props.onMenu(id, new DOMRect(e.clientX, e.clientY, 0, 0)); }}>
      {head > 0 && (
        <div className="pj-head" role="row" aria-rowindex={1}>
          <span role="columnheader" className="pj-c-check"><span className="sr-only">Selected</span></span>
          <span role="columnheader" className="pj-c-star"><span className="sr-only">Favourite</span></span>
          {COLUMNS.map((c) => {
            const on = sort?.by === c.key;
            const label = c.key === 'edited' && deletedAt ? 'Deleted' : c.label;
            return (
              <span key={c.key} role="columnheader" className={c.className} aria-sort={on ? (sort.down ? 'descending' : 'ascending') : undefined}>
                {sort ? <button type="button" onClick={() => props.onSort({ by: c.key, down: on ? !sort.down : startsDown[c.key] })}>{label}{on && <i aria-hidden>{sort.down ? '↓' : '↑'}</i>}</button> : label}
              </span>
            );
          })}
          <span role="columnheader" className="pj-c-form">Form</span>
          <span role="columnheader" className="pj-c-more"><span className="sr-only">Actions</span></span>
        </div>
      )}
      <div role="rowgroup" className="pj-space" style={{ height: lines * height }}>
        <div className="pj-window" style={{ transform: `translateY(${first * height}px)` }}>
          {grid
            ? Array.from({ length: Math.max(0, last - first) }, (_, l) => (
              <div key={first + l} role="row" aria-rowindex={first + l + 1} className="pj-cards" style={{ height, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
                {songs.slice((first + l) * columns, (first + l + 1) * columns).map((p, i) => item(p, (first + l) * columns + i))}
              </div>
            ))
            : songs.slice(first, last).map((p, i) => <div key={p.id} role="presentation" style={{ height }}>{item(p, first + i + (head ? 2 : 1))}</div>)}
        </div>
      </div>
    </div>
  );
}

interface ItemProps { song: Project; row: number; selected: boolean; active: boolean; open: boolean; compact: boolean; picking: boolean; where: FoundIn; deleted?: number; onRenamed?: (name: string | null) => void }

const Star = ({ on }: { on: boolean }) => <button type="button" tabIndex={-1} data-act="star" className={`pj-star ${on ? 'on' : ''}`} aria-pressed={on} aria-label="Favourite" title={on ? 'Remove from favourites' : 'Add to favourites'}><IconStar size={15} filled={on} /></button>;
const More = ({ name }: { name: string }) => <button type="button" tabIndex={-1} data-act="menu" className="icon-btn" aria-label={`Actions for ${name}`} aria-haspopup="menu" title="Actions"><IconMore size={16} /></button>;
const Check = ({ on }: { on: boolean }) => <button type="button" tabIndex={-1} data-act="check" className={`pj-check ${on ? 'on' : ''}`} role="checkbox" aria-checked={on} aria-label="Select" />;

function Name({ song, onRenamed, where, open }: Pick<ItemProps, 'song' | 'onRenamed' | 'where' | 'open'>) {
  if (onRenamed) return <InlineName value={song.name} max={LIMITS.name} label="Rename song" onDone={onRenamed} />;
  const note = where ? `in ${where}` : song.folder;
  return <><span className="pj-name" title={song.name}>{song.name}</span>{open && <span className="pj-open">Open</span>}{note && <span className="pj-note">{note}</span>}</>;
}

/** Songs with recordings are larger, and need a package to travel. */
const Sound = ({ files }: { files: number }) => (files ? <span className="pj-sound" title={`Uses ${files} sound file${files === 1 ? '' : 's'}`}>Audio</span> : null);

const Row = memo(function Row({ song, row, selected, active, open, compact, picking, where, deleted, onRenamed }: ItemProps) {
  const f = factsOf(song);
  const cls = `pj-row ${selected ? 'selected' : ''} ${active ? 'active' : ''} ${open ? 'current' : ''}`;
  const tracks = channelCount(song), parts = `${song.sections.length} · ${tracks}`;
  const date = when(deleted ?? song.updatedAt);
  if (compact) {
    return (
      <div id={domId(song.id)} data-song={song.id} role="row" aria-rowindex={row} aria-selected={selected} className={cls}>
        {picking && <span role="gridcell" className="pj-c-check"><Check on={selected} /></span>}
        <span role="gridcell" className="pj-c-name"><span className="pj-line"><Name song={song} onRenamed={onRenamed} where={where} open={open} /><Sound files={f.files} />{song.favourite && <IconStar size={12} filled className="pj-fav" aria-label="Favourite" />}</span>
          <span className="pj-line pj-sub">{f.key}, <span className="mono">{song.bpm}</span>, <span className="mono">{f.metre}</span>, <span className="mono">{clock(f.seconds)}</span><span className="pj-date">{date}</span></span></span>
        <span role="gridcell" className="pj-c-more"><More name={song.name} /></span>
      </div>
    );
  }
  return (
    <div id={domId(song.id)} data-song={song.id} role="row" aria-rowindex={row} aria-selected={selected} draggable={deleted === undefined && !onRenamed} className={cls}>
      <span role="gridcell" className="pj-c-check"><Check on={selected} /></span>
      <span role="gridcell" className="pj-c-star">{deleted === undefined && <Star on={song.favourite} />}</span>
      <span role="gridcell" className="pj-c-name"><Name song={song} onRenamed={onRenamed} where={where} open={open} /><Sound files={f.files} /></span>
      <span role="gridcell" className="pj-c-key">{f.key}</span>
      <span role="gridcell" className="pj-c-num pj-c-tempo">{song.bpm}</span>
      <span role="gridcell" className="pj-c-num pj-c-metre">{f.metre}</span>
      <span role="gridcell" className="pj-c-num pj-c-length">{clock(f.seconds)}</span>
      <span role="gridcell" className="pj-c-parts mono" title={`${song.sections.length} sections, ${tracks} tracks`}>{parts}</span>
      <span role="gridcell" className="pj-c-edited">{date}</span>
      <span role="gridcell" className="pj-c-form" title={song.sections.map((s) => (s.repeat > 1 ? `${s.name} ×${s.repeat}` : s.name)).join(', ')}><Overview song={song} /></span>
      <span role="gridcell" className="pj-c-more"><More name={song.name} /></span>
    </div>
  );
});

const Card = memo(function Card({ song, selected, active, open, picking, where, deleted, onRenamed }: ItemProps) {
  const f = factsOf(song);
  return (
    <div id={domId(song.id)} data-song={song.id} role="gridcell" aria-selected={selected} draggable={deleted === undefined && !onRenamed} className={`pj-card ${selected ? 'selected' : ''} ${active ? 'active' : ''} ${open ? 'current' : ''}`}>
      <span className="pj-line">{picking && <Check on={selected} />}<Name song={song} onRenamed={onRenamed} where={null} open={open} /><Sound files={f.files} /></span>
      <Overview song={song} />
      <span className="pj-line pj-sub"><span>{f.key}</span><span className="mono">{song.bpm}</span><span className="mono">{f.metre}</span><span className="mono">{clock(f.seconds)}</span></span>
      <span className="pj-line pj-sub"><span className="pj-date">{where ? `In ${where}` : when(deleted ?? song.updatedAt)}</span>{deleted === undefined && <Star on={song.favourite} />}<More name={song.name} /></span>
    </div>
  );
});
