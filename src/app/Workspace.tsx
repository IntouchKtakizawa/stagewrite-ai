import { lazy, Suspense, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import type { Arrangement } from '../audio/arrange';
import { IconChords, IconDrums, IconLyrics, IconMixer, IconPiano, IconScore } from '../components/Icons';
import { useMediaQuery } from '../components/ui';
import { ArrangeView } from '../features/arrange/ArrangeView';
import { DrumEditor } from '../features/band/DrumEditor';
import { Mixer } from '../features/band/Mixer';
import { ChordsEditor } from '../features/chords/ChordsEditor';
import { Inspector } from '../features/inspector/Inspector';
import { LyricsEditor } from '../features/lyrics/LyricsEditor';
import { PianoRoll } from '../features/pianoroll/PianoRoll';
import { setUi, useStudio, useUi, type EditorId } from './studio';

// The engraver is large, so it is only fetched when a score is opened.
const ScoreView = lazy(() => import('../features/score/ScoreView').then((m) => ({ default: m.ScoreView })));

const EDITORS: { id: EditorId; label: string; Icon: typeof IconChords }[] = [
  { id: 'chords', label: 'Chords', Icon: IconChords },
  { id: 'piano', label: 'Piano roll', Icon: IconPiano },
  { id: 'score', label: 'Score', Icon: IconScore },
  { id: 'drums', label: 'Drums', Icon: IconDrums },
  { id: 'mixer', label: 'Mixer', Icon: IconMixer },
  { id: 'lyrics', label: 'Lyrics', Icon: IconLyrics },
];

function EditorTabs() {
  const editor = useUi((s) => s.editor);
  const ref = useRef<HTMLDivElement>(null);
  const onKey = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const i = (EDITORS.findIndex((x) => x.id === editor) + d + EDITORS.length) % EDITORS.length;
    setUi({ editor: EDITORS[i].id });
    ref.current?.querySelectorAll('button')[i]?.focus();
  };
  return (
    <div className="editor-tabs" role="tablist" aria-label="Editor" ref={ref} onKeyDown={onKey}>
      {EDITORS.map(({ id, label, Icon }) => (
        <button key={id} role="tab" id={`tab-${id}`} aria-selected={editor === id} aria-controls="editor-panel" tabIndex={editor === id ? 0 : -1} onClick={() => setUi({ editor: id })}><Icon size={16} />{label}</button>
      ))}
    </div>
  );
}

/** Arrangement above, editor below, inspector at the side. On phones, one of them at a time. */
export function Workspace({ arrangement }: { arrangement: Arrangement }) {
  const { project } = useStudio();
  const editor = useUi((s) => s.editor);
  const pane = useUi((s) => s.pane);
  const split = useUi((s) => s.split);
  const inspectorOpen = useUi((s) => s.inspectorOpen);
  const phone = useMediaQuery('(max-width: 767px)');
  const root = useRef<HTMLDivElement>(null);

  const setSplit = (v: number) => setUi({ split: Math.min(0.75, Math.max(0.15, v)) });
  const onDrag = (e: PointerEvent) => {
    if (!(e.currentTarget as Element).hasPointerCapture(e.pointerId)) return;
    const r = root.current!.getBoundingClientRect();
    setSplit((e.clientY - r.top) / r.height);
  };

  const showArrange = !phone || pane === 'arrange';
  const showEditor = !phone || pane === 'editor';
  const showInspector = phone ? pane === 'inspector' : inspectorOpen;
  return (
    <div className="workspace" data-inspector={showInspector}>
      <div className="work-main" ref={root} style={phone ? undefined : { gridTemplateRows: `minmax(96px, ${split}fr) 5px minmax(160px, ${1 - split}fr)` }}>
        {showArrange && <section className="pane pane-arrange" aria-label="Arrangement"><ArrangeView arrangement={arrangement} /></section>}
        {!phone && (
          <div className="splitter" role="separator" aria-orientation="horizontal" aria-label="Resize arrangement" aria-valuenow={Math.round(split * 100)} aria-valuemin={15} aria-valuemax={75} tabIndex={0} data-owns-arrows
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={onDrag} onDoubleClick={() => setSplit(0.36)}
            onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setSplit(split + (e.key === 'ArrowUp' ? -0.04 : 0.04)); } }} />
        )}
        {showEditor && (
          <section className="pane pane-editor" aria-label="Editor">
            <EditorTabs />
            <div className="editor-body" role="tabpanel" id="editor-panel" aria-labelledby={`tab-${editor}`}>
              <Suspense fallback={<div className="pane-loading" role="status">Loading score</div>}>
                {editor === 'chords' && <ChordsEditor key={project.id} />}
                {editor === 'piano' && <PianoRoll arrangement={arrangement} />}
                {editor === 'score' && <ScoreView arrangement={arrangement} />}
                {editor === 'drums' && <DrumEditor />}
                {editor === 'mixer' && <Mixer />}
                {editor === 'lyrics' && <LyricsEditor />}
              </Suspense>
            </div>
          </section>
        )}
      </div>
      {showInspector && <aside className="pane pane-inspector" aria-label="Inspector"><Inspector /></aside>}
    </div>
  );
}
