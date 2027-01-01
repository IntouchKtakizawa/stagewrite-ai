import { useEffect, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { Arrangement } from '../audio/arrange';
import { IconAudio, IconChords, IconDrums, IconGenerate, IconLyrics, IconMaster, IconMixer, IconPiano, IconPlayByHand, IconSampler, IconScore, IconX } from '../components/Icons';
import { ArrangeView } from '../features/arrange/ArrangeView';
import { EditorPlaceContext, tipOf, useAllCommands, workIn, type EditorPlace } from './commands';
import { HiddenLine } from './HiddenLine';
import { useLayout } from './layout';
import { EDITORS, editorOf, shows } from './levels';
import { AudioEditor, BeatGenerator, Browser, ChordsEditor, DrumEditor, Inspector, LyricsEditor, Mastering, Mixer, PianoRoll, PlayEditor, SamplerEditor, ScoreView } from './parts';
import { arm, disarm, useRecording } from './recording';
import { LIMITS, setUi, useEditor, useLevel, useSide, useStudio, useUi, within, type EditorId } from './studio';

const ICONS: Record<EditorId, typeof IconChords> = { chords: IconChords, piano: IconPiano, score: IconScore, drums: IconDrums, mixer: IconMixer, lyrics: IconLyrics, audio: IconAudio, sampler: IconSampler, play: IconPlayByHand, master: IconMaster, generate: IconGenerate };

function EditorTabs({ editor }: { editor: EditorId }) {
  const commands = useAllCommands(), level = useLevel();
  const tabs = EDITORS.filter((e) => shows(level, e.level));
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
  }, [editor, level]);

  const onKey = (e: KeyboardEvent) => {
    const at = tabs.findIndex((x) => x.id === editor), last = tabs.length - 1;
    const i = e.key === 'ArrowRight' ? (at < last ? at + 1 : 0) : e.key === 'ArrowLeft' ? (at ? at - 1 : last) : e.key === 'Home' ? 0 : e.key === 'End' ? last : -1;
    if (i < 0) return;
    e.preventDefault();
    setUi({ editor: tabs[i].id });
    ref.current?.querySelectorAll('button')[i]?.focus({ preventScroll: true });
  };
  return (
    <div className="editor-tabs" role="tablist" aria-label="Editor" ref={ref} onKeyDown={onKey} onScroll={measure}>
      {tabs.map(({ id, label }) => { const Icon = ICONS[id]; return (
        <button key={id} type="button" role="tab" id={`tab-${id}`} title={tipOf(commands.find((c) => c.id === `view.${id}`), label)} aria-selected={editor === id} aria-controls="editor-panel" tabIndex={editor === id ? 0 : -1} onClick={() => setUi({ editor: id })}><Icon size={16} />{label}</button>
      ); })}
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
      // In a number being typed, Escape first takes back the number, and where something is asked it is the answer.
      if ((e.target as Element).closest('[role="spinbutton"], [data-owns-escape]')) return;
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

type Limited = keyof typeof LIMITS;
/** The edge between two parts of the workspace. `at` says what a place on the screen would make of the size. */
function Splitter({ name, label, upright, step, reset, at, controls }: { name: Limited; label: string; upright?: boolean; step: number; reset: number; at: (e: PointerEvent) => number; controls?: string }) {
  const value = useUi((s) => s[name]), [low, high] = LIMITS[name], share = high <= 1;
  const set = (v: number) => setUi({ [name]: within(name, share ? v : Math.round(v)) });
  const less = upright ? 'ArrowLeft' : 'ArrowUp', more = upright ? 'ArrowRight' : 'ArrowDown';
  return (
    <div className={`splitter ${upright ? 'upright' : ''}`} data-edge={name} role="separator" aria-orientation={upright ? 'vertical' : 'horizontal'} aria-label={label} aria-controls={controls} aria-valuenow={Math.round(share ? value * 100 : value)} aria-valuemin={share ? low * 100 : low} aria-valuemax={share ? high * 100 : high} aria-valuetext={share ? undefined : `${value} pixels`} tabIndex={0} data-owns-arrows
      title="Drag to resize. Double-click to reset"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) set(at(e)); }} onDoubleClick={() => set(reset)}
      onKeyDown={(e) => {
        // The inspector grows to the left, so the arrows move the edge and not the number.
        const by = name === 'inspectorWidth' ? -step : step;
        const to = e.key === less ? value - by : e.key === more ? value + by : e.key === 'Home' ? low : e.key === 'End' ? high : null;
        if (to !== null) { e.preventDefault(); set(to); }
      }} />
  );
}

