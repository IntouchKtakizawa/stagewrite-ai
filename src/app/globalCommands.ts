import { engine } from '../audio/engine';
import { layoutSong } from '../audio/arrange';
import { barAt, nextBar, tickOfBar } from '../music/metre';
import { addSection, addTrack, duplicateSection, LIMITS, newTrack, transposeSong } from '../state/project';
import { useCommands, type Command } from './commands';
import { cancelRecording, finishRecording, startRecording, useRecording } from './recording';
import { setPlayScope, useTransport } from './transport';
import { useLayout } from './layout';
import { setUi, showEditor, toggleInspector, useUi, type EditorId, type Studio, type ThemePref } from './studio';

interface Args { studio: Studio; goToStart: () => void; newSong: () => void; newEmpty: () => void; theme: ThemePref; dark: boolean; setTheme: (t: ThemePref) => void; update: (() => void) | null }

const EDITOR_NAMES: [EditorId, string][] = [['chords', 'Chords'], ['piano', 'Piano roll'], ['score', 'Score'], ['drums', 'Drums'], ['mixer', 'Mixer'], ['lyrics', 'Lyrics'], ['audio', 'Audio'], ['sampler', 'Sampler'], ['play', 'Play by hand']];

/** Commands that work anywhere. Editors add their own while they are open. */
export function useGlobalCommands({ studio, goToStart, newSong, newEmpty, theme, dark, setTheme, update: installUpdate }: Args) {
  const { api, project: p, openDialog, togglePlay } = studio;
  const { update } = api;
  const mode = useUi((s) => s.mode);
  const editor = useUi((s) => s.editor);
  const pane = useUi((s) => s.pane);
  const phone = useLayout() === 'phone';
  const inspectorOpen = useUi((s) => s.inspectorOpen);
  const browser = useUi((s) => s.browser);
  const scope = useTransport((s) => s.scope);
  const playing = useTransport((s) => s.status !== 'stopped');
  const recording = useRecording((s) => s.status === 'recording');
  const pb = p.playback;
  const flip = (k: 'loop' | 'metronome' | 'countIn' | 'humanize') => update((prev) => ({ ...prev, playback: { ...prev.playback, [k]: !prev.playback[k] } }));
  const moreSections = p.sections.length < LIMITS.sections;
  const fullSections = `a song can have ${LIMITS.sections} sections`;

  const commands: Command[] = [
    { id: 'file.new', label: 'New song', menu: 'File', group: 'new', keys: ['Alt+N'], run: newSong },
    { id: 'file.empty', label: 'New empty project', menu: 'File', group: 'new', keys: ['Alt+Shift+N'], run: newEmpty },
    { id: 'file.template', label: 'New from template…', menu: 'File', group: 'new', run: () => openDialog('new') },
    { id: 'file.projects', label: 'Open project…', menu: 'File', group: 'new', keys: ['Mod+O'], run: () => setUi({ mode: 'projects' }) },
    { id: 'file.import', label: 'Import…', menu: 'File', group: 'io', keys: ['Mod+I'], run: () => openDialog('import') },
    { id: 'file.export', label: 'Export…', menu: 'File', group: 'io', keys: ['Mod+E'], run: () => openDialog('export') },
    { id: 'file.history', label: 'Version history…', menu: 'File', group: 'history', run: () => openDialog('history') },
    { id: 'file.settings', label: 'Settings…', menu: 'File', group: 'settings', keys: ['Mod+,'], run: () => openDialog('settings') },

    { id: 'edit.undo', label: 'Undo', menu: 'Edit', group: 'undo', keys: ['Mod+Z'], enabled: api.canUndo, why: 'nothing to undo', repeat: true, run: api.undo },
    { id: 'edit.redo', label: 'Redo', menu: 'Edit', group: 'undo', keys: ['Mod+Shift+Z', 'Mod+Y'], enabled: api.canRedo, why: 'nothing to redo', repeat: true, run: api.redo },

    { id: 'song.section', label: 'Add section', menu: 'Song', group: 'section', keys: ['Alt+S'], enabled: moreSections, why: fullSections, run: () => update(addSection) },
    { id: 'song.duplicate', label: 'Duplicate section', menu: 'Song', group: 'section', keys: ['Alt+D'], enabled: moreSections, why: fullSections, run: () => update((prev) => duplicateSection(prev, prev.activeSection)) },
    { id: 'song.track', label: 'Add track', menu: 'Song', group: 'track', keys: ['Alt+T'], enabled: p.tracks.length < LIMITS.tracks, why: `a song can have ${LIMITS.tracks} tracks`, run: () => { const t = newTrack('piano', `Track ${p.tracks.length + 1}`); update((prev) => addTrack(prev, t)); setUi({ trackId: t.id }); } },
    { id: 'song.up', label: 'Transpose song up a semitone', menu: 'Song', group: 'key', keys: ['Alt+ArrowUp'], repeat: true, run: () => update((prev) => transposeSong(prev, 1)) },
    { id: 'song.down', label: 'Transpose song down a semitone', menu: 'Song', group: 'key', keys: ['Alt+ArrowDown'], repeat: true, run: () => update((prev) => transposeSong(prev, -1)) },
    { id: 'song.compose', label: 'Compose…', menu: 'Song', group: 'compose', keys: ['G'], run: () => setUi({ mode: 'studio', inspectorOpen: true, inspector: 'compose', pane: 'inspector' }) },

    { id: 'play.toggle', label: playing ? 'Stop' : 'Play', menu: 'Playback', group: 'play', keys: ['Space'], enabled: mode !== 'tune', why: 'the tuner is open', run: togglePlay },
    { id: 'play.record', label: recording ? 'Stop recording' : 'Record', menu: 'Playback', group: 'play', keys: ['R'], enabled: mode !== 'tune', why: 'the tuner is open', run: () => { void (recording ? finishRecording() : startRecording()); } },
    { id: 'play.discard', label: 'Discard this recording', menu: 'Playback', group: 'play', enabled: recording, why: 'nothing is being recorded', run: () => { void cancelRecording(); } },
    { id: 'play.input', label: 'Recording input…', menu: 'Playback', group: 'play', run: () => openDialog('recording') },
    { id: 'play.start', label: 'Go to start', menu: 'Playback', group: 'play', keys: ['Enter', 'Home'], run: goToStart },
    { id: 'play.back', label: 'Back one bar', menu: 'Playback', group: 'play', keys: [','], repeat: true, run: () => { const { metres } = layoutSong(p), { bar, start } = barAt(metres, engine.tick); engine.seek(start < engine.tick ? start : tickOfBar(metres, Math.max(0, bar - 1))); } },
    { id: 'play.forward', label: 'Forward one bar', menu: 'Playback', group: 'play', keys: ['.'], repeat: true, run: () => engine.seek(nextBar(layoutSong(p).metres, engine.tick)) },
    { id: 'play.section', label: 'Play only this section', menu: 'Playback', group: 'options', keys: ['S'], checked: scope === 'section', run: () => setPlayScope(scope === 'section' ? 'song' : 'section') },
    { id: 'play.loop', label: 'Loop', menu: 'Playback', group: 'options', keys: ['L'], checked: pb.loop, run: () => flip('loop') },
    { id: 'play.metronome', label: 'Metronome', menu: 'Playback', group: 'options', keys: ['K'], checked: pb.metronome, run: () => flip('metronome') },
    { id: 'play.countin', label: 'Count-in', menu: 'Playback', group: 'options', checked: pb.countIn, run: () => flip('countIn') },
    { id: 'play.humanize', label: 'Humanise the band', menu: 'Playback', group: 'options', checked: pb.humanize, run: () => flip('humanize') },

    ...EDITOR_NAMES.map(([id, label], i): Command => ({ id: `view.${id}`, label, menu: 'View', group: 'editor', keys: [String(i + 1)], checked: mode === 'studio' && editor === id, run: () => showEditor(id) })),
    { id: 'view.inspector', label: 'Inspector', menu: 'View', group: 'panels', keys: ['I'], checked: mode === 'studio' && (phone ? pane === 'inspector' : inspectorOpen), run: toggleInspector },
    { id: 'view.browser', label: 'Sounds, instruments and effects', menu: 'View', group: 'panels', keys: ['B'], checked: mode === 'studio' && browser !== null, run: () => setUi({ mode: 'studio', browser: browser ? null : 'sounds' }) },
    { id: 'view.projects', label: 'Projects', menu: 'View', group: 'modes', checked: mode === 'projects', run: () => setUi({ mode: 'projects' }) },
    { id: 'view.learn', label: 'Learn', menu: 'View', group: 'modes', checked: mode === 'learn', run: () => setUi({ mode: 'learn' }) },
    { id: 'view.tuner', label: 'Tuner', menu: 'View', group: 'modes', checked: mode === 'tune', run: () => setUi({ mode: 'tune' }) },
    { id: 'view.theme', label: dark ? 'Use light theme' : 'Use dark theme', menu: 'View', group: 'theme', run: () => setTheme(dark ? 'light' : 'dark') },
    { id: 'view.system', label: 'Match the system theme', menu: 'View', group: 'theme', checked: theme === 'system', run: () => setTheme(theme === 'system' ? (dark ? 'dark' : 'light') : 'system') },

    { id: 'help.palette', label: 'Find a command…', menu: 'Help', keys: ['Mod+K'], run: () => openDialog('palette') },
    { id: 'help.shortcuts', label: 'Keyboard shortcuts', menu: 'Help', keys: ['?'], run: () => openDialog('shortcuts') },
    { id: 'help.update', label: 'Update StageWrite', menu: 'Help', group: 'update', hidden: !installUpdate, enabled: !!installUpdate, run: () => installUpdate?.() },
  ];
  useCommands(commands, 'app');
}
