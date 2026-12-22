import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { decodeShare, newProject, useProject, type Project } from './state/project';
import { getSong, upsertSong, type StartReport } from './state/library';
import { engine, type LoadResult, type TransportOptions } from './audio/engine';
import { renderArrangement } from './audio/arrange';
import { mixLevels } from './audio/mix';
import { prefersFlats, uid, type Chord } from './music/theory';
import { TopBar } from './app/TopBar';
import { TransportBar } from './app/TransportBar';
import { Workspace } from './app/Workspace';
import { MobileNav } from './app/MobileNav';
import { useGlobalCommands } from './app/globalCommands';
import { installShortcuts } from './app/commands';
import { audition, useAudition } from './app/audition';
import { getTransport, setTransportStatus, useTransport } from './app/transport';
import { setUi, StudioContext, useUi, type DialogId, type Spelling, type Studio, type ThemePref, type ToastAction } from './app/studio';
import type { DiagramKind } from './features/chords/ChordEditor';
import { clampLoop } from './features/arrange/layout';
import { ProjectsView } from './features/projects/ProjectsView';
import { Dialogs } from './app/Dialogs';

const LearnView = lazy(() => import('./views/LearnView').then((m) => ({ default: m.LearnView })));
const TuneView = lazy(() => import('./views/TuneView').then((m) => ({ default: m.TuneView })));

const pref = <T extends string>(k: string, d: T, allowed: readonly T[]): T => {
  try { const v = localStorage.getItem(k) as T | null; return v && allowed.includes(v) ? v : d; } catch { return d; }
};
const setPref = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

interface Toast { id: string; msg: string; action?: ToastAction }

