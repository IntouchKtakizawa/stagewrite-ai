import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useProject, buildTimeline, decodeShare, restoreChord, updateSection, moveChord } from './state/project';
import { getSong, upsertSong } from './state/library';
import { engine, type LoadResult, type Position, type TransportOptions } from './audio/engine';
import { chordSymbol, clampBpm, prefersFlats, uid, type Chord } from './music/theory';
import { WriteView } from './views/WriteView';
import { PlayView } from './views/PlayView';
import { LearnView } from './views/LearnView';
import { TuneView } from './views/TuneView';
import { LibraryView } from './views/LibraryView';
import { ChordEditor, type DiagramKind } from './components/ChordEditor';
import { SettingsPanel, type Spelling, type ThemePref } from './components/SettingsPanel';
import { ChordName, Sheet } from './components/ui';
import {
  IconAuto, IconLearn, IconLibrary, IconLogo, IconMinus, IconMixer, IconMoon, IconPlay, IconPlus, IconRedo, IconRepeat, IconSettings, IconStop, IconSun, IconTuner, IconUndo, IconWrite,
} from './components/Icons';

type Tab = 'write' | 'play' | 'learn' | 'tune' | 'library';
const TABS: { id: Tab; label: string; Icon: typeof IconWrite }[] = [
  { id: 'write', label: 'Write', Icon: IconWrite },
  { id: 'play', label: 'Band', Icon: IconMixer },
  { id: 'learn', label: 'Learn', Icon: IconLearn },
  { id: 'tune', label: 'Tune', Icon: IconTuner },
  { id: 'library', label: 'Songs', Icon: IconLibrary },
];
const THEME_NEXT: Record<ThemePref, ThemePref> = { system: 'light', light: 'dark', dark: 'system' };
const THEME_LABEL: Record<ThemePref, string> = { system: 'Auto', light: 'Light', dark: 'Dark' };

const pref = <T extends string>(k: string, d: T, allowed: readonly T[]): T => {
  try { const v = localStorage.getItem(k) as T | null; return v && allowed.includes(v) ? v : d; } catch { return d; }
};
const setPref = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

/** Keys that the focused element handles itself, so global shortcuts must leave them alone. */
const isInteractive = (el: Element | null) => !!el?.closest('button, a[href], input, textarea, select, summary, [role="button"], [role="switch"], [role="slider"], [contenteditable="true"], dialog[open]');

interface Toast { id: string; msg: string; action?: { label: string; run: () => void } }

