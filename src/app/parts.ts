// Everything that is not needed for the first picture. Each editor and dialog is its own download.
import { part, type Part } from '../components/part';
import { getLayout } from './layout';
import { getUi, visibleEditor, type EditorId } from './studio';

export const ChordsEditor = part(() => import('../features/chords/ChordsEditor').then((m) => m.ChordsEditor));
export const PianoRoll = part(() => import('../features/pianoroll/PianoRoll').then((m) => m.PianoRoll));
/** The engraver is by far the largest part, so it is not fetched ahead of time. */
export const ScoreView = part(() => import('../features/score/ScoreView').then((m) => m.ScoreView));
export const DrumEditor = part(() => import('../features/band/DrumEditor').then((m) => m.DrumEditor));
export const Mixer = part(() => import('../features/band/Mixer').then((m) => m.Mixer));
export const LyricsEditor = part(() => import('../features/lyrics/LyricsEditor').then((m) => m.LyricsEditor));
export const AudioEditor = part(() => import('../features/audio/AudioEditor').then((m) => m.AudioEditor));
export const SamplerEditor = part(() => import('../features/sampler/SamplerEditor').then((m) => m.SamplerEditor));
export const BeatGenerator = part(() => import('../features/generate/BeatGenerator').then((m) => m.BeatGenerator));
export const Mastering = part(() => import('../features/mixer/Mastering').then((m) => m.Mastering));
export const PlayEditor = part(() => import('../features/play/PlayEditor').then((m) => m.PlayEditor));
export const Browser = part(() => import('../features/browser/Browser').then((m) => m.Browser));
export const Inspector = part(() => import('../features/inspector/Inspector').then((m) => m.Inspector));

export const ProjectsView = part(() => import('../features/projects/ProjectsView').then((m) => m.ProjectsView));
export const StartView = part(() => import('../views/StartView').then((m) => m.StartView));
export const LearnView = part(() => import('../views/LearnView').then((m) => m.LearnView));
export const TuneView = part(() => import('../views/TuneView').then((m) => m.TuneView));

export const ExportDialog = part(() => import('../features/io/ExportDialog').then((m) => m.ExportDialog));
export const ImportDialog = part(() => import('../features/io/ImportDialog').then((m) => m.ImportDialog));
export const HistoryDialog = part(() => import('../features/projects/HistoryDialog').then((m) => m.HistoryDialog));
export const TemplateDialog = part(() => import('../features/projects/TemplateDialog').then((m) => m.TemplateDialog));
export const RecordingPanel = part(() => import('../features/record/RecordingPanel').then((m) => m.RecordingPanel));
/** Not fetched ahead of time: many people never open it. */
export const HelpPanel = part(() => import('../features/help/HelpPanel').then((m) => m.HelpPanel));
export const ShortcutSheet = part(() => import('../features/help/ShortcutSheet').then((m) => m.ShortcutSheet));
export const SettingsPanel = part(() => import('../features/settings/SettingsPanel').then((m) => m.SettingsPanel));

type Preload = Pick<Part<object>, 'preload'>;
const EDITORS: Record<EditorId, Preload> = { chords: ChordsEditor, piano: PianoRoll, score: ScoreView, drums: DrumEditor, mixer: Mixer, lyrics: LyricsEditor, audio: AudioEditor, sampler: SamplerEditor, play: PlayEditor, master: Mastering, generate: BeatGenerator };

/** What the first render will show. */
export function preloadVisible(): Promise<unknown> {
  const { mode, inspectorOpen, pane } = getUi(), editor = visibleEditor(getUi());
  if (mode === 'start') return StartView.preload();
  if (mode === 'projects') return ProjectsView.preload();
  if (mode === 'learn') return LearnView.preload();
  if (mode === 'tune') return TuneView.preload();
  const phone = getLayout() === 'phone';
  const inspector = phone ? pane === 'inspector' : inspectorOpen;
  return Promise.all([...(!phone || pane === 'editor' ? [EDITORS[editor].preload()] : []), ...(inspector ? [Inspector.preload()] : [])]);
}

/** Fetch the rest one at a time while nothing else is happening, so that opening an editor is instant. */
export async function preloadAll() {
  const rest: Preload[] = [ChordsEditor, PianoRoll, Inspector, Mixer, DrumEditor, LyricsEditor, Browser, AudioEditor, SamplerEditor, PlayEditor, BeatGenerator, Mastering, ProjectsView, ExportDialog, ImportDialog, RecordingPanel, SettingsPanel, ShortcutSheet, TemplateDialog, HistoryDialog, StartView, LearnView, TuneView];
  for (const p of rest) {
    await new Promise((r) => { if ('requestIdleCallback' in window) requestIdleCallback(r, { timeout: 2000 }); else setTimeout(r, 50); });
    await p.preload();
  }
}