export default function App({ report }: { report: StartReport }) {
  const api = useProject();
  const { project: p, switchTo, saveState } = api;
  const mode = useUi((s) => s.mode);
  const trackId = useUi((s) => s.trackId);
  const loopRegion = useUi((s) => s.loopRegion);
  const scope = useTransport((s) => s.scope);
  const [theme, setTheme] = useState<ThemePref>(() => pref<ThemePref>('sw2:theme', 'system', ['system', 'dark', 'light']));
  const [spelling, setSpelling] = useState<Spelling>(() => pref<Spelling>('sw2:spelling', 'auto', ['auto', 'sharps', 'flats']));
  const [diagram, setDiagram] = useState<DiagramKind>(() => pref<DiagramKind>('sw2:diagram', 'guitar', ['guitar', 'ukulele', 'piano']));
  const [dialog, setDialog] = useState<DialogId>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const flats = spelling === 'auto' ? prefersFlats(p.tonic, p.mode) : spelling === 'flats';
  const { tonic, mode: scale } = p;
  const spell = useMemo(() => (spelling === 'auto' ? { tonic, mode: scale } : undefined), [spelling, tonic, scale]);
  const section = p.sections[p.activeSection] ?? p.sections[0];
  const track = p.tracks.find((t) => t.id === trackId) ?? p.tracks[0] ?? null;

  const toast = useCallback((msg: string, action?: ToastAction) => {
    const id = uid();
    setToasts((t) => [...t.slice(-2), { id, msg, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), action ? 7000 : 3500);
  }, []);

  const warnedLoad = useRef(false);
  const reportLoad = useCallback((r: LoadResult) => {
    if (r.failed && !warnedLoad.current) {
      warnedLoad.current = true;
      toast(`${r.failed} sound file${r.failed > 1 ? 's' : ''} could not load, so some notes are silent. Check your connection.`);
    } else if (!r.failed) warnedLoad.current = false;
  }, [toast]);

  const saidSaveFailed = useRef(false);
  useEffect(() => {
    if (saveState === 'failed' && !saidSaveFailed.current) {
      saidSaveFailed.current = true;
      toast('This song could not be saved: device storage is full or blocked. Export a backup to keep it safe.', { label: 'Export', run: () => setDialog('export') });
    } else if (saveState === 'saved') saidSaveFailed.current = false;
  }, [saveState, toast]);

  const saidStart = useRef(false);
  useEffect(() => {
    if (saidStart.current) return;
    saidStart.current = true;
    if (report.recovered) toast(`Recovered your latest changes to "${report.recovered.name}".`);
    else if (report.importedV2) toast('Your songs from the previous version are here.');
  }, [report, toast]);

  // Selections belong to a song and section; clear them when either changes.
  const sectionId = section.id;
  useEffect(() => { setUi({ noteIds: new Set(), chordId: null }); }, [p.id, sectionId]);
  useEffect(() => { setUi({ trackId: null, loopRegion: null }); engine.stop(); engine.seek(0); }, [p.id]);

  // Shared songs open as a new song in the library; the song that was open stays saved.
  const openShared = useRef<(shared: Project) => void>(() => {});
  useEffect(() => {
    openShared.current = (shared) => {
      const previous = api.current();
      void upsertSong(shared);
      switchTo(shared);
      setUi({ mode: 'studio' });
      toast(`Opened shared song "${shared.name}". Your previous song is saved in Projects.`, { label: 'Go back', run: () => switchTo(getSong(previous.id) ?? previous) });
    };
  });
  useEffect(() => {
    const openFromHash = () => {
      const m = location.hash.match(/^#s=(.+)$/);
      if (!m) return;
      history.replaceState(null, '', location.pathname + location.search);
      let code = m[1];
      try { code = decodeURIComponent(code); } catch { /* keep raw; decodeShare rejects it */ }
      const shared = decodeShare(code);
      if (shared) openShared.current(shared);
      else toast('That share link is damaged or incomplete, so it could not be opened.');
    };
    openFromHash();
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
  }, [toast]);

  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#161412' : '#e4dfd4');
    };
    apply();
    setPref('sw2:theme', theme);
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => setPref('sw2:spelling', spelling), [spelling]);
  useEffect(() => setPref('sw2:diagram', diagram), [diagram]);

  // ---------- transport ----------
  // Names, lyrics and the open section do not change the sound, so they do not re-render it.
  const { sections, tracks, playback, timeSig } = p;
  const arrangement = useMemo(() => renderArrangement({ sections, tracks, playback, timeSig } as Project), [sections, tracks, playback, timeSig]);
  const arrRef = useRef(arrangement);
  useEffect(() => { arrRef.current = arrangement; }, [arrangement]);

  const options = useCallback((): TransportOptions => {
    const seg = arrangement.segments.find((s) => s.sectionIndex === p.activeSection);
    const whole = scope === 'section' && seg ? { start: seg.start, end: seg.start + seg.length } : { start: 0, end: arrangement.total };
    return {
      bpm: p.bpm, humanize: playback.humanize, metronome: playback.metronome, countIn: playback.countIn,
      loop: playback.loop ? (scope === 'song' && clampLoop(loopRegion, arrangement.total)) || whole : null,
      mix: mixLevels(p),
    };
  }, [arrangement, p, playback, scope, loopRegion]);
  const optRef = useRef(options);
  // An audition plays a changed copy of the song. Any edit ends it, and the real song goes back afterwards.
  const auditioning = useAudition((a) => a !== null);
  useEffect(() => { optRef.current = options; audition.stop(); }, [options, arrangement]);
  useEffect(() => { if (!auditioning) engine.update(options(), arrangement); }, [options, arrangement, auditioning]);

  // Decide from refs, not render state, so rapid taps can never leave audio running behind a "Play" button.
  const starting = useRef(false);
  const seq = useRef(0);
  const togglePlay = useCallback(async () => {
    const mine = ++seq.current;
    if (engine.playing || starting.current) { engine.stop(); starting.current = false; setTransportStatus('stopped'); return; }
    starting.current = true;
    setTransportStatus('loading');
    try {
      const opts = optRef.current();
      const seg = arrRef.current.segments.find((s) => s.sectionIndex === api.current().activeSection);
      const inSection = seg && engine.tick >= seg.start && engine.tick < seg.start + seg.length;
      const r = await engine.start(arrRef.current, opts, getTransport().scope === 'section' && seg && !inSection ? seg.start : undefined);
      reportLoad(r);
      if (mine === seq.current) setTransportStatus(r.started && engine.playing ? 'playing' : 'stopped');
    } catch { toast('Audio could not start on this device.'); setTransportStatus('stopped'); }
    finally { if (mine === seq.current) starting.current = false; }
  }, [api, reportLoad, toast]);
  const goToStart = useCallback(() => {
    const seg = arrRef.current.segments.find((s) => s.sectionIndex === api.current().activeSection);
    engine.seek(getTransport().scope === 'section' && seg ? seg.start : 0);
  }, [api]);
  useEffect(() => () => { audition.stop(); engine.stop(); }, []);
  useEffect(() => { if (mode === 'tune' && engine.playing) engine.stop(); }, [mode]);
  useEffect(installShortcuts, []);

  const auditionChord = useCallback((c: Chord) => { void engine.audition(c, api.current().playback.instrument).then(reportLoad); }, [api, reportLoad]);

  const studio: Studio = useMemo(() => ({
    api, project: p, section, track, flats, spell, diagram, setDiagram, toast, openDialog: setDialog, togglePlay: () => { void togglePlay(); }, auditionChord,
  }), [api, p, section, track, flats, spell, diagram, toast, togglePlay, auditionChord]);

  const newSong = useCallback(() => { switchTo(newProject()); setUi({ mode: 'studio' }); }, [switchTo]);
  useGlobalCommands({ studio, goToStart, newSong, theme, setTheme });

  return (
    <StudioContext.Provider value={studio}>
      <div className="app" data-mode={mode}>
        <TopBar />
        {(mode === 'studio' || mode === 'learn') && <TransportBar onStart={goToStart} />}
        <main className="stage" id="main">
          {mode === 'studio' && <Workspace arrangement={arrangement} />}
          {mode === 'projects' && <ProjectsView />}
          <Suspense fallback={<div className="pane-loading" role="status">Loading</div>}>
            {mode === 'learn' && <div className="page"><LearnView api={api} flats={flats} diagram={diagram} onDiagram={setDiagram} toast={toast} onGoWrite={() => setUi({ mode: 'studio', editor: 'chords' })} /></div>}
            {mode === 'tune' && <div className="page"><TuneView flats={flats} /></div>}
          </Suspense>
        </main>
        <MobileNav />
        <Dialogs open={dialog} onClose={() => setDialog(null)} prefs={{ theme, setTheme, spelling, setSpelling, diagram, setDiagram }} arrangement={arrangement} />
        <div className="toasts" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="toast"><span>{t.msg}</span>{t.action && <button onClick={() => { t.action!.run(); setToasts((x) => x.filter((y) => y.id !== t.id)); }}>{t.action.label}</button>}</div>
          ))}
        </div>
      </div>
    </StudioContext.Provider>
  );
}

