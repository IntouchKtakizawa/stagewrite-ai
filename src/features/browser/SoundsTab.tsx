import { useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useStudio } from '../../app/studio';
import { engine } from '../../audio/engine';
import { isDrumLoop, isShot, STARTER, type StarterSound } from '../../audio/loops/starter';
import { tempoOf } from '../../music/tempo';
import { IconFolder, IconMore, IconPlay, IconSearch, IconStar, IconStop, IconX } from '../../components/Icons';
import { MenuButton, type MenuItem } from '../../components/Menu';
import { NumberField } from '../../components/NumberField';
import { Dialog, Switch } from '../../components/ui';
import { onAssets, renameAsset, storageRoom, type Room } from '../../state/assets';
import { describeUses, findUsage } from '../../state/usage';
import { chopSample, openInSampler } from '../sampler/actions';
import { addFolder, CATEGORIES, changeSound, deleteSound, importSounds, keyOfSound, refreshLibrary, renameFolder, saidOf, SOUND_DRAG, tempoOfSound, touchSound, useLibrary, type Category, type Sound } from '../sampler/library';
import { keyName, sayImport, useFacts, useRested } from '../sampler/patch';
import { hearSound, keyAt } from '../sampler/inTime';
import { placeFromBrowser, sameSong } from '../sampler/place';
import { setInTime, setPreviewLevel, stopPreview, usePreview } from '../sampler/preview';
import { FileButton } from '../sampler/shared';
import { dragId, hearStarter, placeStarter, starterAsset, toggleStarter, useStarterMarks } from '../sampler/starterSounds';
import { useSoundDrop } from '../sampler/useSoundDrop';
import { pitchName } from '../pianoroll/names';
import { ConfirmDialog, NameDialog, type NameRequest, type Question } from '../projects/NameDialog';
import { factsOf, fitsSong, matches, parseSearch, starterCategory, starterFacts, starterFits } from './search';
import './sounds.css';

