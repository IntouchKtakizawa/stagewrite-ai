import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { Arrangement } from '../audio/arrange';
import { IconAudio, IconChords, IconDrums, IconLyrics, IconMixer, IconPiano, IconPlayByHand, IconSampler, IconScore, IconX } from '../components/Icons';
import { ArrangeView } from '../features/arrange/ArrangeView';
import { tipOf, useAllCommands } from './commands';
import { useLayout } from './layout';
import { AudioEditor, Browser, ChordsEditor, DrumEditor, Inspector, LyricsEditor, Mixer, PianoRoll, PlayEditor, SamplerEditor, ScoreView } from './parts';
import { arm, disarm, useRecording } from './recording';
import { setUi, useStudio, useUi, type EditorId } from './studio';

const EDITORS: { id: EditorId; label: string; Icon: typeof IconChords }[] = [
  { id: 'chords', label: 'Chords', Icon: IconChords },
  { id: 'piano', label: 'Piano roll', Icon: IconPiano },
  { id: 'score', label: 'Score', Icon: IconScore },
  { id: 'drums', label: 'Drums', Icon: IconDrums },
  { id: 'mixer', label: 'Mixer', Icon: IconMixer },
  { id: 'lyrics', label: 'Lyrics', Icon: IconLyrics },
  { id: 'audio', label: 'Audio', Icon: IconAudio },
  { id: 'sampler', label: 'Sampler', Icon: IconSampler },
  { id: 'play', label: 'Play', Icon: IconPlayByHand },
];

function EditorTabs() {
  const editor = useUi((s) => s.editor);
  const commands = useAllCommands();
  const ref = useRef<HTMLDivElement>(null);

  // Fade the side that has more tabs behind it.
  const measure = () => {
    const el = ref.current;
    if (!el) return;
    el.toggleAttribute('data-more-left', el.scrollLeft > 4);
    el.toggleAttribute('data-more-right', el.scrollLeft < el.scrollWidth - el.clientWidth - 4);
  };
  useEffect(() => {
    const ro = new ResizeObserver(measure);
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, []);
  // Keep the open tab, and a little of its neighbours, in view.
  useLayoutEffect(() => {
    const el = ref.current!, tab = el.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!tab || el.scrollWidth <= el.clientWidth) return;
    const left = tab.offsetLeft - 48, right = tab.offsetLeft + tab.offsetWidth + 48;
    if (left < el.scrollLeft) el.scrollLeft = left;
    else if (right > el.scrollLeft + el.clientWidth) el.scrollLeft = right - el.clientWidth;
  }, [editor]);

  const onKey = (e: KeyboardEvent) => {
    const at = EDITORS.findIndex((x) => x.id === editor), last = EDITORS.length - 1;
    const i = e.key === 'ArrowRight' ? (at < last ? at + 1 : 0) : e.key === 'ArrowLeft' ? (at ? at - 1 : last) : e.key === 'Home' ? 0 : e.key === 'End' ? last : -1;
    if (i < 0) return;
    e.preventDefault();
    setUi({ editor: EDITORS[i].id });
    ref.current?.querySelectorAll('button')[i]?.focus({ preventScroll: true });
  };
  return (
    <div className="editor-tabs" role="tablist" aria-label="Editor" ref={ref} onKeyDown={onKey} onScroll={measure}>
      {EDITORS.map(({ id, label, Icon }) => (
        <button key={id} type="button" role="tab" id={`tab-${id}`} title={tipOf(commands.find((c) => c.id === `view.${id}`), label)} aria-selected={editor === id} aria-controls="editor-panel" tabIndex={editor === id ? 0 : -1} onClick={() => setUi({ editor: id })}><Icon size={16} />{label}</button>
      ))}
    </div>
  );
}

const closeInspector = () => setUi({ inspectorOpen: false });
const closeBrowser = () => setUi({ browser: null });

/**
 * The inspector on a tablet: it slides over the editor. The rest of the page stays usable, so the song
 * can be played or stopped while it is open; touching the music closes it.
 */