/** Arrangement above, editor below, inspector at the side. On phones, one of them at a time. */
export function Workspace({ arrangement }: { arrangement: Arrangement }) {
  const { project } = useStudio();
  const editor = useEditor(), wanted = useSide(), side = wanted === editor ? null : wanted;
  const pane = useUi((s) => s.pane);
  const split = useUi((s) => s.split), sideSplit = useUi((s) => s.sideSplit);
  const inspectorWidth = useUi((s) => s.inspectorWidth), browserWidth = useUi((s) => s.browserWidth);
  const inspectorOpen = useUi((s) => s.inspectorOpen);
  const browser = useUi((s) => s.browser);
  const arms = useRecording((r) => r.arms), recording = useRecording((r) => r.status === 'recording' || r.status === 'saving');
  const recordArm = (id: string) => ({ armed: arms.some((a) => a.id === id), toggle: () => { if (arms.some((a) => a.id === id)) disarm(id); else void arm(id); }, disabled: recording ? 'a recording is running' : undefined });
  const layout = useLayout();
  const phone = layout === 'phone';
  const page = useRef<HTMLDivElement>(null), root = useRef<HTMLDivElement>(null), pair = useRef<HTMLDivElement>(null);
  const box = (el: HTMLElement | null) => el!.getBoundingClientRect();

  const showArrange = !phone || pane === 'arrange';
  const showEditor = !phone || pane === 'editor';
  const showInspector = phone ? pane === 'inspector' : inspectorOpen;
  const beside = showInspector && layout !== 'tablet', docked = !!browser && layout === 'desk';
  // With one editor there is nothing to choose between.
  useEffect(() => { if (!side) workIn('main'); }, [side]);
  const body = (id: EditorId) => (
    <>
      {id === 'chords' && <ChordsEditor key={project.id} />}
      {id === 'piano' && <PianoRoll arrangement={arrangement} />}
      {id === 'score' && <ScoreView arrangement={arrangement} />}
      {id === 'drums' && <DrumEditor />}
      {id === 'mixer' && <Mixer recordArm={recordArm} />}
      {id === 'lyrics' && <LyricsEditor />}
      {id === 'audio' && <AudioEditor />}
      {id === 'sampler' && <SamplerEditor />}
      {id === 'play' && <PlayEditor />}
      {id === 'master' && <Mastering />}
      {id === 'generate' && <BeatGenerator />}
    </>
  );
  const use = (place: EditorPlace) => ({ onPointerDownCapture: () => workIn(place), onFocusCapture: () => workIn(place) });
  const main = (
    <section className="pane pane-editor" aria-label="Editor" {...use('main')}>
      <EditorTabs editor={editor} />
      <div className="editor-body" role="tabpanel" id="editor-panel" aria-labelledby={`tab-${editor}`}><EditorPlaceContext value="main">{body(editor)}</EditorPlaceContext></div>
    </section>
  );
  return (
    <div className="work">
      <HiddenLine key={project.id} />
      <div className="workspace" ref={page} data-inspector={beside} data-browser={docked} style={{ '--inspector-w': `${inspectorWidth}px`, '--browser-w': `${browserWidth}px` } as CSSProperties}>
        {browser && (docked ? <aside className="pane pane-browser" aria-label="Browser"><Browser /></aside> : <SlideOver label="Browser" close={closeBrowser}><Browser bare /></SlideOver>)}
        {docked && <Splitter name="browserWidth" label="Resize browser" upright step={16} reset={264} at={(e) => e.clientX - box(page.current).left} />}
        {/* Hidden, not removed, behind the inspector on phones, so the arrangement keeps its place. */}
        <div className="work-main" ref={root} style={phone ? undefined : { gridTemplateRows: `minmax(96px, ${split}fr) auto minmax(160px, ${1 - split}fr)` }}>
          {showArrange && <section className="pane pane-arrange" aria-label="Arrangement"><ArrangeView arrangement={arrangement} /></section>}
          {!phone && <Splitter name="split" label="Resize arrangement" step={0.04} reset={0.36} at={(e) => { const r = box(root.current); return (e.clientY - r.top) / r.height; }} />}
          {showEditor && (
            <div className="pair" ref={pair} style={side ? { gridTemplateColumns: `minmax(0, ${sideSplit}fr) auto minmax(0, ${1 - sideSplit}fr)` } : undefined}>
              {main}
              {side && <><Splitter name="sideSplit" label="Resize editors" upright step={0.04} reset={0.5} at={(e) => { const r = box(pair.current); return (e.clientX - r.left) / r.width; }} />
              <section className="pane pane-editor pane-side" aria-label="Second editor" {...use('side')}>
                <header className="side-head">
                  <select className="select" aria-label="Second editor" value={side} onChange={(e) => setUi({ side: e.target.value as EditorId })}>{EDITORS.filter((e) => e.id !== editor).map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</select>
                  <button type="button" className="icon-btn" aria-label="Close second editor" title="Close" onClick={() => setUi({ side: null })}><IconX size={16} /></button>
                </header>
                <div className="editor-body" role="group" aria-label={editorOf(side).label}><EditorPlaceContext value="side">{body(side)}</EditorPlaceContext></div>
              </section></>}
            </div>
          )}
        </div>
        {beside && !phone && <Splitter name="inspectorWidth" label="Resize inspector" upright step={16} reset={288} at={(e) => box(page.current).right - e.clientX} />}
        {showInspector && (beside ? <aside className="pane pane-inspector" aria-label="Inspector"><Inspector /></aside> : <SlideOver><Inspector /></SlideOver>)}
      </div>
    </div>
  );
}
