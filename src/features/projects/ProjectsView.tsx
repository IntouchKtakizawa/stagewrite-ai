import { useCallback, useDeferredValue, useMemo, useRef, useState, useSyncExternalStore, type DragEvent, type ReactNode } from 'react';
import { useStudio } from '../../app/studio';
import { useCommands } from '../../app/commands';
import { MenuButton, MenuPopup, type MenuItem } from '../../components/Menu';
import { Dialog, Seg, useMediaQuery } from '../../components/ui';
import { IconFolder, IconHistory, IconMore, IconPlus, IconSearch, IconStar, IconTrash, IconLibrary, IconX } from '../../components/Icons';
import { damagedSongs, getSong, loadFolders, loadLibrary, loadTrash, saveFolders, subscribeLibrary, unreadableCount, unreadableDump } from '../../state/library';
import { formatOf, OLD_FORMAT } from '../../state/format';
import { emptyProject, isTouched, LIMITS, newProject, withPlayers, type Project } from '../../state/project';
import { InlineName } from '../band/InlineName';
import { FILE_KINDS } from '../io/fileNames';
import { saveFile } from '../io/saveFile';
import { songCount, useActions, type SongFile } from './actions';
import { findIn, folderNames, songsIn, sortSongs, type FoundIn, type Place, type Sort, type SortKey } from './facts';
import { HistoryPanel } from './HistoryDialog';
import { ConfirmDialog, NameDialog, type NameRequest, type Question } from './NameDialog';
import { readOpened, readPrefs, writePrefs, type BrowserPrefs } from './prefs';
import { takeBack, useLastStep } from './songUndo';
import { ForVersion4 } from './ForVersion4';
import { DRAG_TYPE, SongList, type ListHandle } from './SongList';
import './projects.css';

const NONE: ReadonlySet<string> = new Set();
const placeKey = (p: Place) => (p.kind === 'folder' ? `folder:${p.name}` : p.kind);
const PLACES: { kind: 'all' | 'favourites' | 'recent' | 'trash'; label: string; Icon: typeof IconStar }[] = [
  { kind: 'all', label: 'All songs', Icon: IconLibrary }, { kind: 'favourites', label: 'Favourites', Icon: IconStar }, { kind: 'recent', label: 'Recent', Icon: IconHistory }, { kind: 'trash', label: 'Recently deleted', Icon: IconTrash },
];
const SORT_NAMES: [SortKey, string][] = [['edited', 'Last edited'], ['name', 'Name'], ['key', 'Key'], ['tempo', 'Tempo'], ['metre', 'Metre'], ['length', 'Length'], ['parts', 'Sections']];

type MenuKind = 'song' | 'move' | 'export';

