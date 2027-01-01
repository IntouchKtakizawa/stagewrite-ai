import { engine } from '../audio/engine';
import { layoutSong } from '../audio/arrange';
import { barAt, nextBar, tickOfBar } from '../music/metre';
import { addSection, addTrack, duplicateSection, LIMITS, newTrack, transposeSong } from '../state/project';
import { useCommands, type Command } from './commands';
import { editTempo, focusOn } from './focusOn';
import { EDITORS, LEVELS } from './levels';
import { useRecordTarget } from './record';
import { redoAloud, undoAloud } from './steps';
import { cancelRecording, finishRecording, startRecording, useRecording } from './recording';
import { setPlayScope, useTransport } from './transport';
import { useLayout } from './layout';
import { setView } from '../features/mixer/view';
import { wantEffects } from '../features/browser/wanted';
import { setUi, showEditor, toggleBrowser, toggleInspector, useEditor, useLevel, useSide, useUi, type Studio, type ThemePref } from './studio';

interface Args { studio: Studio; goToStart: () => void; newSong: () => void; newEmpty: () => void; theme: ThemePref; dark: boolean; setTheme: (t: ThemePref) => void; update: (() => void) | null }

const browse = (tab: 'sounds' | 'instruments' | 'effects') => () => setUi({ mode: 'studio', browser: tab });
const EFFECT = 'Add an effect to the track', SOUNDS = 'Ready-made sounds for the track';
/** The effects, already looking for what was typed. */
const browseEffects = (label: string) => (typed: string) => { wantEffects(typed, label); setUi({ mode: 'studio', browser: 'effects' }); };
const inSong = (open: () => void) => () => { setUi({ mode: 'studio' }); open(); };
const FIND: { id: string; label: string; menu: Command['menu']; run: () => void; search?: (typed: string) => void }[] = [
  { id: 'sounds', label: 'Browse sounds and recordings', menu: 'View', run: browse('sounds') },
  { id: 'instruments', label: 'Browse instruments and kits', menu: 'View', run: browse('instruments') },
  { id: 'effects', label: EFFECT, menu: 'View', run: () => browseEffects(EFFECT)(''), search: browseEffects(EFFECT) },
  { id: 'chains', label: SOUNDS, menu: 'View', run: () => browseEffects(SOUNDS)(''), search: browseEffects(SOUNDS) },
  { id: 'tempo', label: 'Tempo of the song…', menu: 'Song', run: inSong(editTempo) },
  { id: 'finish', label: 'Finish of the song…', menu: 'Song', run: () => { setUi({ mode: 'studio', inspectorOpen: true, inspector: 'details', pane: 'inspector', insertId: null }); focusOn('select[aria-label="Finish of the song"]'); } },
  { id: 'plugins', label: 'Browse plugins', menu: 'View', run: browse('effects') },
  { id: 'patch', label: 'Synthesiser of the track', menu: 'View', run: browse('instruments') },
  { id: 'notes', label: 'Quantise, humanise and shape notes', menu: 'Notes', run: () => showEditor('piano') },
  { id: 'audio', label: 'Trim, fade, tune and stretch a recording', menu: 'Edit', run: () => showEditor('audio') },
  { id: 'slice', label: 'Chop a recording into pads', menu: 'Edit', run: () => showEditor('sampler') },
  { id: 'print', label: 'Open the score to print it', menu: 'File', run: () => showEditor('score') },
  { id: 'meters', label: 'Loudness and spectrum meters', menu: 'View', run: () => { showEditor('mixer'); setView({ meters: true }); } },
  { id: 'bus', label: 'Buses, sends and groups', menu: 'View', run: () => showEditor('mixer') },
  { id: 'master', label: 'Mastering', menu: 'View', run: () => { showEditor('mixer'); setView({ page: 'mastering' }); } },
];

