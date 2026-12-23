import { IconArrange, IconInspector, IconLibrary, IconMixer, IconPencil } from '../components/Icons';
import { setUi, useUi } from './studio';

/** Bottom navigation on phones, where one pane is visible at a time. */
export function MobileNav() {
  const mode = useUi((s) => s.mode);
  const pane = useUi((s) => s.pane);
  const editor = useUi((s) => s.editor);
  const studio = mode === 'studio';
  const band = editor === 'drums' || editor === 'mixer';
  const items = [
    { id: 'projects', label: 'Projects', Icon: IconLibrary, on: mode === 'projects', go: () => setUi({ mode: 'projects' }) },
    { id: 'arrange', label: 'Arrange', Icon: IconArrange, on: studio && pane === 'arrange', go: () => setUi({ mode: 'studio', pane: 'arrange' }) },
    { id: 'edit', label: 'Write', Icon: IconPencil, on: studio && pane === 'editor' && !band, go: () => setUi({ mode: 'studio', pane: 'editor', ...(band && { editor: 'chords' }) }) },
    { id: 'band', label: 'Band', Icon: IconMixer, on: studio && pane === 'editor' && band, go: () => setUi({ mode: 'studio', pane: 'editor', ...(!band && { editor: 'mixer' }) }) },
    { id: 'inspect', label: 'Inspect', Icon: IconInspector, on: studio && pane === 'inspector', go: () => setUi({ mode: 'studio', pane: 'inspector' }) },
  ];
  return (
    <nav className="tabbar" aria-label="Main">
      {items.map(({ id, label, Icon, on, go }) => <button key={id} type="button" className="tab" aria-current={on ? 'page' : undefined} onClick={go}><Icon size={21} />{label}</button>)}
    </nav>
  );
}