export function ProjectsView() {
  const { api, project: open, toast, openDialog } = useStudio();
  const act = useActions();
  const library = useSyncExternalStore(subscribeLibrary, loadLibrary);
  const made = useSyncExternalStore(subscribeLibrary, loadFolders);
  const trash = useSyncExternalStore(subscribeLibrary, loadTrash);
  const unreadable = useSyncExternalStore(subscribeLibrary, unreadableCount);
  const damaged = useSyncExternalStore(subscribeLibrary, damagedSongs);
  const phone = useMediaQuery('(max-width: 767px)');
  const rail = useMediaQuery('(min-width: 1000px)');

  const [prefs, setPrefsState] = useState(readPrefs);
  const setPrefs = (patch: Partial<BrowserPrefs>) => { const next = { ...prefs, ...patch }; setPrefsState(next); writePrefs(next); };
  const [query, setQuery] = useState('');
  const search = useDeferredValue(query);
  const [picked, setPicked] = useState<ReadonlySet<string>>(NONE);
  const [picking, setPicking] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [folderEdit, setFolderEdit] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ kind: MenuKind; ids: string[]; at: DOMRect } | null>(null);
  const [asking, setAsking] = useState<NameRequest | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const [forOlder, setForOlder] = useState<string | null>(null);
  const list = useRef<ListHandle>(null);
  const [opened] = useState(readOpened);

  // The open song shows its latest state, and appears as soon as it has been changed.
  const songs = useMemo(() => {
    const here = library.some((p) => p.id === open.id);
    return here ? library.map((p) => (p.id === open.id ? open : p)) : isTouched(open) ? [open, ...library] : library;
  }, [library, open]);
  const folders = useMemo(() => folderNames(made, songs), [made, songs]);
  const place: Place = prefs.place.kind === 'folder' && !folders.includes(prefs.place.name) ? { kind: 'all' } : prefs.place;
  const inTrash = place.kind === 'trash';
  const here = placeKey(place);

  const { shown, where } = useMemo(() => {
    const at: Place = here.startsWith('folder:') ? { kind: 'folder', name: here.slice(7) } : { kind: here as 'all' };
    const found = new Map<string, FoundIn>();
    let items = at.kind === 'trash' ? trash.map((t) => t.project) : songsIn(songs, at, opened);
    if (search.trim()) items = items.filter((p) => { const r = findIn(p, search); if (r.where) found.set(p.id, r.where); return r.found; });
    return { shown: at.kind === 'recent' || at.kind === 'trash' ? items : sortSongs(items, prefs.sort), where: found };
  }, [songs, trash, here, search, prefs.sort, opened]);
  const deletedAt = useMemo(() => (inTrash ? new Map(trash.map((t) => [t.project.id, t.at])) : undefined), [inTrash, trash]);

  // Only what can be seen is selected, so nothing hidden by a search is ever moved or deleted.
  const selected = useMemo(() => (picked.size ? new Set(shown.filter((p) => picked.has(p.id)).map((p) => p.id)) : NONE), [picked, shown]);
  const byId = (ids: Iterable<string>) => { const want = new Set(ids); return shown.filter((p) => want.has(p.id)); };
  const chosen = byId(selected);

  const goTo = (p: Place) => { setPrefs({ place: p }); setPicked(NONE); setPicking(false); setRenaming(null); };
  const openSong = (id: string) => {
    if (inTrash) { toast('Restore the song to open it.', { label: 'Restore', run: () => { void act.restore(byId([id])); } }); return; }
    const p = songs.find((x) => x.id === id);
    if (p) act.open(p);
  };
  const remove = (items: Project[]) => {
    if (!items.length) return;
    if (inTrash) {
      setQuestion({ title: 'Delete permanently', text: `${items.length === 1 ? `"${items[0].name}"` : songCount(items.length)} and all saved versions will be gone. This cannot be undone.`, action: 'Delete permanently', danger: true, run: () => { setPicked(NONE); void act.purge(items); } });
    } else if (items.length > 1) {
      setQuestion({ title: `Delete ${songCount(items.length)}`, text: 'They move to Recently deleted, where you can restore them.', action: `Delete ${songCount(items.length)}`, danger: true, run: () => { setPicked(NONE); void act.remove(items); } });
    } else { setPicked(NONE); void act.remove(items); }
  };
  const favourite = (items: Project[]) => { void act.favourite(items.map((p) => p.id), !items.every((p) => p.favourite)); };
  const rename = (id: string) => { if (!inTrash) setRenaming(id); };
  const onRenamed = useCallback((name: string | null) => {
    const p = renaming && (renaming === api.current().id ? api.current() : getSong(renaming));
    setRenaming(null);
    if (p && name) void act.rename(p, name);
  }, [renaming, api, act]);
  const star = (id: string) => favourite(byId([id]));
  const openMenu = (id: string, at: DOMRect) => {
    if (!selected.has(id)) setPicked(phone ? NONE : new Set([id]));
    setMenu({ kind: 'song', ids: selected.has(id) ? [...selected] : [id], at });
  };

  // ---------- folders ----------
  const folderTaken = (name: string, except?: string) => {
    const clash = folders.find((f) => f !== except && f.toLowerCase() === name.toLowerCase());
    return clash ? `There is already a folder called "${clash}".` : null;
  };
  const askFolder = (run: (name: string) => void, action = 'Create') => setAsking({ title: 'New folder', label: 'Folder name', value: '', max: LIMITS.folder, action, check: (n) => folderTaken(n), run });
  const newFolder = () => askFolder((name) => { void saveFolders((f) => [...f, name]).then((ok) => { if (!ok) toast('The folder could not be saved.'); }); goTo({ kind: 'folder', name }); });
  const renameFolder = (from: string, name: string | null) => {
    setFolderEdit(null);
    if (!name || name === from) return;
    const clash = folderTaken(name, from);
    if (clash) { toast(clash); return; }
    void act.renameFolder(from, name, songs);
    if (place.kind === 'folder' && place.name === from) setPrefs({ place: { kind: 'folder', name } });
  };
  const folderItems = (name: string): MenuItem[] => [
    { id: 'rename', label: 'Rename', icon: null, run: () => (rail ? setFolderEdit(name) : setAsking({ title: 'Rename folder', label: 'Folder name', value: name, max: LIMITS.folder, action: 'Rename', check: (n) => folderTaken(n, name), run: (n) => renameFolder(name, n) })) },
    { id: 'delete', label: 'Delete folder, keep songs', danger: true, run: () => { void act.deleteFolder(name, songs); if (place.kind === 'folder' && place.name === name) goTo({ kind: 'all' }); } },
  ];

  // ---------- menus ----------
  const again = (kind: MenuKind) => { if (menu) setMenu({ ...menu, kind }); };
  const menuItems = (): MenuItem[] => {
    if (!menu) return [];
    const items = byId(menu.ids), one = items.length === 1 ? items[0] : null;
    if (menu.kind === 'move') {
      const all = (f: string) => items.length > 0 && items.every((p) => p.folder === f);
      return [
        { id: 'none', label: 'No folder', checked: all(''), run: () => { void act.move(items, ''); } },
        ...folders.map((f, i): MenuItem => ({ id: `f:${f}`, label: f, checked: all(f), rule: i === 0, run: () => { void act.move(items, f); } })),
        { id: 'new', label: 'New folder…', rule: true, run: () => askFolder((name) => { void act.move(items, name); }, 'Create and move') },
      ];
    }
    if (menu.kind === 'export') {
      const file = (id: SongFile, label: string): MenuItem => ({ id, label, run: () => { if (one) void act.exportSong(one, id); } });
      return [file('package', 'Package with sound files'), file('json', 'StageWrite song file'), file('midi', 'MIDI file'), file('musicxml', 'MusicXML score'),
        ...(one && formatOf(one) > OLD_FORMAT ? [{ id: 'version-4', label: 'Copy for version 4…', rule: true, run: () => setForOlder(one.id) }] : [])];
    }
    if (inTrash) {
      return [
        { id: 'restore', label: 'Restore', run: () => { void act.restore(items); } },
        { id: 'purge', label: 'Delete permanently…', danger: true, rule: true, run: () => remove(items) },
      ];
    }
    const starred = items.every((p) => p.favourite);
    return [
      ...(one ? [
        { id: 'open', label: 'Open', hint: phone ? undefined : 'Enter', run: () => openSong(one.id) },
        { id: 'rename', label: 'Rename', hint: phone ? undefined : 'F2', run: () => rename(one.id) },
        { id: 'duplicate', label: 'Duplicate', run: () => { void act.duplicate(one).then((id) => { if (id) { setPicked(new Set([id])); list.current?.reveal(id); } }); } },
      ] satisfies MenuItem[] : []),
      { id: 'star', label: starred ? 'Remove from favourites' : 'Add to favourites', run: () => favourite(items) },
      { id: 'move', label: 'Move to folder…', run: () => again('move') },
      one ? { id: 'export', label: 'Export…', run: () => again('export') } : { id: 'backup', label: 'Export backup', run: () => { void act.exportSongs(items); } },
      ...(one ? [{ id: 'history', label: 'Version history…', run: () => setHistoryOf(one.id) }] : []),
      { id: 'delete', label: one ? 'Delete' : `Delete ${songCount(items.length)}…`, hint: phone ? undefined : 'Del', danger: true, rule: true, run: () => remove(items) },
    ];
  };

  const last = useLastStep();
  const selectAll = () => { setPicked(new Set(shown.map((p) => p.id))); if (phone) setPicking(true); };
  useCommands([
    // The open song is not on the screen here, so it is not what Undo changes.
    { id: 'edit.undo', label: last ? `Undo: ${last.what}` : 'Undo', menu: 'Edit', group: 'undo', keys: ['Mod+Z'], enabled: !!last, why: 'nothing was done to songs here yet', run: () => { if (last) void takeBack(last); } },
    { id: 'edit.redo', label: 'Redo', menu: 'Edit', group: 'undo', keys: ['Mod+Shift+Z', 'Mod+Y'], enabled: false, why: 'what is done to songs cannot be redone', run: () => {} },
    { id: 'projects.rename', label: 'Rename song', menu: 'Edit', group: 'songs', keys: ['F2'], hidden: true, enabled: chosen.length === 1 && !inTrash, run: () => rename(chosen[0].id) },
    { id: 'projects.delete', label: 'Delete selected songs', menu: 'Edit', group: 'songs', keys: ['Delete'], hidden: true, enabled: chosen.length > 0, run: () => remove(chosen) },
    { id: 'projects.all', label: 'Select all songs', menu: 'Edit', group: 'songs', keys: ['Mod+A'], hidden: true, enabled: shown.length > 0, run: selectAll },
  ]);

  const exportUnreadable = async () => {
    const outcome = await saveFile(JSON.stringify(await unreadableDump(), null, 1), 'stagewrite-unreadable', FILE_KINDS.json);
    if (outcome !== 'cancelled') toast(`Unreadable songs ${outcome}. Nothing has been removed from this browser.`);
  };

  const barButton = (kind: MenuKind, label: string) => <button type="button" className="btn ghost" aria-haspopup="menu" onClick={(e) => setMenu({ kind, ids: chosen.map((p) => p.id), at: e.currentTarget.getBoundingClientRect() })}>{label}</button>;
  const counts: Record<string, number> = { all: songs.length, favourites: songs.reduce((n, p) => n + (p.favourite ? 1 : 0), 0), trash: trash.length };
  const inFolder = useMemo(() => { const n = new Map<string, number>(); for (const p of songs) n.set(p.folder, (n.get(p.folder) ?? 0) + 1); return n; }, [songs]);
  const placeName = place.kind === 'folder' ? place.name : PLACES.find((x) => x.kind === place.kind)!.label;
  const searching = !!search.trim();
  const older = forOlder && songs.find((p) => p.id === forOlder);

  const viewSeg = <Seg label="View" value={prefs.layout} onChange={(layout) => setPrefs({ layout })} options={[{ value: 'list', label: 'List' }, { value: 'grid', label: 'Grid' }]} />;
  const sortItems: MenuItem[] = SORT_NAMES.map(([by, label], i) => ({ id: `sort-${by}`, label: `Sort by ${label.toLowerCase()}`, checked: prefs.sort.by === by, rule: i === 0, run: () => setPrefs({ sort: { by, down: prefs.sort.by === by ? !prefs.sort.down : by !== 'name' && by !== 'key' && by !== 'metre' } satisfies Sort }) }));
  const moreItems: MenuItem[] = [
    { id: 'import', label: 'Import…', run: () => openDialog('import') },
    { id: 'backup', label: 'Back up all', disabled: !songs.length, run: () => { void act.backUpAll(); } },
    { id: 'backup-sound', label: 'Back up all with sound', disabled: !songs.length, run: () => { void act.backUpWithSound(); } },
    { id: 'pick', label: 'Select songs', disabled: !shown.length, run: () => setPicking(true) },
    ...(place.kind === 'recent' || inTrash || (!phone && prefs.layout === 'list') ? [] : sortItems),
  ];

  return (
    <div className="pj">
      {rail && (
        <nav className="pj-rail" aria-label="Song folders">
          <ul>
            {PLACES.map(({ kind, label, Icon }) => (
              <RailItem key={kind} on={place.kind === kind} label={label} count={counts[kind]} icon={<Icon size={15} />} onGo={() => goTo({ kind })}
                onDrop={kind === 'favourites' ? (ids) => { void act.favourite(ids, true); toast(`${songCount(ids.length)} added to favourites`); } : undefined} />
            ))}
          </ul>
          <div className="pj-rail-head"><h2>Folders</h2><button type="button" className="icon-btn" aria-label="New folder" title="New folder" onClick={newFolder}><IconPlus size={15} /></button></div>
          {folders.length ? (
            <ul>
              {folders.map((f) => (folderEdit === f
                ? <li key={f} className="pj-rail-item editing"><IconFolder size={15} /><InlineName value={f} max={LIMITS.folder} label="Folder name" onDone={(n) => renameFolder(f, n)} /></li>
                : <RailItem key={f} on={place.kind === 'folder' && place.name === f} label={f} count={inFolder.get(f) ?? 0} icon={<IconFolder size={15} />} menu={folderItems(f)}
                  onGo={() => goTo({ kind: 'folder', name: f })} onRename={() => setFolderEdit(f)} onDrop={(ids) => { void act.move(songs.filter((p) => ids.includes(p.id)), f); }} />))}
            </ul>
          ) : <p className="pj-hint">Make a folder, then drag songs into it.</p>}
        </nav>
      )}

      <section className="pj-main" aria-label={placeName}>
        <header className="pj-bar">
          <h1 className="sr-only">Projects</h1>
          <div className="pj-search">
            <IconSearch size={15} />
            <input type="search" className="input" placeholder="Name, lyrics or chord" aria-label="Search songs" value={query} onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'ArrowDown' && shown.length) { e.preventDefault(); list.current?.focus(); list.current?.reveal(shown[0].id); setPicked(new Set([shown[0].id])); } if (e.key === 'Escape' && query) { e.preventDefault(); setQuery(''); } }} />
            {query && <button type="button" className="icon-btn" aria-label="Clear search" onClick={() => setQuery('')}><IconX size={14} /></button>}
          </div>
          {!rail && (
            <div className="pj-place">
              <select className="select" aria-label="Show" value={here} onChange={(e) => { const v = e.target.value; goTo(v.startsWith('folder:') ? { kind: 'folder', name: v.slice(7) } : { kind: v as 'all' }); }}>
                {PLACES.map((x) => <option key={x.kind} value={x.kind}>{x.label}</option>)}
                {folders.length > 0 && <optgroup label="Folders">{folders.map((f) => <option key={f} value={`folder:${f}`}>{f}</option>)}</optgroup>}
              </select>
              <MenuButton label="Folder actions" items={[{ id: 'new', label: 'New folder…', run: newFolder }, ...(place.kind === 'folder' ? folderItems(place.name).map((m, i) => ({ ...m, rule: i === 0 })) : [])]}><IconFolder size={16} /></MenuButton>
            </div>
          )}
          <span className="pj-grow" />
          {!phone && viewSeg}
          {rail && <><button type="button" className="btn ghost" disabled={!songs.length} onClick={() => { void act.backUpAll(); }}>Back up all</button><button type="button" className="btn ghost" onClick={() => openDialog('import')}>Import</button></>}
          {(!rail || prefs.layout === 'grid') && <MenuButton label="More" items={rail ? sortItems.map((m) => ({ ...m, rule: false })) : moreItems}><IconMore size={16} /></MenuButton>}
          <button type="button" className="btn" onClick={() => openDialog('new')}>{rail ? 'New from template' : 'Templates'}</button>
          <button type="button" className="btn primary" onClick={() => { void act.start(withPlayers(newProject())); }}>New</button>
          {!phone && <button type="button" className="btn" onClick={() => { void act.start(withPlayers(emptyProject())); }}>New empty</button>}
        </header>

        {unreadable > 0 && (
          <div className="pj-strip" role="status">
            <p>{songCount(unreadable)} could not be read{damaged.length ? `: ${damaged.map((s) => s.name).join(', ')}` : ''}. {unreadable === 1 ? 'It is' : 'They are'} still stored in this browser, untouched.</p>
            {damaged.filter((s) => s.versions).map((s) => <button key={s.id} type="button" className="btn" onClick={() => setHistoryOf(s.id)}>{damaged.length === 1 ? 'Versions' : `Versions of ${s.name}`}</button>)}
            <button type="button" className="btn" onClick={() => { void exportUnreadable(); }}>Export {unreadable === 1 ? 'it' : 'them'}</button>
          </div>
        )}
        {inTrash && shown.length > 0 && <div className="pj-strip"><p>Deleted songs stay here until you delete them permanently.</p><button type="button" className="btn" onClick={() => remove(shown)}>{searching ? 'Delete these' : 'Empty'}…</button></div>}

        {shown.length ? (
          <SongList ref={list} songs={shown} where={where} deletedAt={deletedAt} layout={phone ? 'list' : prefs.layout} compact={phone} picking={picking} sort={place.kind === 'recent' || inTrash ? null : prefs.sort} onSort={(sort) => setPrefs({ sort })}
            selected={selected} onSelect={setPicked} openId={open.id} renaming={renaming} onRenamed={onRenamed} onOpen={openSong} onStar={star} onRename={rename} onDelete={() => remove(chosen)} onMenu={openMenu} />
        ) : (
          <div className="pj-empty">
            {searching ? (
              <>
                <h2>No match for "{search.trim()}"{place.kind === 'all' ? '' : ` in ${placeName}`}</h2>
                <p>Search looks at names, folders, lyrics, project notes and chord names such as Dm7.</p>
                <div><button type="button" className="btn" onClick={() => setQuery('')}>Clear search</button>{place.kind !== 'all' && <button type="button" className="btn" onClick={() => goTo({ kind: 'all' })}>Search all songs</button>}</div>
              </>
            ) : place.kind === 'folder' ? <><h2>"{place.name}" is empty</h2><p>{rail ? 'Drag songs onto the folder, or use Move to folder in a song\'s menu.' : 'Use Move to folder in a song\'s menu.'}</p><div><button type="button" className="btn" onClick={() => goTo({ kind: 'all' })}>Show all songs</button></div></>
              : place.kind === 'favourites' ? <><h2>No favourites yet</h2><p>Mark a song with the star, or from its menu, to find it here.</p></>
                : inTrash ? <><h2>Nothing deleted</h2><p>Songs you delete wait here, so you can bring them back.</p></>
                  : (
                    <>
                      <h2>No songs yet</h2>
                      <p>A song is saved here as soon as you change something in it. You can also start from a template, or bring in a MIDI, MusicXML or backup file, or the stems of a song from another program.</p>
                      <p>Songs are kept only in this browser, on this device. A backup keeps them safe elsewhere.</p>
                      <div><button type="button" className="btn" onClick={() => openDialog('new')}>New from template</button><button type="button" className="btn" onClick={() => openDialog('import')}>Import</button></div>
                    </>
                  )}
          </div>
        )}

        <footer className={`pj-foot ${chosen.length || picking ? 'chosen' : ''}`}>
          <span role="status">{chosen.length ? `${chosen.length.toLocaleString('en-GB')} selected` : picking ? 'Choose songs' : `${songCount(shown.length)}${searching ? ' found' : ''}`}</span>
          {chosen.length > 0 && (inTrash ? (
            <>
              <button type="button" className="btn ghost" onClick={() => { setPicked(NONE); void act.restore(chosen); }}>Restore</button>
              <button type="button" className="btn ghost danger" onClick={() => remove(chosen)}>Delete permanently</button>
            </>
          ) : (
            <>
              {chosen.length === 1 && !phone && <button type="button" className="btn ghost" onClick={() => openSong(chosen[0].id)}>Open</button>}
              {barButton('move', phone ? 'Move' : 'Move to folder')}
              {!phone && <button type="button" className="btn ghost" onClick={() => favourite(chosen)}>{chosen.every((p) => p.favourite) ? 'Unfavourite' : 'Favourite'}</button>}
              {chosen.length === 1 ? barButton('export', 'Export') : <button type="button" className="btn ghost" onClick={() => { void act.exportSongs(chosen); }}>{phone ? 'Export' : 'Export backup'}</button>}
              <button type="button" className="btn ghost danger" onClick={() => remove(chosen)}>Delete</button>
              {!phone && <button type="button" className="icon-btn" aria-label="More actions" aria-haspopup="menu" onClick={(e) => setMenu({ kind: 'song', ids: chosen.map((p) => p.id), at: e.currentTarget.getBoundingClientRect() })}><IconMore size={16} /></button>}
            </>
          ))}
          {picking && <>{chosen.length < shown.length && !chosen.length && <button type="button" className="btn ghost" onClick={selectAll}>Select all</button>}<button type="button" className="btn ghost" onClick={() => { setPicking(false); setPicked(NONE); }}>Done</button></>}
        </footer>
      </section>

      {menu && <MenuPopup key={menu.kind} items={menuItems()} anchor={menu.at} label={menu.kind === 'move' ? 'Move to folder' : menu.kind === 'export' ? 'Export' : 'Song actions'} onClose={(refocus) => { setMenu(null); if (refocus) list.current?.focus(); }} />}
      <NameDialog request={asking} onClose={() => setAsking(null)} />
      <ConfirmDialog question={question} onClose={() => setQuestion(null)} />
      <Dialog open={!!historyOf} onClose={() => setHistoryOf(null)} title="Version history" size="wide">
        {historyOf && <HistoryPanel songId={historyOf} onClose={() => setHistoryOf(null)} />}
      </Dialog>
      <Dialog open={!!older} onClose={() => setForOlder(null)} title={older ? `"${older.name}" for version 4` : ''}>
        {older && <div className="dialog-body"><ForVersion4 song={older} /></div>}
      </Dialog>
    </div>
  );
}