function SlideOver({ children, label = 'Inspector', close = closeInspector }: { children: ReactNode; label?: string; close?: () => void }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const opener = document.activeElement as HTMLElement | null;
    el.focus({ preventScroll: true });
    const onDown = (e: globalThis.PointerEvent) => { if ((e.target as Element).closest('.work-main')) close(); };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('dialog[open], [role="menu"]')) return;
      // In a number being typed, Escape first takes back the number.
      if ((e.target as Element).matches('[role="spinbutton"]')) return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      // Give focus back, unless it has already moved on to something else.
      if (document.activeElement && document.activeElement !== document.body && !el.contains(document.activeElement)) return;
      const back = opener?.isConnected && opener !== document.body ? opener : document.querySelector<HTMLElement>('[data-inspector-toggle]');
      back?.focus({ preventScroll: true });
    };
  }, [close]);
  return (
    <aside className="pane pane-inspector slide-over" aria-label={label} tabIndex={-1} ref={ref}>
      <header className="slide-head"><h2>{label}</h2><button type="button" className="icon-btn" aria-label={`Close ${label.toLowerCase()}`} title="Close (Esc)" onClick={close}><IconX size={18} /></button></header>
      <div className="slide-body">{children}</div>
    </aside>
  );
}

/** Arrangement above, editor below, inspector at the side. On phones, one of them at a time. */
export function Workspace({ arrangement }: { arrangement: Arrangement }) {
  const { project } = useStudio();
  const editor = useUi((s) => s.editor);
  const pane = useUi((s) => s.pane);
  const split = useUi((s) => s.split);
  const inspectorOpen = useUi((s) => s.inspectorOpen);
  const browser = useUi((s) => s.browser);
  const arms = useRecording((r) => r.arms), recording = useRecording((r) => r.status === 'recording' || r.status === 'saving');
  const recordArm = (id: string) => ({ armed: arms.some((a) => a.id === id), toggle: () => { if (arms.some((a) => a.id === id)) disarm(id); else void arm(id); }, disabled: recording ? 'a recording is running' : undefined });
  const layout = useLayout();
  const phone = layout === 'phone';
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
  const beside = showInspector && layout !== 'tablet';
  return (
    <div className="workspace" data-inspector={beside} data-browser={!!browser && layout === 'desk'}>
      {browser && (layout === 'desk' ? <aside className="pane pane-browser" aria-label="Browser"><Browser /></aside> : <SlideOver label="Browser" close={closeBrowser}><Browser /></SlideOver>)}
      {/* Hidden, not removed, behind the inspector on phones, so the arrangement keeps its place. */}
      <div className="work-main" ref={root} style={phone ? undefined : { gridTemplateRows: `minmax(96px, ${split}fr) auto minmax(160px, ${1 - split}fr)` }}>
        {showArrange && <section className="pane pane-arrange" aria-label="Arrangement"><ArrangeView arrangement={arrangement} /></section>}
        {!phone && (
          <div className="splitter" role="separator" aria-orientation="horizontal" aria-label="Resize arrangement" aria-valuenow={Math.round(split * 100)} aria-valuemin={15} aria-valuemax={75} tabIndex={0} data-owns-arrows
            title="Drag to resize. Double-click to reset"
            onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={onDrag} onDoubleClick={() => setSplit(0.36)}
            onKeyDown={(e) => {
              const to = e.key === 'ArrowUp' ? split - 0.04 : e.key === 'ArrowDown' ? split + 0.04 : e.key === 'Home' ? 0.15 : e.key === 'End' ? 0.75 : null;
              if (to !== null) { e.preventDefault(); setSplit(to); }
            }} />
        )}
        {showEditor && (
          <section className="pane pane-editor" aria-label="Editor">
            <EditorTabs />
            <div className="editor-body" role="tabpanel" id="editor-panel" aria-labelledby={`tab-${editor}`}>
              {editor === 'chords' && <ChordsEditor key={project.id} />}
              {editor === 'piano' && <PianoRoll arrangement={arrangement} />}
              {editor === 'score' && <ScoreView arrangement={arrangement} />}
              {editor === 'drums' && <DrumEditor />}
              {editor === 'mixer' && <Mixer recordArm={recordArm} />}
              {editor === 'lyrics' && <LyricsEditor />}
              {editor === 'audio' && <AudioEditor />}
              {editor === 'sampler' && <SamplerEditor />}
              {editor === 'play' && <PlayEditor />}
            </div>
          </section>
        )}
      </div>
      {showInspector && (beside ? <aside className="pane pane-inspector" aria-label="Inspector"><Inspector /></aside> : <SlideOver><Inspector /></SlideOver>)}
    </div>
  );
}