type Sort = 'new' | 'used' | 'name';
const NO_CATEGORY = 'none';
const size = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes >= 1e6 ? `${(bytes / 1e6).toFixed(bytes >= 1e7 ? 0 : 1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} kB`);
const clock = (s: number) => (s < 10 ? `${s.toFixed(1)} s` : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`);

/** The user's own sounds: found, heard, sorted, and put into the song. */
export function SoundsTab() {
  const studio = useStudio(), { toast, api, flats } = studio, { state, sounds, folders } = useLibrary(), preview = usePreview(), marks = useStarterMarks();
  const [query, setQuery] = useState(''), search = useDeferredValue(query.trim().toLowerCase());
  const [category, setCategory] = useState(''), [folder, setFolder] = useState(''), [starred, setStarred] = useState(false), [fits, setFits] = useState(false), [sort, setSort] = useState<Sort>('new');
  const [active, setActive] = useState<string | null>(null), [open, setOpen] = useState<string | null>(null), [busy, setBusy] = useState<{ done: number; of: number } | null>(null);
  const [ask, setAsk] = useState<NameRequest | null>(null), [question, setQuestion] = useState<Question | null>(null), [inUse, setInUse] = useState<{ name: string; lines: string[]; complete: boolean } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  // Nobody can stop a sound whose button has gone.
  useEffect(() => stopPreview, []);

  const inFolder = folders.includes(folder) ? folder : '', terms = useMemo(() => parseSearch(search), [search]);
  const at = engine.tick, bpm = tempoOf(studio.project).bpmAt(at), { tonic, mode } = keyAt(studio.project, at), song = useMemo(() => ({ bpm, key: { tonic, mode } }), [bpm, tonic, mode]);
  // A folder holds only what the user has put there.
  const starter = useMemo(() => (inFolder || category === NO_CATEGORY ? [] : STARTER.filter((l) => (!category || starterCategory(l) === category || (category === 'Drums' && 'sound' in l && 'drum' in l.sound)) && (!starred || marks.fav.includes(l.id)) && (sort !== 'used' || marks.used[l.id]) && (!fits || starterFits(l, song.bpm)) && matches(terms, starterFacts(l, song.key)))
    .sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'used' ? marks.used[b.id] - marks.used[a.id] : 0))), [inFolder, category, starred, sort, fits, song, terms, marks]);
  const shown = useMemo(() => {
    const found = sounds.filter(({ info, meta }) => (!category || (category === NO_CATEGORY ? !meta.category : meta.category === category)) && (!inFolder || meta.folder === inFolder) && (!starred || meta.favourite) && (sort !== 'used' || meta.used > 0)
      && (!fits || fitsSong({ info, meta }, song)) && matches(terms, factsOf({ info, meta })));
    return sort === 'name' ? found.sort((a, b) => a.info.name.localeCompare(b.info.name, undefined, { numeric: true })) : sort === 'used' ? found.sort((a, b) => b.meta.used - a.meta.used) : found;
  }, [sounds, terms, category, inFolder, starred, sort, fits, song]);
  const filtered = !!(search || category || inFolder || starred || fits || sort === 'used'), ids = [...shown.map((s) => s.info.id), ...starter.map(dragId)], tab = active && ids.includes(active) ? active : ids[0] ?? null;
  const showAll = () => { setQuery(''); setCategory(''); setFolder(''); setStarred(false); setFits(false); setSort('new'); };

  const take = async (files: File[]) => {
    setBusy({ done: 0, of: files.length });
    try {
      const r = await importSounds(files, inFolder ? { folder: inFolder } : {}, (done) => setBusy({ done, of: files.length }));
      sayImport(toast, r);
      const first = r.added[0] ?? r.known[0];
      if (first) { setActive(first.id); if (filtered && !inFolder) { setQuery(''); setCategory(''); setStarred(false); setFits(false); setSort('new'); } }
    } finally { setBusy(null); }
  };
  const { on: over, drop } = useSoundDrop((d) => { if (d.files) void take(d.files); }, true);
  const say = (work: Promise<unknown>, wrong: string) => { work.catch(() => toast(wrong)); };

  const play = (s: Sound) => {
    setActive(s.info.id);
    if (preview.id === s.info.id) { stopPreview(); return; }
    void hearSound(s.info.id, () => api.current()).then((ok) => { if (ok) void touchSound(s.info.id); else toast(`“${s.info.name}” cannot be played. The file may be damaged.`); });
  };
  const toTimeline = ({ info }: Sound) => { void placeFromBrowser(studio, info.id, engine.tick, studio.track?.kind === 'audio' ? studio.track.id : null); };
  const rename = ({ info }: Sound) => setAsk({ title: 'Rename sound', label: 'Name', value: info.name, max: 120, action: 'Rename', run: (name) => say(renameAsset(info.id, name), 'The sound could not be renamed.') });
  const remove = async ({ info }: Sound) => {
    const { uses, complete } = await findUsage([info.id], [api.current()], api.states()), used = uses.get(info.id) ?? [];
    if (used.length || !complete) { setInUse({ name: info.name, lines: describeUses(used), complete }); return; }
    setQuestion({
      title: 'Delete sound', text: `Delete “${info.name}”? No song uses it. This frees ${size(info.size)} and cannot be undone.`, action: 'Delete', danger: true,
      run: () => {
        if (preview.id === info.id) stopPreview();
        deleteSound(info.id, api.current(), api.states()).then((r) => { if (r.done) toast(`Deleted “${info.name}”`); else setInUse({ name: info.name, lines: describeUses(r.uses.get(info.id) ?? []), complete: r.complete }); }, (e: unknown) => toast(e instanceof Error && e.message.startsWith('StageWrite') ? e.message : 'The sound could not be deleted.'));
      },
    });
  };
  const menu = (s: Sound): MenuItem[] => [
    { id: 'time', label: 'Add to timeline', hint: 'At the playhead', run: () => toTimeline(s) },
    { id: 'sampler', label: 'Open in sampler', run: () => openInSampler(s.info.id) },
    { id: 'chop', label: 'Chop into pads', run: () => chopSample(s.info.id) },
    { id: 'details', label: 'Details', rule: true, run: () => { setActive(s.info.id); setOpen(s.info.id); } },
    { id: 'rename', label: 'Rename…', run: () => rename(s) },
    { id: 'delete', label: 'Delete…', danger: true, run: () => void remove(s) },
  ];
  const newFolder = (then?: (name: string) => void) => setAsk({ title: 'New folder', label: 'Name', value: '', max: 40, action: 'Create', check: (n) => (folders.includes(n) ? 'There is a folder with this name.' : null), run: (name) => { say(addFolder(name).then(() => then?.(name)), 'The folder could not be created.'); } });
  const folderMenu: MenuItem[] = [
    { id: 'new', label: 'New folder…', run: () => newFolder(setFolder) },
    { id: 'rename', label: inFolder ? `Rename “${inFolder}”…` : 'Rename folder…', disabled: !inFolder, why: inFolder ? undefined : 'Choose a folder first.', run: () => setAsk({ title: 'Rename folder', label: 'Name', value: inFolder, max: 40, action: 'Rename', check: (n) => (n !== inFolder && folders.includes(n) ? 'There is a folder with this name.' : null), run: (name) => say(renameFolder(inFolder, name).then(() => setFolder(name)), 'The folder could not be renamed.') }) },
    { id: 'drop', label: inFolder ? `Remove “${inFolder}”` : 'Remove folder', hint: 'Keeps its sounds', disabled: !inFolder, why: inFolder ? undefined : 'Choose a folder first.', run: () => say(renameFolder(inFolder, '').then(() => setFolder('')), 'The folder could not be removed.') },
  ];

  const onKey = (e: KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key], row = (e.target as Element).closest<HTMLElement>('[data-row]');
    if (!by || !row || !(e.target as Element).closest('.snd-row')) return;
    e.preventDefault();
    const next = ids[ids.indexOf(row.dataset.row!) + by];
    if (!next) return;
    setActive(next);
    // The same button in the next row.
    const which = (e.target as HTMLElement).dataset.part ?? 'name';
    list.current?.querySelector<HTMLElement>(`[data-row="${next}"] [data-part="${which}"]`)?.focus();
  };

  return (
    <div className={`snd ${over ? 'over' : ''}`} {...drop}>
      <div className="snd-top">
        <div className="snd-search"><IconSearch size={14} /><input className="input" type="search" aria-label="Search your sounds" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />{query && <button type="button" className="icon-btn" aria-label="Clear the search" onClick={() => setQuery('')}><IconX size={13} /></button>}</div>
        <FileButton label={busy ? `${busy.done} of ${busy.of}` : 'Import'} multiple busy={!!busy} onFiles={(f) => void take(f)} />
      </div>
      <div className="snd-filters">
        <select className="select" aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">All categories</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}<option value={NO_CATEGORY}>Not sorted</option></select>
        <select className="select" aria-label="Order" value={sort} onChange={(e) => setSort(e.target.value as Sort)}><option value="new">Newest first</option><option value="used">Recently used</option><option value="name">By name</option></select>
        <span className="snd-folder"><select className="select" aria-label="Folder" value={inFolder} onChange={(e) => setFolder(e.target.value)}><option value="">All folders</option>{folders.map((f) => <option key={f}>{f}</option>)}</select><MenuButton items={folderMenu} label="Folder actions"><IconFolder size={15} /></MenuButton></span>
        <button type="button" className={`snd-star ${starred ? 'on' : ''}`} aria-pressed={starred} onClick={() => setStarred(!starred)}><IconStar size={14} filled={starred} />Favourites</button>
        <button type="button" className={`snd-star ${fits ? 'on' : ''}`} aria-pressed={fits} title="Near the tempo of the song, and in a key that goes with it" onClick={() => setFits(!fits)}>Fits this song</button>
      </div>

      <div ref={list} className="snd-scroll" onKeyDown={onKey}>
      {state === 'loading' ? <div className="pane-loading" role="status">Loading your sounds…</div>
        : state === 'failed' ? <div className="snd-none" role="alert"><p>Your sounds could not be read. Close other StageWrite tabs and load the page again. Nothing has been deleted.</p></div>
          : !shown.length ? (filtered && starter.length ? null :
            <div className="snd-none">
              {filtered ? <><p>No sound fits.</p><button type="button" className="btn" onClick={showAll}>Show all</button></> : <><p>Your recordings and the audio files you import live here. Drop files anywhere in this list.</p><p className="muted">They stay on this device.</p></>}
            </div>
          ) : (
            <ul className="snd-list" aria-label="Your sounds">
              {shown.map((s) => {
                const { info, meta } = s, tempo = tempoOfSound(meta), key = keyOfSound(meta), on = preview.id === info.id, t = info.id === tab ? 0 : -1;
                return (
                  <li key={info.id} data-row={info.id} data-sound={info.id} className={open === info.id ? 'open' : ''}>
                    <div className={`snd-row ${on ? 'playing' : ''}`} draggable onDragStart={(e) => { e.dataTransfer.setData(SOUND_DRAG, info.id); e.dataTransfer.effectAllowed = 'copy'; }}>
                      <button type="button" className="icon-btn" data-part="play" tabIndex={t} aria-label={`${on ? 'Stop' : 'Play'} ${info.name}`} onClick={() => play(s)}>{on ? <IconStop size={14} /> : <IconPlay size={14} />}</button>
                      <button type="button" className="snd-name" data-part="name" tabIndex={t} aria-expanded={open === info.id} title={`${info.name}. Drag it to the timeline, the sampler or a pad`} onClick={() => { setActive(info.id); setOpen(open === info.id ? null : info.id); }}>
                        <span>{info.name}</span>
                        <small className="mono">{[clock(info.seconds), tempo && `${tempo.estimated ? '≈ ' : ''}${tempo.bpm} BPM`, key && `${key.estimated ? '≈ ' : ''}${keyName(key, flats)}`].filter(Boolean).join('  ')}</small>
                      </button>
                      <button type="button" className={`icon-btn snd-fav ${meta.favourite ? 'on' : ''}`} data-part="star" tabIndex={t} aria-pressed={meta.favourite} aria-label={`Favourite, ${info.name}`} onClick={() => say(changeSound(info.id, (m) => ({ favourite: !m.favourite })), 'This could not be saved.')}><IconStar size={14} filled={meta.favourite} /></button>
                      <MenuButton items={menu(s)} label={`Actions for ${info.name}`}><IconMore size={15} /></MenuButton>
                    </div>
                    {open === info.id && <Details sound={s} folders={folders} onNewFolder={() => newFolder((name) => say(changeSound(info.id, () => ({ folder: name })), 'This could not be saved.'))} />}
                  </li>
                );
              })}
            </ul>
          )}
      {starter.length > 0 && <>
        <p className="snd-head" aria-hidden>Comes with StageWrite</p>
        <ul className="snd-list" aria-label="Comes with StageWrite">
          {starter.map((l) => <StarterRow key={l.id} loop={l} tab={dragId(l) === tab} playing={preview.id === dragId(l)} fav={marks.fav.includes(l.id)} onPlay={() => { setActive(dragId(l)); if (preview.id === dragId(l)) { stopPreview(); return; } void hearStarter(l, () => api.current()).then((ok) => { if (!ok) toast(`“${l.name}” could not be played.`); }); }} />)}
        </ul>
      </>}
      </div>
      <Foot count={sounds.length} bytes={sounds.reduce((n, s) => n + s.info.size, 0)} level={preview.level} inTime={preview.inTime} />
      <NameDialog request={ask} onClose={() => setAsk(null)} />
      <ConfirmDialog question={question} onClose={() => setQuestion(null)} />
      <Dialog open={!!inUse} onClose={() => setInUse(null)} title={inUse?.lines.length ? 'This sound is in use' : 'This sound was not deleted'}>
        {inUse && (
          <>
            <div className="dialog-body">
              {inUse.lines.length > 0 && <><p>“{inUse.name}” cannot be deleted, because these need it:</p><ul className="snd-uses">{inUse.lines.map((l) => <li key={l}>{l}</li>)}</ul></>}
              {!inUse.complete && <p>Not every song could be checked, so it is not certain that nothing needs “{inUse.name}”. Close other StageWrite tabs, load the page again and try once more.</p>}
            </div>
            <footer className="dialog-foot"><button type="button" className="btn primary" data-autofocus onClick={() => setInUse(null)}>Close</button></footer>
          </>
        )}
      </Dialog>
    </div>
  );
}

const LINE: Record<StarterSound['kind'], string> = { Drums: 'Drums', Percussion: 'Percussion', Bass: 'Bass', Chords: 'Chords', Melody: 'Melody', 'One-shots': 'One-shot' };
/** A loop goes into the song as notes, which can be changed there, or as audio. */
function StarterRow({ loop: l, tab, playing, fav, onPlay }: { loop: StarterSound; tab: boolean; playing: boolean; fav: boolean; onPlay: () => void }) {
  const studio = useStudio(), t = tab ? 0 : -1, add = (asAudio = false) => { void placeStarter(studio, l, engine.tick, null, asAudio); };
  /** The sampler plays files, so it becomes one first. */
  const open = (then: (id: string) => void) => { const { api, toast } = studio, song = api.current(); void starterAsset(l, song, engine.tick).then(async ({ id }) => { await refreshLibrary(); if (sameSong(studio, song.id)) then(id); }).catch(() => toast(`“${l.name}” could not be made. There may be no room left on this device.`, undefined, true)); };
  const sampler: MenuItem = { id: 'sampler', label: 'Open in sampler', run: () => open(openInSampler) };
  const items: MenuItem[] = isShot(l) ? [{ id: 'add', label: 'Add to timeline', hint: 'At the playhead', run: () => add() }, sampler]
    : [{ id: 'add', label: isDrumLoop(l) ? 'Add as a pattern' : 'Add as notes', hint: 'At the bar of the playhead', run: () => add() }, { id: 'audio', label: 'Add as audio', hint: 'At the playhead', run: () => add(true) }, sampler, { id: 'chop', label: 'Chop into pads', run: () => open(chopSample) }];
  return (
    <li data-row={dragId(l)} data-loop={l.id}>
      <div className={`snd-row ${playing ? 'playing' : ''}`} draggable onDragStart={(e) => { e.dataTransfer.setData(SOUND_DRAG, dragId(l)); e.dataTransfer.effectAllowed = 'copy'; }}>
        <button type="button" className="icon-btn" data-part="play" tabIndex={t} aria-label={`${playing ? 'Stop' : 'Play'} ${l.name}`} onClick={onPlay}>{playing ? <IconStop size={14} /> : <IconPlay size={14} />}</button>
        <button type="button" className="snd-name" data-part="name" tabIndex={t} title={`Hear ${l.name}. Double-click to add it to the song, or drag it to the timeline, the sampler or a pad`} onClick={onPlay} onDoubleClick={() => add()}>
          <span>{l.name}</span>
          <small className="mono">{[LINE[l.kind], l.style, !isShot(l) && (l.bars === 1 ? '1 bar' : `${l.bars} bars`)].filter(Boolean).join('  ')}</small>
        </button>
        <button type="button" className={`icon-btn snd-fav ${fav ? 'on' : ''}`} data-part="star" tabIndex={t} aria-pressed={fav} aria-label={`Favourite, ${l.name}`} onClick={() => toggleStarter(l.id)}><IconStar size={14} filled={fav} /></button>
        <MenuButton items={items} label={`Actions for ${l.name}`}><IconMore size={15} /></MenuButton>
      </div>
    </li>
  );
}

/** What a file says about its sound, in a line. */
const fileLine = ({ root, loop, cues, bpm }: ReturnType<typeof saidOf>, flats: boolean) => [bpm && `${bpm} BPM`, root !== undefined && `root note ${pitchName(Math.floor(root), flats)}`, loop && 'a loop', cues && (cues.length === 1 ? '1 marker' : `${cues.length} markers`)].filter(Boolean).join(', ');

const KEYS = (['major', 'minor'] as const).flatMap((mode) => Array.from({ length: 12 }, (_, tonic) => ({ tonic, mode })));

function Details({ sound: { info, meta }, folders, onNewFolder }: { sound: Sound; folders: string[]; onNewFolder: () => void }) {
  const { api, toast, flats } = useStudio(), { busy } = useFacts(info.id), tempo = tempoOfSound(meta), key = keyOfSound(meta), heard = meta.heard?.tempo;
  const [uses, setUses] = useState<string[] | null>(null);
  useEffect(() => { let gone = false; void findUsage([info.id], [api.current()], api.states()).then((u) => { if (!gone) setUses([...describeUses(u.uses.get(info.id) ?? []), ...(u.complete ? [] : ['Not every song could be checked'])]); }); return () => { gone = true; }; }, [info.id, api]);
  const change = (c: Parameters<typeof changeSound>[1]) => { changeSound(info.id, c).catch(() => toast('This could not be saved. There may be no room left on this device.')); };
  const [bpm, setBpm] = useRested(tempo?.bpm ?? 0, (v) => change(() => ({ bpm: v })));
  const others = [...new Set([...(meta.bpm !== null && heard ? [heard.bpm] : []), ...(heard?.alternatives ?? [])])].filter((b) => b !== tempo?.bpm);
  return (
    <div className="snd-details">
      <label><span>Category</span><select className="select" value={meta.category} onChange={(e) => { const category = e.target.value as Category | ''; change(() => ({ category })); }}><option value="">Not sorted</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></label>
      <label><span>Folder</span><select className="select" value={meta.folder} onChange={(e) => { const folder = e.target.value; if (folder === '\n') onNewFolder(); else change(() => ({ folder })); }}><option value="">None</option>{folders.map((f) => <option key={f}>{f}</option>)}<option value={'\n'}>New folder…</option></select></label>
      <label><span>Tags</span><input key={meta.tags.join()} className="input" defaultValue={meta.tags.join(', ')} placeholder="dark, vinyl" onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} onBlur={(e) => { const tags = [...new Set(e.target.value.split(',').map((t) => t.trim()).filter(Boolean))]; if (tags.join() !== meta.tags.join()) change(() => ({ tags })); }} /></label>
      <div className="snd-prop"><span>Tempo</span><span>
        {busy ? <em role="status">Listening…</em> : <><NumberField value={bpm} min={0} max={400} step={0.01} coarse={1} label="Tempo of the sound in beats a minute" format={(v) => (v ? String(Math.round(v * 100) / 100) : 'None')} onChange={(v) => { if (v >= 20) setBpm(v); }} /> BPM</>}
        {!busy && tempo?.estimated && <small>Estimated{(heard?.confidence ?? 1) < 0.5 ? ', not sure' : ''}. Change it if it is wrong.</small>}
        {!busy && !tempo && <small>No steady beat was found.</small>}
        {!busy && others.length > 0 && <small>Or {others.map((b) => <button key={b} type="button" onClick={() => change(() => ({ bpm: b }))} aria-label={`Set the tempo to ${b}`}>{b}</button>)}</small>}
      </span></div>
      <div className="snd-prop"><span>Key</span><span>
        <select className="select" aria-label="Key of the sound" disabled={busy} value={key ? `${key.tonic} ${key.mode}` : ''} onChange={(e) => { const k = KEYS.find((x) => `${x.tonic} ${x.mode}` === e.target.value) ?? null; change(() => ({ key: k })); }}><option value="">{meta.heard?.key ? 'Use the estimate' : 'Not known'}</option>{KEYS.map((k) => <option key={`${k.tonic} ${k.mode}`} value={`${k.tonic} ${k.mode}`}>{keyName(k, flats)}</option>)}</select>
        {!busy && key?.estimated && <small>Estimated{(meta.heard?.key?.confidence ?? 1) < 0.5 ? ', not sure' : ''}. Change it if it is wrong.</small>}
      </span></div>
      {meta.said && fileLine(meta.said, flats) && <div className="snd-prop"><span>In the file</span><span>
        <span className="snd-said">{fileLine(meta.said, flats)}</span>
        <small>{meta.ignored ? 'Not used.' : 'Used for the tempo, the sampler and the cuts.'}<button type="button" onClick={() => change((m) => ({ ignored: !m.ignored }))}>{meta.ignored ? 'Use it' : 'Ignore it'}</button></small>
      </span></div>}
      <p className="mono">{[clock(info.seconds), `${(info.sampleRate / 1000).toFixed(1)} kHz`, info.channels === 1 ? 'Mono' : info.channels === 2 ? 'Stereo' : `${info.channels} channels`, size(info.size)].join(', ')}</p>
      <p>Added {new Date(info.created).toLocaleDateString(undefined, { dateStyle: 'medium' })}. {uses === null ? 'Looking for songs that use it…' : uses.length ? 'Used in:' : 'No song uses it.'}</p>
      {!!uses?.length && <ul className="snd-uses">{uses.map((u) => <li key={u}>{u}</li>)}</ul>}
    </div>
  );
}

function Foot({ count, bytes, level, inTime }: { count: number; bytes: number; level: number; inTime: boolean }) {
  const [room, setRoom] = useState<Room | null>(null);
  useEffect(() => { let gone = false; const read = () => { void storageRoom().then((r) => { if (!gone) setRoom(r); }); }; read(); const off = onAssets(read); return () => { gone = true; off(); }; }, []);
  const left = room ? Math.max(0, room.quota - room.used) : 0;
  return (
    <footer className="snd-foot">
      <Switch label="In time with the song" checked={inTime} onChange={setInTime} />
      <label><span>Preview level</span><input type="range" min={0} max={100} value={Math.round(level * 100)} aria-valuetext={`${Math.round(level * 100)} percent`} data-owns-arrows onChange={(e) => setPreviewLevel(Number(e.target.value) / 100)} /></label>
      <p>{count === 1 ? '1 sound' : `${count} sounds`}, {count ? size(bytes) : '0 kB'}{room && <>. About {size(left)} left</>}</p>
      {room && left < 2e8 && <p className="field-error">This device is nearly out of room for sounds.</p>}
    </footer>
  );
}