interface RailProps { on: boolean; label: string; count?: number; icon: ReactNode; menu?: MenuItem[]; onGo: () => void; onRename?: () => void; onDrop?: (ids: string[]) => void }
function RailItem({ on, label, count, icon, menu, onGo, onRename, onDrop }: RailProps) {
  const [over, setOver] = useState(false);
  const accepts = (e: DragEvent) => !!onDrop && e.dataTransfer.types.includes(DRAG_TYPE);
  return (
    <li className={`pj-rail-item ${on ? 'on' : ''} ${over ? 'over' : ''}`}
      onDragOver={(e) => { if (accepts(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
      onDrop={(e) => { setOver(false); if (!accepts(e)) return; e.preventDefault(); try { onDrop!(JSON.parse(e.dataTransfer.getData(DRAG_TYPE)) as string[]); } catch { /* not ours */ } }}>
      <button type="button" className="pj-rail-go" aria-current={on ? 'page' : undefined} onClick={onGo} onDoubleClick={onRename}
        onKeyDown={(e) => { if (e.key === 'F2' && onRename) { e.preventDefault(); onRename(); } }}>
        {icon}<span className="pj-rail-name" title={label}>{label}</span>{!!count && <span className="mono pj-rail-count">{count.toLocaleString('en-GB')}</span>}
      </button>
      {menu && <MenuButton label={`Actions for folder ${label}`} items={menu}><IconMore size={14} /></MenuButton>}
    </li>
  );
}
