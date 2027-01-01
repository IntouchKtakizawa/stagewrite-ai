import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { assetsPersist } from './state/assets';
import { addBand, BAND_CHANNELS, decodeShare, emptyProject, isTouched, newProject, withPlayers, silentChords, useProject, type Project } from './state/project';
import { getSong, upsertSong, writeJournal, type StartReport } from './state/library';
import { engine, type LoadResult, type TransportOptions } from './audio/engine';
import { renderArrangement } from './audio/arrange';
import { missingWords } from './audio/library/facts';
import { anyOf } from './audio/library/load';
import { connectRecorder, disarm, followSong, getRecording, heardMeanwhile, putBackTakes, stopRecording, strandedTakes, type Taking } from './app/recording';
import type { AudioClip } from './state/daw';
import { missingAssets, onAssets } from './state/assets';
import { holds, unfreeze } from './state/freeze';
import { channelName } from './state/mixer';
import { liveArrangement, liveDesk, liveMix, thinArrangement } from './audio/frozen';
import { tempoOf } from './music/tempo';
import { prefersFlats, type Chord } from './music/theory';
import { TopBar } from './app/TopBar';
import { TransportBar } from './app/TransportBar';
import { Workspace } from './app/Workspace';
import { MobileNav } from './app/MobileNav';
import { useGlobalCommands } from './app/globalCommands';
import { installEscape, installShortcuts } from './app/commands';
import { audition, useAudition } from './app/audition';
import { getTransport, setTransportStatus, useTransport } from './app/transport';
import { getLive } from './features/perform/live';
import { releaseSong } from './app/health/release';
import { connectLevels, getUi, setUi, showEditor, StudioContext, useUi, type DialogId, type Spelling, type Studio, type ThemePref } from './app/studio';
import { useMediaQuery } from './components/ui';
import type { DiagramKind } from './features/chords/ChordEditor';
import { clampLoop } from './features/arrange/layout';
import { SongGuard } from './features/projects/SongGuard';
import { LivePlaying } from './features/perform/LivePlaying';
import { HelpHost } from './features/help/HelpHost';
import { Dialogs } from './app/Dialogs';
import { LearnView, ProjectsView, StartView, TuneView } from './app/parts';
import { Toasts, useToasts } from './app/Toasts';
import { watchForUpdates } from './app/updates';

const pref = <T extends string>(k: string, d: T, allowed: readonly T[]): T => {
  try { const v = localStorage.getItem(k) as T | null; return v && allowed.includes(v) ? v : d; } catch { return d; }
};
const setPref = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

const PLACES = { start: 'First screen', projects: 'Projects', studio: 'Song', learn: 'Learn', tune: 'Tuner' };

