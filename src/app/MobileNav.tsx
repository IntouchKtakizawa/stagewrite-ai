import { useState } from 'react';
import { IconArrange, IconInspector, IconLibrary, IconMixer, IconPencil } from '../components/Icons';
import { editorOf, groupOf, shows } from './levels';
import { setUi, useEditor, useLevel, useUi, type EditorId } from './studio';

/** Bottom navigation on phones, where one pane is visible at a time. */
export function MobileNav() {
  const mode = useUi((s) => s.mode);
  const pane = useUi((s) => s.pane);
  const editor = useEditor(), level = useLevel();
  const studio = mode === 'studio', group = groupOf(editor);
  // Each button goes back to the editor that was last open behind it.
  const [last, setLast] = useState<Record<'write' | 'band', EditorId | null>>({ write: null, band: null });
  const open = (to: 'write' | 'band') => {
    setLast({ ...last, [group]: editor });
    const kept = last[to], home: EditorId = to === 'write' ? 'chords' : shows(level, 'studio') ? 'mixer' : 'drums';
    setUi({ mode: 'studio', pane: 'editor', ...(group !== to && { editor: kept && shows(level, editorOf(kept).level) ? kept : home }) });
  };
  const items = [
    { id: 'projects', label: 'Projects', Icon: IconLibrary, on: mode === 'projects', go: () => setUi({ mode: 'projects' }) },
    { id: 'arrange', label: 'Arrange', Icon: IconArrange, on: studio && pane === 'arrange', go: () => setUi({ mode: 'studio', pane: 'arrange' }) },
    { id: 'edit', label: 'Write', Icon: IconPencil, on: studio && pane === 'editor' && group === 'write', go: () => open('write') },
    { id: 'band', label: 'Band', Icon: IconMixer, on: studio && pane === 'editor' && group === 'band', go: () => open('band') },
    { id: 'inspect', label: 'Inspect', Icon: IconInspector, on: studio && pane === 'inspector', go: () => setUi({ mode: 'studio', pane: 'inspector' }) },
  ];
  return (
    <nav className="tabbar" aria-label="Main">
      {items.map(({ id, label, Icon, on, go }) => <button key={id} type="button" className="tab" aria-current={on ? 'page' : undefined} onClick={go}><Icon size={21} />{label}</button>)}
    </nav>
  );
}