/** Commands that work anywhere. Editors add their own while they are open. */
export function useGlobalCommands({ studio, goToStart, newSong, newEmpty, theme, dark, setTheme, update: installUpdate }: Args) {
  const { api, project: p, openDialog, togglePlay } = studio;
  const { update } = api;
  const mode = useUi((s) => s.mode);
  const editor = useEditor(), side = useSide(), level = useLevel(), record = useRecordTarget(studio);
  const pane = useUi((s) => s.pane);
  const layout = useLayout(), phone = layout === 'phone', desk = layout === 'desk';
  const inspectorOpen = useUi((s) => s.inspectorOpen);
  const browser = useUi((s) => s.browser);
  const scope = useTransport((s) => s.scope);
  const playing = useTransport((s) => s.status !== 'stopped');
  const recording = useRecording((s) => s.status === 'recording');
  const pb = p.playback;
  // The song is only on the screen in its own page. Changing it from another one would happen out of sight.
  const here = mode !== 'start', away = 'choose how to begin first', silent = mode === 'tune' || mode === 'start', why = mode === 'tune' ? 'the tuner is open' : 'choose how to begin first';
  const flip = (k: 'loop' | 'metronome' | 'countIn' | 'humanize') => update((prev) => ({ ...prev, playback: { ...prev.playback, [k]: !prev.playback[k] } }));
  const moreSections = p.sections.length < LIMITS.sections;
  const fullSections = `a song can have ${LIMITS.sections} sections`;

  const commands: Command[] = [
    { id: 'file.new', label: 'New song', menu: 'File', group: 'new', keys: ['Alt+N'], run: newSong },
    { id: 'file.empty', label: 'New empty song', menu: 'File', group: 'new', keys: ['Alt+Shift+N'], run: newEmpty },
    { id: 'file.template', label: 'New from template…', menu: 'File', group: 'new', run: () => openDialog('new') },
    { id: 'file.projects', label: 'Open song…', menu: 'File', group: 'new', keys: ['Mod+O'], run: () => setUi({ mode: 'projects' }) },
    { id: 'file.import', label: 'Import…', menu: 'File', group: 'io', keys: ['Mod+I'], run: () => openDialog('import') },
    { id: 'file.export', label: 'Export…', menu: 'File', group: 'io', keys: ['Mod+E'], run: () => openDialog('export') },
    { id: 'file.sheet', label: 'Print words and chords…', menu: 'File', group: 'io', keys: ['Mod+P'], enabled: mode === 'studio' && (!!p.notes.trim() || p.sections.some((s) => s.chords.length)), why: mode === 'studio' ? 'there are no words or chords yet' : 'open the song first', holdsKey: true, run: () => {
      if (mode !== 'studio') { studio.toast('Open the song to print it.'); return; }
      if (!p.notes.trim() && !p.sections.some((s) => s.chords.length)) { studio.toast('There are no words or chords to print yet.'); return; }
      void import('../features/lyrics/printSheet').then((m) => m.printSheet(p, studio.flats, studio.spell)); } },
    { id: 'file.history', label: 'Version history…', menu: 'File', group: 'history', run: () => openDialog('history') },
    { id: 'file.settings', label: 'Settings…', menu: 'File', group: 'settings', keys: ['Mod+,'], run: () => openDialog('settings') },

    { id: 'edit.undo', label: 'Undo', menu: 'Edit', group: 'undo', keys: ['Mod+Z'], enabled: api.canUndo, why: 'nothing to undo', repeat: true, run: () => undoAloud(api) },
    { id: 'edit.redo', label: 'Redo', menu: 'Edit', group: 'undo', keys: ['Mod+Shift+Z', 'Mod+Y'], enabled: api.canRedo, why: 'nothing to redo', repeat: true, run: () => redoAloud(api) },

    { id: 'song.section', label: 'Add section', menu: 'Song', group: 'section', keys: ['Alt+S'], enabled: here && moreSections, why: here ? fullSections : away, run: () => update(addSection) },
    { id: 'song.duplicate', label: 'Duplicate section', menu: 'Song', group: 'section', keys: ['Alt+D'], enabled: here && moreSections, why: here ? fullSections : away, run: () => update((prev) => duplicateSection(prev, prev.activeSection)) },
    { id: 'song.track', label: 'Add track', menu: 'Song', group: 'track', keys: ['Alt+T'], enabled: here && p.tracks.length < LIMITS.tracks, why: here ? `a song can have ${LIMITS.tracks} tracks` : away, run: () => { const t = newTrack('piano', `Track ${p.tracks.length + 1}`); update((prev) => addTrack(prev, t)); setUi({ trackId: t.id }); } },
    { id: 'song.up', label: 'Transpose song up a semitone', menu: 'Song', group: 'key', keys: ['Alt+ArrowUp'], enabled: here, why: away, repeat: true, run: () => update((prev) => transposeSong(prev, 1)) },
    { id: 'song.down', label: 'Transpose song down a semitone', menu: 'Song', group: 'key', keys: ['Alt+ArrowDown'], enabled: here, why: away, repeat: true, run: () => update((prev) => transposeSong(prev, -1)) },
    { id: 'song.compose', label: 'Compose…', menu: 'Song', group: 'compose', keys: ['G'], run: () => setUi({ mode: 'studio', inspectorOpen: true, inspector: 'compose', pane: 'inspector', insertId: null }) },

    { id: 'play.toggle', label: playing ? 'Stop' : 'Play', menu: 'Playback', group: 'play', keys: ['Space'], enabled: !silent, why, run: togglePlay },
    { id: 'play.record', label: recording || (level === 'simple' && record.recording) ? 'Stop recording' : 'Record', menu: 'Playback', group: 'play', keys: ['R'], enabled: !silent, why, run: () => { if (level === 'simple') record.toggle(); else void (recording ? finishRecording() : startRecording()); } },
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

    ...EDITORS.map(({ id, label, command = label }, i): Command => ({ id: `view.${id}`, label: command, menu: 'View', group: 'editor', keys: [String(i + 1)], checked: mode === 'studio' && (editor === id || side === id), run: () => showEditor(id) })),
    { id: 'view.side', label: side ? 'Close the second editor' : 'Two editors side by side', menu: 'View', group: 'panels', keys: ['Shift+D'], enabled: desk, why: 'it needs a wider window', checked: mode === 'studio' && !!side, run: () => setUi({ mode: 'studio', side: side ? null : editor === 'mixer' ? 'piano' : 'mixer' }) },
    { id: 'view.inspector', label: 'Inspector', menu: 'View', group: 'panels', keys: ['I'], checked: mode === 'studio' && (phone ? pane === 'inspector' : inspectorOpen), run: toggleInspector },
    { id: 'view.browser', label: 'Sounds, instruments and effects', menu: 'View', group: 'panels', keys: ['B'], checked: mode === 'studio' && browser !== null, run: toggleBrowser },
    ...LEVELS.map((l): Command => ({ id: `level.${l.id}`, label: `${l.label} controls`, menu: 'View', group: 'level', checked: level === l.id, run: () => setUi({ level: l.id }) })),
    { id: 'view.start', label: 'First screen', menu: 'View', group: 'modes', checked: mode === 'start', run: () => setUi({ mode: 'start' }) },
    { id: 'view.projects', label: 'Projects', menu: 'View', group: 'modes', checked: mode === 'projects', run: () => setUi({ mode: 'projects' }) },
    { id: 'view.learn', label: 'Learn', menu: 'View', group: 'modes', checked: mode === 'learn', run: () => setUi({ mode: 'learn' }) },
    { id: 'view.tuner', label: 'Tuner', menu: 'View', group: 'modes', checked: mode === 'tune', run: () => setUi({ mode: 'tune' }) },
    { id: 'view.theme', label: dark ? 'Use light theme' : 'Use dark theme', menu: 'View', group: 'theme', run: () => setTheme(dark ? 'light' : 'dark') },
    { id: 'view.system', label: 'Match the system theme', menu: 'View', group: 'theme', checked: theme === 'system', run: () => setTheme(theme === 'system' ? (dark ? 'dark' : 'light') : 'system') },

    // What has its home inside an editor or a panel, so that the search can lead there.
    { id: 'find.save', label: 'Save a version (songs save by themselves)…', menu: 'File', hidden: true, run: () => openDialog('history') },
    ...FIND.map((f): Command => ({ id: `find.${f.id}`, label: f.label, menu: f.menu, hidden: true, run: f.run, search: f.search })),

    { id: 'help.palette', label: 'Find a command…', menu: 'Help', keys: ['Mod+K'], run: () => openDialog('palette') },
    { id: 'help.shortcuts', label: 'Keyboard shortcuts', menu: 'Help', keys: ['?'], run: () => openDialog('shortcuts') },
    { id: 'help.update', label: 'Update StageWrite', menu: 'Help', group: 'update', hidden: !installUpdate, enabled: !!installUpdate, run: () => installUpdate?.() },
  ];
  useCommands(commands, 'app');
}