export default function App({ report }: { report: StartReport }) {
  const api = useProject(() => withPlayers(getUi().fresh === 'empty' ? emptyProject() : newProject()));
  const { project: p, switchTo } = api;
  const mode = useUi((s) => s.mode);
  const trackId = useUi((s) => s.trackId);
  const loopRegion = useUi((s) => s.loopRegion);
  const scope = useTransport((s) => s.scope);
  const [theme, setTheme] = useState<ThemePref>(() => pref<ThemePref>('sw2:theme', 'system', ['system', 'dark', 'light']));
  const [spelling, setSpelling] = useState<Spelling>(() => pref<Spelling>('sw2:spelling', 'auto', ['auto', 'sharps', 'flats']));
  const [diagram, setDiagram] = useState<DiagramKind>(() => pref<DiagramKind>('sw2:diagram', 'guitar', ['guitar', 'ukulele', 'piano']));
  const [dialog, setDialog] = useState<DialogId>(null);
  const { toasts, toast, untoast, dismiss } = useToasts();
  const [installUpdate, setInstallUpdate] = useState<(() => void) | null>(null);

  const flats = spelling === 'auto' ? prefersFlats(p.tonic, p.mode) : spelling === 'flats';
  const { tonic, mode: scale } = p;
  const spell = useMemo(() => (spelling === 'auto' ? { tonic, mode: scale } : undefined), [spelling, tonic, scale]);
  const section = p.sections[p.activeSection] ?? p.sections[0];
  const track = p.tracks.find((t) => t.id === trackId) ?? p.tracks[0] ?? null;

  const warnedLoad = useRef(false), again = useRef(() => {});
  /** Recorded instruments that did not all arrive, by name, with the way to ask for them again. */
  const reportMissing = useCallback((ids: readonly string[]) => {
    if (ids.length) toast(`${missingWords(ids, (id) => !anyOf(id))} Check your connection.`, { label: 'Try again', run: () => again.current() }, true);
  }, [toast]);
  useEffect(() => { again.current = () => { void engine.fetchAgain().then((ids) => { if (ids.length) reportMissing(ids); else toast('All recordings of this song are here now.'); }); }; }, [reportMissing, toast]);
  useEffect(() => { engine.onmissing = reportMissing; return () => { engine.onmissing = null; }; }, [reportMissing]);
  const reportLoad = useCallback((r: LoadResult & { instruments?: readonly string[] }) => {
    const files = r.failed - (r.instruments?.length ?? 0);
    reportMissing(r.instruments ?? []);
    if (files && !warnedLoad.current) {
      warnedLoad.current = true;
      toast(`${files} sound file${files > 1 ? 's' : ''} could not load, so some notes are silent. Check your connection.`);
    } else if (!files) warnedLoad.current = false;
  }, [toast, reportMissing]);

  // Selections belong to a song and section; clear them when either changes.
  const sectionId = section.id;
  useEffect(() => { setUi({ noteIds: new Set(), chordId: null }); }, [p.id, sectionId]);
  useEffect(() => { setUi({ trackId: null, loopRegion: null, clipIds: new Set(), insertId: null }); void stopRecording().then(() => disarm()); engine.stop(); engine.seek(0); releaseSong(); }, [p.id]);

  // Shared songs open as a new song in the library; the song that was open stays saved.
  const openShared = useRef<(shared: Project) => void>(() => {});
  useEffect(() => {
    openShared.current = (shared) => {
      const previous = api.current();
      // When it cannot be stored, the editor has to know, to say so and to go on trying.
      void upsertSong(shared).then((ok) => { if (!ok) void api.flush(); });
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

  const systemDark = useMediaQuery('(prefers-color-scheme: dark)');
  const dark = theme === 'dark' || (theme === 'system' && systemDark);
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    // Colours the browser's own bars. Both tags are set, because the browser picks one by the system theme.
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', dark ? '#201d1a' : '#efebe2'));
  }, [dark]);
  useEffect(() => setPref('sw2:theme', theme), [theme]);
  useEffect(() => setPref('sw2:spelling', spelling), [spelling]);
  useEffect(() => setPref('sw2:diagram', diagram), [diagram]);

  // ---------- transport ----------
  // Names, lyrics and the open section do not change the sound, so they do not re-render it.
  const { sections, tracks, playback, timeSig, bpm, tempo, clips, blocks, patterns, freezes, band, performance: played } = p;
  const arrangement = useMemo(() => liveArrangement({ sections, tracks, playback, timeSig, bpm, tempo, clips, blocks, patterns, freezes, band, performance: played, tonic: p.tonic, mode: p.mode }), [sections, tracks, playback, timeSig, bpm, tempo, clips, blocks, patterns, freezes, band, played, p.tonic, p.mode]);
  const { strips, buses, master, automation } = p;
  const desk = useMemo(() => liveDesk({ tracks, strips, buses, master, automation, freezes, playback, band, performance: played }), [tracks, strips, buses, master, automation, freezes, playback, band, played]);
  const arrRef = useRef(arrangement);
  useEffect(() => { arrRef.current = arrangement; }, [arrangement]);

  const options = useCallback((): TransportOptions => {
    const seg = arrangement.segments.find((s) => s.sectionIndex === p.activeSection);
    const whole = scope === 'section' && seg ? { start: seg.start, end: seg.start + seg.length } : { start: 0, end: arrangement.total };
    return {
      bpm: p.bpm, tempo: tempoOf(p), desk, humanize: playback.humanize, metronome: playback.metronome, countIn: playback.countIn,
      loop: playback.loop ? (scope === 'song' && clampLoop(loopRegion, arrangement.total)) || whole : null,
      mix: liveMix(p),
    };
  }, [arrangement, p, playback, scope, loopRegion, desk]);
  // A freeze ends with the first edit that would make it untrue, or when its recording is gone.
  const frozen = useRef(p);
  useEffect(() => {
    const was = frozen.current;
    frozen.current = p;
    if (was.id !== p.id || was.freezes === p.freezes) return;
    const back = Object.keys(was.freezes).filter((id) => !(id in p.freezes) && !holds(was, p, id) && (BAND_CHANNELS.some((b) => b === id) || p.tracks.some((t) => t.id === id)));
    if (back.length) toast(`${back.map((id) => channelName(p, id)).join(', ')} ${back.length > 1 ? 'were' : 'was'} changed, so ${back.length > 1 ? 'they play' : 'it plays'} live again instead of frozen.`);
  }, [p, toast]);
  const { update } = api;
  useEffect(() => {
    const ids = Object.keys(freezes);
    if (!ids.length) return;
    let live = true;
    const look = () => void missingAssets(ids.map((id) => freezes[id].asset)).then((gone) => { if (live && gone.length) update((x) => unfreeze(x, ids.filter((id) => gone.includes(freezes[id].asset))), { record: false }); }).catch(() => { /* the audio store says so itself */ });
    look();
    const off = onAssets(look);
    return () => { live = false; off(); };
  }, [freezes, update]);
  const optRef = useRef(options);
  // An audition plays a changed copy of the song. Any edit ends it, and the real song goes back afterwards.
  const auditioning = useAudition((a) => a !== null);
  useEffect(() => { optRef.current = options; audition.stop(); }, [options, arrangement]);
  /** While recording: which recordings of the song stay silent, because they are being replaced. */
  const replacing = useRef<((song: Project) => AudioClip[]) | null>(null);
  /** Whether that recording goes round the loop. Punching in goes straight through. */
  const looping = useRef(false);
  // Before anything of the song is heard, also by hand.
  useEffect(() => { engine.performance = p.performance; }, [p.performance]);
  useEffect(() => {
    if (auditioning) return;
    const clips = getRecording().status === 'recording' ? replacing.current?.(p) : undefined;
    const o = options();
    engine.update(clips ? { ...o, open: true, loop: looping.current ? o.loop : null } : { ...o, open: false }, clips ? { ...arrangement, clips } : arrangement);
  }, [options, arrangement, auditioning, p]);

  // Decide from refs, not render state, so rapid taps can never leave audio running behind a "Play" button.
  const starting = useRef(false);
  const seq = useRef(0);
  const togglePlay = useCallback(async () => {
    if (getRecording().status === 'recording') { await stopRecording(); return; }
    if (getRecording().status === 'saving') return;
    const mine = ++seq.current;
    if (engine.playing || starting.current) { engine.stop(); starting.current = false; setTransportStatus('stopped'); return; }
    starting.current = true;
    setTransportStatus('loading');
    try {
      const opts = optRef.current();
      if (!arrRef.current.notes.length && !arrRef.current.clips?.length && !opts.metronome && !getLive().armed) {
        if (silentChords(api.current())) toast('No track plays the chords of this song.', { label: 'Play them', run: () => { api.update((q) => addBand(q, 'chords')); } });
        else toast('This song is empty. Add a chord, a note or a recording.');
      }
      const seg = arrRef.current.segments.find((s) => s.sectionIndex === api.current().activeSection);
      const inSection = seg && engine.tick >= seg.start && engine.tick < seg.start + seg.length;
      const r = await engine.start(arrRef.current, opts, getTransport().scope === 'section' && seg && !inSection ? seg.start : undefined);
      reportLoad(r);
      if (mine === seq.current) setTransportStatus(r.started && engine.playing ? 'playing' : 'stopped');
    } catch { toast('Audio could not start on this device.'); setTransportStatus('stopped'); }
    finally { if (mine === seq.current) starting.current = false; }
  }, [api, reportLoad, toast]);
  // Recording runs the same song, but past its end, once through, and without what it is about to replace.
  useEffect(() => {
    /** The recordings of the song that are heard meanwhile. */
    const aside = (r: Taking) => { looping.current = r.loop; return (replacing.current = (x: Project) => thinArrangement({ ...renderArrangement(x), clips: heardMeanwhile(x, r).filter((c) => !c.mute).sort((a, b) => a.start - b.start) }, x.freezes).clips!.slice()); };
    connectRecorder({
    api, toast, untoast, explain: () => setDialog('recording'),
    halt: () => { engine.stop(); setTransportStatus('stopped'); },
    begin: async (from, r) => {
      const mine = ++seq.current;
      setTransportStatus('loading');
      try {
        const opts = optRef.current(), song = api.current();
        const kept = aside(r);
        const res = await engine.start({ ...liveArrangement(song), clips: kept(song) }, { ...opts, open: true, loop: r.loop ? opts.loop : null }, from);
        reportLoad(res);
        if (mine === seq.current) setTransportStatus(res.started && engine.playing ? 'playing' : 'stopped');
        return res.started && mine === seq.current;
      } catch { toast('Audio could not start on this device.'); setTransportStatus('stopped'); return false; }
    },
    join: (r) => { const o = optRef.current(), song = api.current(); engine.update({ ...o, open: true, loop: r.loop ? o.loop : null }, { ...liveArrangement(song), clips: aside(r)(song) }); },
    leave: () => { const song = api.current(); engine.update({ ...optRef.current(), open: false }, liveArrangement(song)); },
    });
  }, [api, toast, untoast, reportLoad]);
  // A crash or a closed tab may have cut off a recording. What reached the disk can still be had.
  useEffect(() => {
    void strandedTakes().then((takes) => {
      if (!takes.length) return;
      toast(takes.length === 1 ? `The recording "${takes[0].name}" was cut off when StageWrite closed.` : `${takes.length} recordings were cut off when StageWrite closed.`, { label: 'Recover', run: () => {
        void putBackTakes(takes).then(
          ({ saved, placed }) => toast(!saved ? 'Nothing had been written of it yet.' : placed === saved ? 'Recovered, and back on its track. It is under Sounds in the browser too.' : placed ? 'Recovered. What belongs to this song is back on its track, and everything is under Sounds in the browser.' : 'Recovered. You will find it under Sounds in the browser.'),
          () => toast('It could not be recovered. It is kept, so you can try again.'),
        );
      } }, true);
    }).catch(() => { /* asked again next time */ });
  }, [toast]);
  // The input belongs to a track: when that is gone, so is the reason to listen. What is heard of it follows the knobs.
  useEffect(() => followSong(p), [p]);
  // Without a database, sounds are gone when the page closes, and nothing else would say so.
  useEffect(() => { void assetsPersist().then((ok) => { if (!ok) toast('Sounds cannot be stored on this device right now. Recordings and imports are lost when this page closes, unless you export the song as a package.', undefined, true); }); }, [toast]);
  const goToStart = useCallback(() => {
    const seg = arrRef.current.segments.find((s) => s.sectionIndex === api.current().activeSection);
    engine.seek(getTransport().scope === 'section' && seg ? seg.start : 0);
  }, [api]);
  useEffect(() => () => { audition.stop(); engine.stop(); }, []);
  useEffect(() => { if (mode !== 'tune') return; if (getRecording().status === 'recording') void stopRecording(); else if (engine.playing) engine.stop(); }, [mode]);
  useEffect(() => connectLevels(toast, untoast), [toast, untoast]);
  useEffect(installShortcuts, []);
  useEffect(installEscape, []);

  const watching = useRef(false);
  useEffect(() => {
    if (watching.current) return;
    watching.current = true;
    watchForUpdates((apply) => {
      const run = () => { if (isTouched(api.current())) writeJournal(api.current(), true); apply(); };
      setInstallUpdate(() => run);
      toast('A new version of StageWrite is ready.', { label: 'Reload', run }, true);
    });
  }, [api, toast]);

  const auditionChord = useCallback((c: Chord) => { void engine.audition(c, api.current().playback.instrument).then(reportLoad); }, [api, reportLoad]);

  const studio: Studio = useMemo(() => ({
    api, project: p, section, track, flats, spell, diagram, setDiagram, toast, openDialog: setDialog, togglePlay: () => { void togglePlay(); }, auditionChord,
  }), [api, p, section, track, flats, spell, diagram, toast, togglePlay, auditionChord]);

  // With few controls, a new song begins on the first screen, where the ways to begin are explained.
  const newSong = useCallback(() => { if (getUi().level === 'simple') { setUi({ mode: 'start' }); return; } switchTo(withPlayers(newProject())); setUi({ mode: 'studio', fresh: 'chords' }); }, [switchTo]);
  const newEmpty = useCallback(() => { switchTo(withPlayers(emptyProject())); setUi({ mode: 'studio', trackId: null, fresh: 'empty' }); }, [switchTo]);
  useGlobalCommands({ studio, goToStart, newSong, newEmpty, theme, dark, setTheme, update: installUpdate });

  return (
    <StudioContext.Provider value={studio}>
      <div className="app" data-mode={mode}>
        <TopBar />
        {(mode === 'studio' || mode === 'learn') && <TransportBar onStart={goToStart} />}
        <main className="stage" id="main" aria-label={PLACES[mode]}>
          {mode === 'studio' && <h1 className="sr-only">Song</h1>}
          <SongGuard report={report} />
          {mode === 'start' && <div className="page"><StartView /></div>}
          {mode === 'studio' && <Workspace arrangement={arrangement} />}
          {mode === 'projects' && <ProjectsView />}
          {mode === 'learn' && <div className="page"><LearnView api={api} flats={flats} diagram={diagram} onDiagram={setDiagram} toast={toast} onGoWrite={() => showEditor('chords')} /></div>}
          {mode === 'tune' && <div className="page"><TuneView flats={flats} /></div>}
        </main>
        <MobileNav />
        <Dialogs open={dialog} onClose={() => setDialog(null)} prefs={{ theme, setTheme, spelling, setSpelling, diagram, setDiagram }} arrangement={arrangement} />
        <HelpHost />
        <Toasts toasts={toasts} dismiss={dismiss} />
        <LivePlaying />
      </div>
    </StudioContext.Provider>
  );
}

