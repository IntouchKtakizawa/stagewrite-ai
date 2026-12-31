import { useEffect } from 'react';
import { IconArrange, IconInspector, IconLibrary, IconMixer, IconPencil } from '../components/Icons';
import { getUi, setUi, useUi, type EditorId } from './studio';

const isBand = (e: EditorId) => e === 'drums' || e === 'mixer';
/** The editor that each of the two buttons goes back to. */
const last: Record<'write' | 'band', EditorId> = { write: 'chords', band: 'mixer' };

/** Bottom navigation on phones, where one pane is visible at a time. */
export function MobileNav() {
  const mode = useUi((s) => s.mode);
  const pane = useUi((s) => s.pane);
  const editor = useUi((s) => s.editor);
  const studio = mode === 'studio';
  const band = isBand(editor);
  useEffect(() => { last[isBand(editor) ? 'band' : 'write'] = editor; }, [editor]);
  const back = (to: 'write' | 'band') => setUi({ mode: 'studio', pane: 'editor', ...((to === 'band') !== isBand(getUi().editor) && { editor: last[to] }) });
  const items = [
    { id: 'projects', label: 'Projects', Icon: IconLibrary, on: mode === 'projects', go: () => setUi({ mode: 'projects' }) },
    { id: 'arrange', label: 'Arrange', Icon: IconArrange, on: studio && pane === 'arrange', go: () => setUi({ mode: 'studio', pane: 'arrange' }) },
    { id: 'edit', label: 'Write', Icon: IconPencil, on: studio && pane === 'editor' && !band, go: () => back('write') },
    { id: 'band', label: 'Band', Icon: IconMixer, on: studio && pane === 'editor' && band, go: () => back('band') },
    { id: 'inspect', label: 'Inspect', Icon: IconInspector, on: studio && pane === 'inspector', go: () => setUi({ mode: 'studio', pane: 'inspector' }) },
  ];
  return (
    <nav className="tabbar" aria-label="Main">
      {items.map(({ id, label, Icon, on, go }) => <button key={id} type="button" className="tab" aria-current={on ? 'page' : undefined} onClick={go}><Icon size={21} />{label}</button>)}
    </nav>
  );
}
