import { Fragment, useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { showEditor, setUi, useEditor, useShows, useStudio, useUi } from '../../app/studio';
import { IconChevron, IconPlus, IconSearch, IconStar, IconTrash, IconX } from '../../components/Icons';
import { KINDS } from '../../audio/instruments/presets/kinds';
import { suits } from '../../audio/library/assign';
import { factsOf, LICENCE_NAMES } from '../../audio/library/facts';
import type { LibraryInfo } from '../../audio/library/types';
import { chooseSet } from '../../state/playing';
import { bandName, hasBand, LIMITS, updateTrack } from '../../state/project';
import { useSelectedChannel } from '../band/useChannelActions';
import { PackState } from '../instruments/Packs';
import { CATEGORIES, LIBRARY_CATEGORIES, deleteOwn, FACTORY, loadOwn, markUsed, ownEntry, restoreOwn, search, toggleFavourite, useMarks, useOwn, type Entry } from '../instruments/library';
import { chosenTrack, fits, loadEntry, soundProblem, stopTrying, tryEntry } from '../instruments/load';
import { FontDialog } from '../instruments/FontDialog';
import { makeFromFiles } from '../instruments/make';
import { PatchPanel } from '../instruments/PatchPanel';
import { AUDIO_ACCEPT } from '../sampler/library';

const ALL = 'All instruments', FAVOURITES = 'Favourites', RECENT = 'Recently used', OWN = 'Your presets';
/** Set before the name of a kind, because a category may have the same one. */
const KIND = 'kind:';
const ofKind = (list: readonly Entry[], c: string) => { const holds = KINDS.find(([name]) => KIND + name === c)?.[1]; return holds ? list.filter(holds) : []; };

/** Every instrument there is: to find, to hear and to put on a track. */
export function InstrumentsTab() {
  const { api, project: p, toast } = useStudio();
  const trackId = useUi((s) => s.trackId), editor = useEditor(), advanced = useShows('advanced');
  const track = chosenTrack(p, trackId), channel = useSelectedChannel(), band = hasBand(p, channel) ? channel : null;
  const own = useOwn(), marks = useMarks();
  const [query, setQuery] = useState('');
  const [show, setShow] = useState(ALL);
  const [currentId, setCurrent] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const words = useDeferredValue(query);
  const list = useRef<HTMLDivElement>(null), box = useRef<HTMLInputElement>(null);
  useEffect(() => stopTrying, []);

  const everything = useMemo(() => [...own.list.map(ownEntry), ...FACTORY], [own.list]);
  const byId = useMemo(() => new Map(everything.map((e) => [e.id, e])), [everything]);
  const within = useMemo((): readonly Entry[] => {
    const pick = (ids: readonly string[]) => ids.map((id) => byId.get(id)).filter((e): e is Entry => !!e);
    return show === ALL ? everything : show === FAVOURITES ? pick(marks.fav).sort((a, b) => a.name.localeCompare(b.name)) : show === RECENT ? pick(marks.recent) : show.startsWith(KIND) ? ofKind(everything, show) : everything.filter((e) => e.category === show);
  }, [show, everything, byId, marks]);
  const found = useMemo(() => search(within, words), [within, words]);
  /** With headings only while the order is that of the categories. */
  const groups: [string | null, readonly Entry[]][] = show === ALL && !words.trim() ? [OWN, ...CATEGORIES].map((c): [string, readonly Entry[]] => [c, found.filter((e) => e.category === c)]).filter(([, l]) => l.length) : found.length ? [[null, found]] : [];
  const order = groups.flatMap(([, l]) => l);
  const current = order.find((e) => e.id === currentId) ?? null;
  const count = (c: string) => (c === ALL ? everything.length : c === FAVOURITES ? marks.fav.filter((id) => byId.has(id)).length : c === RECENT ? marks.recent.filter((id) => byId.has(id)).length : c.startsWith(KIND) ? ofKind(everything, c).length : everything.filter((e) => e.category === c).length);

  const hear = async (e: Entry) => {
    setCurrent(e.id); setFailed(null);
    const slow = setTimeout(() => setBusy(e.id), 150);
    const ok = await tryEntry(e).catch(() => false);
    clearTimeout(slow);
    setBusy((b) => (b === e.id ? null : b));
    if (!ok) setFailed(e.id);
  };
  const load = (e: Entry, fresh = false) => {
    stopTrying();
    const now = api.current(), done = loadEntry(now, e, fresh ? null : chosenTrack(now, trackId)?.id ?? null);
    if (!done) { toast(`This song has ${LIMITS.tracks} tracks, which is as many as it can hold. Choose a track to change its sound.`); return; }
    api.update(() => done.project);
    setUi({ trackId: done.track.id });
    markUsed(e.id);
    if (!done.added) toast(`${done.track.name} now plays ${e.name}`);
    else if (e.drums && editor !== 'drums') toast(`${e.name} is on a new drum track`, { label: 'Open drums', run: () => showEditor('drums') });
    else toast(`${e.name} is on a new track`);
    const slow = setTimeout(() => setBusy(e.id), 150);
    void soundProblem(e.patch).then((said) => { if (said) { toast(said); setFailed(e.id); } }, () => { /* playing it says so again */ }).finally(() => { clearTimeout(slow); setBusy((b) => (b === e.id ? null : b)); });
  };
  /** Recordings for a part that the band plays from the chords or the beat. */
  const giveBand = (e: Entry, info: LibraryInfo) => {
    if (!band) return;
    stopTrying();
    const after = api.update((now) => chooseSet(now, band, info.id));
    markUsed(e.id);
    toast(`${bandName(after, band)} now plays ${e.name}`, { label: 'Undo', run: () => { api.undoIfLatest(after); } });
    void soundProblem(e.patch).then((said) => { if (said) { toast(said); setFailed(e.id); } }, () => { /* playing it says so again */ });
  };
  const remove = async (e: Entry) => {
    const kept = own.list.find((o) => `own-${o.id}` === e.id);
    if (!kept) return;
    try { await deleteOwn(kept.id); } catch { toast('The preset could not be deleted. Try again.'); return; }
    toast(`${kept.name} is deleted from your presets`, { label: 'Undo', run: () => { void restoreOwn(kept).catch(() => toast('The preset could not be brought back.')); } });
    box.current?.focus();
  };

  const focusOn = (e: Entry) => { list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(e.id)}"]`)?.focus(); void hear(e); };
  const onKey = (ev: KeyboardEvent) => {
    if (ev.altKey || ev.metaKey || ev.ctrlKey || !(ev.target as Element).matches('.inst-name')) return;
    const at = order.findIndex((e) => e.id === (ev.target as HTMLElement).dataset.id);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: order.length - 1 }[ev.key];
    if (to !== undefined) { ev.preventDefault(); if (to < 0) box.current?.focus(); else if (order[to]) focusOn(order[to]); }
    if (ev.key === 'Enter' && order[at]) { ev.preventDefault(); load(order[at]); }
  };
  const tabStop = current ?? order[0];

  return (
    <div className="inst">
      <div className="inst-find">
        <div className="inst-search"><IconSearch size={14} aria-hidden />
          <input ref={box} className="input" type="text" role="searchbox" aria-label="Search instruments" placeholder="Search by name or character" value={query} onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && order[0]) { e.preventDefault(); focusOn(order[0]); }
              if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); setQuery(''); }
            }} />
          {query && <button type="button" className="icon-btn" aria-label="Clear the search" onClick={() => { setQuery(''); box.current?.focus(); }}><IconX size={14} /></button>}
        </div>
        <select className="select" aria-label="Show" value={show} onChange={(e) => setShow(e.target.value)}>
          {[ALL, FAVOURITES, RECENT, OWN].map((c) => <option key={c} value={c}>{c} ({count(c)})</option>)}
          <optgroup label="Kinds">{KINDS.map(([c]) => <option key={c} value={KIND + c}>{c} ({count(KIND + c)})</option>)}</optgroup>
          {LIBRARY_CATEGORIES.length > 0 && <optgroup label="Recorded instruments">{LIBRARY_CATEGORIES.map((c) => <option key={c} value={c}>{c} ({count(c)})</option>)}</optgroup>}
          <optgroup label="Categories">{CATEGORIES.filter((c) => !LIBRARY_CATEGORIES.includes(c)).map((c) => <option key={c} value={c}>{c} ({count(c)})</option>)}</optgroup>
        </select>
        <OwnInstrument />
      </div>
      <p className="sr-only" role="status">{words.trim() ? `${found.length} ${found.length === 1 ? 'instrument' : 'instruments'} found` : ''}</p>

      {own.status === 'loading' && (show === OWN || show === ALL) && <p className="inst-note" role="status">Loading your presets…</p>}
      {own.status === 'failed' && (show === OWN || show === ALL) && <div className="inst-note" role="alert"><p>Your presets could not be read from this browser.</p><button type="button" className="btn" onClick={() => { void loadOwn(); }}>Try again</button></div>}

      <div className="inst-list" ref={list} onKeyDown={onKey} data-owns-arrows>
        {groups.map(([title, entries]) => (
          <section key={title ?? 'found'} aria-label={title ?? (words.trim() ? 'Found' : show.replace(KIND, ''))}>
            {title && <h2>{title}<span aria-hidden>{entries.length}</span></h2>}
            <ul>
              {entries.map((e) => {
                const here = e === current, fav = marks.fav.includes(e.id);
                return (
                  <li key={e.id} className={here ? 'here' : ''}>
                    <button type="button" className="inst-name" data-id={e.id} tabIndex={e === tabStop ? 0 : -1} aria-current={here || undefined} aria-describedby={here ? 'inst-more' : undefined} title={here ? undefined : 'Click to hear it, double-click to load it'}
                      onClick={() => { void hear(e); }} onDoubleClick={() => load(e)}>
                      <span>{e.name}</span>{busy === e.id ? <small>Loading…</small> : fav && !here && <IconStar size={11} aria-label="Favourite" />}
                    </button>
                    {here && (
                      <div className="inst-more">
                        <p id="inst-more">{e.about ?? e.tags.join(', ')}</p>
                        {failed === e.id && <p className="field-error" role="alert">The sound could not be loaded. Check your connection, then click the name again.</p>}
                        {e.info?.limits && <p>{e.info.limits}</p>}
                        <div className="inst-acts">
                          {band && e.info && suits(band, e.info) && <button type="button" className="btn primary" onClick={() => giveBand(e, e.info!)}><span>Use for {bandName(p, band)}</span></button>}
                          {fits(track, e) && <button type="button" className="btn primary" title={`Load on the track ${track!.name}`} onClick={() => load(e)}><span>Load on {track!.name}</span></button>}
                          <button type="button" className={`btn ${fits(track, e) || (band && e.info && suits(band, e.info)) ? '' : 'primary'}`} onClick={() => load(e, true)}><IconPlus size={13} />New track</button>
                          <button type="button" className="icon-btn" aria-pressed={fav} aria-label="Favourite" title={fav ? 'Take out of favourites' : 'Add to favourites'} onClick={() => toggleFavourite(e.id)}><IconStar size={14} /></button>
                          {e.own && <button type="button" className="icon-btn" aria-label={`Delete ${e.name}`} title="Delete this preset" onClick={() => { void remove(e); }}><IconTrash size={14} /></button>}
                        </div>
                        {e.info && <><Facts info={e.info} /><PackState info={e.info} /></>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {!groups.length && own.status !== 'loading' && (
          <div className="inst-empty">
            {words.trim() ? <><p>Nothing here is called “{words.trim()}”.</p>{show !== ALL && <button type="button" className="btn" onClick={() => setShow(ALL)}>Search all instruments</button>}</>
              : show === FAVOURITES ? <p>Choose an instrument and press its star to find it here.</p>
                : show === RECENT ? <p>Instruments you put on a track are listed here.</p>
                  : <p>Change the sound of a track below, then save it as a preset to use it in any song.</p>}
          </div>
        )}
      </div>

      {advanced && track && track.kind !== 'audio' && track.patch && <TrackSound key={track.id} channel={track.id} name={track.name} patch={track.patch} onChange={(patch, gesture) => api.update((now) => updateTrack(now, track.id, { patch }), { key: `patch-${track.id}-${gesture}` })} drums={track.kind === 'drum'} />}
    </div>
  );
}

/** What was counted in the files of a recorded instrument, and where they come from. */
const Facts = ({ info }: { info: LibraryInfo }) => (
  <dl className="inst-facts" aria-label={`About ${info.name}`}>
    {factsOf(info).map(([name, value]) => <Fragment key={name}><dt>{name}</dt><dd>{value}</dd></Fragment>)}
    <dt>Source</dt><dd><a href={info.source.url} target="_blank" rel="noopener noreferrer">{info.source.title}</a> by {info.source.author}</dd>
    <dt>Licence</dt><dd>{LICENCE_NAMES[info.source.licence]}</dd>
  </dl>
);

/** Instruments from the user's own files. */
function OwnInstrument() {
  const studio = useStudio(), sounds = useRef<HTMLInputElement>(null), fonts = useRef<HTMLInputElement>(null);
  const [font, setFont] = useState<File | null>(null), [busy, setBusy] = useState(false);
  const make = async (files: File[]) => {
    setBusy(true);
    try { if (await makeFromFiles(studio, files)) showEditor('sampler'); } catch { studio.toast('The instrument could not be made. There may be no room left on this device.', undefined, true); } finally { setBusy(false); }
  };
  return (
    <div className="inst-own">
      <input ref={sounds} type="file" hidden multiple accept={AUDIO_ACCEPT} aria-label="Sounds for an instrument" onChange={(e) => { const files = [...e.target.files ?? []]; e.target.value = ''; if (files.length) void make(files); }} />
      <input ref={fonts} type="file" hidden aria-label="SoundFont file" onChange={(e) => { const [f] = e.target.files ?? []; if (f) setFont(f); e.target.value = ''; }} />
      <button type="button" className="btn" disabled={busy} title="Choose several recordings of one instrument. The notes are read from the file names" onClick={() => sounds.current?.click()}>{busy ? 'Reading…' : 'From sounds…'}</button>
      <button type="button" className="btn" disabled={busy} title="Import an instrument from an .sf2 file" onClick={() => fonts.current?.click()}>SoundFont…</button>
      <FontDialog file={font} onClose={() => setFont(null)} />
    </div>
  );
}

function TrackSound({ channel, name, patch, onChange, drums }: { channel: string; name: string; patch: NonNullable<Entry['patch']>; onChange: Parameters<typeof PatchPanel>[0]['onChange']; drums: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="inst-track" aria-label={`Sound of ${name}`}>
      <h2><button type="button" aria-expanded={open} onClick={() => setOpen(!open)}><IconChevron size={13} /><span>{name}</span><small>{patch.name}</small></button></h2>
      {open && <div className="inst-panel"><PatchPanel patch={patch} channel={channel} onChange={onChange} />{drums && <button type="button" className="btn" onClick={() => showEditor('drums')}>Open the drum studio</button>}{patch.type === 'zones' && <button type="button" className="btn" onClick={() => showEditor('sampler')}>Edit its parts</button>}</div>}
    </section>
  );
}