export default function App() {
  const api = useProject();
  const { project: p, update, switchTo, undo, redo, canUndo, canRedo, saveFailed } = api;
  const [tab, setTab] = useState<Tab>(() => pref<Tab>('sw2:tab', 'write', ['write', 'play', 'learn', 'tune', 'library']));
  const [theme, setTheme] = useState<ThemePref>(() => pref<ThemePref>('sw2:theme', 'system', ['system', 'dark', 'light']));
  const [spelling, setSpelling] = useState<Spelling>(() => pref<Spelling>('sw2:spelling', 'auto', ['auto', 'sharps', 'flats']));
  const [diagram, setDiagram] = useState<DiagramKind>(() => pref<DiagramKind>('sw2:diagram', 'guitar', ['guitar', 'ukulele', 'piano']));
  const [editing, setEditing] = useState<number | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pos, setPos] = useState<Position | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [playScope, setPlayScope] = useState<'song' | 'section'>('section');
  const [toasts, setToasts] = useState<Toast[]>([]);

  const flats = spelling === 'auto' ? prefersFlats(p.tonic, p.mode) : spelling === 'flats';
  const section = p.sections[p.activeSection] ?? p.sections[0];

  const toast = useCallback((msg: string, action?: Toast['action']) => {
    const id = uid();
    setToasts((t) => [...t.slice(-2), { id, msg, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 6000 : 3000);
  }, []);

  const warnedLoad = useRef(false);
  const reportLoad = useCallback((r: LoadResult) => {
    if (r.failed && !warnedLoad.current) {
      warnedLoad.current = true;
      toast(`${r.failed} sound file${r.failed > 1 ? 's' : ''} could not load, so some notes are silent. Check your connection.`);
    } else if (!r.failed) warnedLoad.current = false;
  }, [toast]);

  useEffect(() => { if (saveFailed) toast('Your song could not be saved: device storage is full or blocked. Download a backup from Songs.'); }, [saveFailed, toast]);

  // Shared songs open as a new song in the library; the song that was open stays saved.
  const switchRef = useRef(switchTo);
  useEffect(() => { switchRef.current = switchTo; }, [switchTo]);
  const currentRef = useRef(p);
  useEffect(() => { currentRef.current = p; }, [p]);
  useEffect(() => {
    const openFromHash = () => {
      const m = location.hash.match(/^#s=(.+)$/);
      if (!m) return;
      history.replaceState(null, '', location.pathname + location.search);
      let code = m[1];
      try { code = decodeURIComponent(code); } catch { /* keep raw; decodeShare rejects it */ }
      const shared = decodeShare(code);
      if (!shared) { toast('That share link is damaged or incomplete, so it could not be opened.'); return; }
      const previous = currentRef.current;
      upsertSong(shared);
      switchRef.current(shared);
      setTab('write');
      toast(`Opened shared song "${shared.name}". Your previous song is saved in Songs.`, {
        label: 'Go back',
        run: () => { const back = getSong(previous.id) ?? previous; switchRef.current(back); },
      });
    };
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
  }, [toast]);

  // Theme
  useEffect(() => {
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#100e0c' : '#ece4d3');
    };
    apply();
    setPref('sw2:theme', theme);
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => setPref('sw2:tab', tab), [tab]);
  useEffect(() => setPref('sw2:spelling', spelling), [spelling]);
  useEffect(() => setPref('sw2:diagram', diagram), [diagram]);

  const selectTab = useCallback((t: Tab) => {
    if (t === 'tune' && engine.playing) { engine.stop(); setPlaying(false); }
    setTab(t);
  }, []);

  useEffect(() => engine.subscribe((ps) => {
    setPos(ps);
    if (!ps && !engine.playing) setPlaying(false);
  }), []);

  const transportOpts = useCallback((): TransportOptions => ({
    bpm: p.bpm,
    instrument: p.playback.instrument,
    comp: p.playback.comp,
    bass: p.playback.bass,
    drums: p.playback.drumsOn ? p.playback.drums : null,
    swing: p.playback.swing,
    humanize: p.playback.humanize,
    metronome: p.playback.metronome,
    countIn: p.playback.countIn,
    loop: p.playback.loop,
    mix: p.playback.mix,
  }), [p.bpm, p.playback]);

  const timeline = useMemo(() => buildTimeline(p, playScope === 'section' ? p.activeSection : undefined), [p, playScope]);

  // Push live changes into the running engine.
  useEffect(() => { if (playing) engine.update(transportOpts(), timeline); }, [playing, transportOpts, timeline]);

  // Decide from refs, not render state, so rapid taps can never leave audio running behind a "Play" button.
  const starting = useRef(false);
  const startSeq = useRef(0);
  const togglePlay = useCallback(async () => {
    if (engine.playing || starting.current) { engine.stop(); startSeq.current++; starting.current = false; setPlaying(false); setLoading(false); return; }
    const seq = ++startSeq.current;
    starting.current = true;
    setLoading(true);
    setPlaying(true);
    try {
      const r = await engine.start(timeline, transportOpts());
      reportLoad(r);
      // If Stop was pressed while sounds were loading, the engine did not start: keep the UI stopped.
      if (seq === startSeq.current) setPlaying(r.started && engine.playing);
    } catch { toast('Audio could not start on this device'); setPlaying(false); }
    finally { if (seq === startSeq.current) { starting.current = false; setLoading(false); } }
  }, [timeline, transportOpts, toast, reportLoad]);

  // Keyboard shortcuts. Space plays only when focus is not on something Space already operates.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as Element | null;
      if (e.code === 'Space' && !e.repeat && !isInteractive(el) && !document.querySelector('dialog[open]')) { e.preventDefault(); void togglePlay(); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !el?.closest('input, textarea, select')) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay, undo, redo]);

  useEffect(() => () => engine.stop(), []);

  const audition = useCallback((c: Chord) => { void engine.audition(c, p.playback.instrument).then(reportLoad); }, [p.playback.instrument, reportLoad]);

  const nowChord = pos && !pos.countIn ? p.sections[pos.sectionIndex]?.chords[pos.chordIndex] : null;
  const displayChord = nowChord ?? section.chords[0];

  const editorChange = (c: Chord) => update((prev) => updateSection(prev, prev.activeSection, (s) => ({ ...s, chords: s.chords.map((x, i) => (i === editing ? c : x)) })));
  const ThemeIcon = theme === 'system' ? IconAuto : theme === 'light' ? IconSun : IconMoon;

  return (
    <div className="app">
      <nav className="rail" aria-label="Main">
        <div className="logo"><IconLogo size={40} /></div>
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} className="tab" aria-current={tab === id ? 'page' : undefined} onClick={() => selectTab(id)}><Icon size={22} />{label}</button>
        ))}
        <button className="icon-btn bottom" aria-label={`Theme: ${THEME_LABEL[theme]}. Switch to ${THEME_LABEL[THEME_NEXT[theme]]}`} title={`Theme: ${THEME_LABEL[theme]}`} onClick={() => setTheme(THEME_NEXT[theme])}>
          <ThemeIcon />
        </button>
      </nav>

      <main className="main">
        <div className="topbar">
          <div className="logo"><IconLogo size={30} /></div>
          <input className="title-input" value={p.name} onChange={(e) => update((prev) => ({ ...prev, name: e.target.value.slice(0, 80) }), false)} aria-label="Song name" onFocus={(e) => e.target.select()} />
          <div className="topbar-actions">
            <button className="icon-btn" aria-label="Undo" disabled={!canUndo} onClick={undo}><IconUndo /></button>
            <button className="icon-btn" aria-label="Redo" disabled={!canRedo} onClick={redo}><IconRedo /></button>
            <button className="icon-btn" aria-label="Settings" onClick={() => setSettingsOpen(true)}><IconSettings /></button>
          </div>
        </div>

        {tab === 'write' && <WriteView key={p.id} api={api} flats={flats} pos={pos} onEdit={setEditing} toast={toast} />}
        {tab === 'play' && <PlayView api={api} pos={pos} />}
        {tab === 'learn' && <LearnView api={api} flats={flats} diagram={diagram} onDiagram={setDiagram} toast={toast} onGoWrite={() => selectTab('write')} />}
        {tab === 'tune' && <TuneView flats={flats} />}
        {tab === 'library' && <LibraryView api={api} flats={flats} toast={toast} onOpened={() => selectTab('write')} />}
      </main>

      {tab !== 'tune' && (
        <div className="transport" role="region" aria-label="Transport">
          <button className={`play-btn ${loading ? 'loading' : ''}`} aria-label={playing ? 'Stop' : 'Play'} onClick={togglePlay}>
            {playing ? <IconStop size={24} /> : <IconPlay size={24} />}
          </button>
          <div className="transport-info">
            <div className="transport-now">
              <span className="transport-chord">{pos?.countIn ? `${pos.beat + 1}…` : displayChord ? <ChordName symbol={chordSymbol(displayChord, flats)} /> : '—'}</span>
              <span className="transport-meta">{loading ? 'Loading sounds…' : playing ? (playScope === 'song' ? p.sections[pos?.sectionIndex ?? 0]?.name ?? '' : section.name) : playScope === 'song' ? 'Whole song' : section.name}</span>
            </div>
            <div className="beats" aria-hidden>
              {[0, 1, 2, 3].map((b) => <i key={b} className={pos && pos.beat === b ? (pos.countIn ? 'count' : 'on') : ''} />)}
            </div>
          </div>
          <div className="transport-tools">
            <button className={`icon-btn ${playScope === 'song' ? 'active' : ''}`} aria-pressed={playScope === 'song'} aria-label="Play whole song" title={playScope === 'song' ? 'Playing whole song' : 'Playing this section'} onClick={() => setPlayScope((s) => (s === 'song' ? 'section' : 'song'))}><IconRepeat size={19} /></button>
            <div className="bpm-box" role="group" aria-label="Tempo">
              <button aria-label="Slower" onClick={() => update((prev) => ({ ...prev, bpm: clampBpm(prev.bpm - 2) }), false)}><IconMinus size={14} /></button>
              <span aria-live="off"><span className="sr-only">Tempo </span>{p.bpm}<span className="sr-only"> BPM</span></span>
              <button aria-label="Faster" onClick={() => update((prev) => ({ ...prev, bpm: clampBpm(prev.bpm + 2) }), false)}><IconPlus size={14} /></button>
            </div>
          </div>
        </div>
      )}

      <nav className="tabbar" aria-label="Main">
        {TABS.map(({ id, label, Icon }) => (
          <button key={id} className="tab" aria-current={tab === id ? 'page' : undefined} onClick={() => selectTab(id)}><Icon size={22} />{label}</button>
        ))}
      </nav>

      <Sheet open={editing !== null && !!section.chords[editing]} onClose={() => setEditing(null)} label="Edit chord">
        {editing !== null && (
          <ChordEditor
            chords={section.chords}
            index={editing}
            tonic={p.tonic}
            mode={p.mode}
            flats={flats}
            diagram={diagram}
            onDiagram={setDiagram}
            onChange={editorChange}
            onAudition={audition}
            onNavigate={(i) => { setEditing(i); audition(section.chords[i]); }}
            onMove={(d) => { const i = editing; update((prev) => moveChord(prev, i, i + d)); setEditing(i + d); }}
            onDuplicate={() => {
              const i = editing;
              update((prev) => updateSection(prev, prev.activeSection, (s) => ({ ...s, chords: [...s.chords.slice(0, i + 1), { ...s.chords[i], id: uid(), locked: false }, ...s.chords.slice(i + 1)] })));
              setEditing(i + 1);
            }}
            onDelete={() => {
              const i = editing;
              const removed = section.chords[i];
              const sectionId = section.id;
              update((prev) => updateSection(prev, prev.activeSection, (s) => ({ ...s, chords: s.chords.filter((_, j) => j !== i) })));
              setEditing(null);
              toast(`Removed ${chordSymbol(removed, flats)}`, { label: 'Undo', run: () => update((prev) => restoreChord(prev, sectionId, i, removed)) });
            }}
            onClose={() => setEditing(null)}
          />
        )}
      </Sheet>

      <Sheet open={settingsOpen} onClose={() => setSettingsOpen(false)} label="Settings">
        <SettingsPanel theme={theme} onTheme={setTheme} spelling={spelling} onSpelling={setSpelling} onClose={() => setSettingsOpen(false)} />
      </Sheet>

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast">{t.msg}{t.action && <button onClick={() => { t.action!.run(); setToasts((x) => x.filter((y) => y.id !== t.id)); }}>{t.action.label}</button>}</div>
        ))}
      </div>
    </div>
  );
}
