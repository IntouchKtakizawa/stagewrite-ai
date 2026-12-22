import { IconLogo, IconMenu, IconPanel, IconRedo, IconSettings, IconUndo } from '../components/Icons';
import { MenuButton } from '../components/Menu';
import { useMediaQuery } from '../components/ui';
import { keyLabel, MENUS, useAllCommands } from './commands';
import { MenuBar, menuItems } from './MenuBar';
import { setUi, useStudio, useUi, type Mode } from './studio';

const MODES: { id: Mode; label: string }[] = [
  { id: 'projects', label: 'Projects' }, { id: 'studio', label: 'Studio' }, { id: 'learn', label: 'Learn' }, { id: 'tune', label: 'Tuner' },
];

export function TopBar() {
  const { api, project: p, openDialog } = useStudio();
  const mode = useUi((s) => s.mode);
  const inspectorOpen = useUi((s) => s.inspectorOpen);
  const commands = useAllCommands();
  const wide = useMediaQuery('(min-width: 1100px)');
  const saved = { new: 'Not saved yet', saved: 'Saved', saving: 'Saving', failed: 'Not saved', conflict: 'Not saved' }[api.saveState];
  const why = { new: 'A new song is saved as soon as you change something', saved: 'Saved in this browser', saving: undefined, failed: 'This song could not be written to this browser\u2019s storage', conflict: 'This song was changed in another tab' }[api.saveState];
  return (
    <header className="topbar">
      <div className="brand"><IconLogo size={24} /><span className="brand-name">StageWrite</span></div>
      {wide ? <MenuBar /> : (
        <MenuButton label="Menu" items={MENUS.flatMap((m, i) => menuItems(commands, m).map((x, k) => ({ ...x, rule: x.rule || (i > 0 && k === 0) })))}><IconMenu size={20} /></MenuButton>
      )}
      <div className="doc">
        <input className="doc-name" value={p.name} aria-label="Song name" spellCheck={false}
          onChange={(e) => api.update((prev) => ({ ...prev, name: e.target.value.slice(0, 80) }), { key: 'name' })}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          onBlur={() => { if (!p.name.trim()) api.update((prev) => ({ ...prev, name: 'Untitled song' }), { key: 'name' }); }} />
        <span className={`doc-state ${api.saveState}`} role="status" title={why}>{saved}</span>
      </div>
      <nav className="modes" aria-label="Workspace">
        {MODES.map((m) => <button key={m.id} aria-current={mode === m.id ? 'page' : undefined} onClick={() => setUi({ mode: m.id })}>{m.label}</button>)}
      </nav>
      <div className="topbar-actions">
        <button className="icon-btn" aria-label="Undo" title={`Undo (${keyLabel('Mod+Z')})`} disabled={!api.canUndo} onClick={api.undo}><IconUndo size={18} /></button>
        <button className="icon-btn" aria-label="Redo" title={`Redo (${keyLabel('Mod+Shift+Z')})`} disabled={!api.canRedo} onClick={api.redo}><IconRedo size={18} /></button>
        <button className="icon-btn wide-only" aria-label="Settings" title="Settings" onClick={() => openDialog('settings')}><IconSettings size={18} /></button>
        {mode === 'studio' && <button className={`icon-btn wide-only ${inspectorOpen ? 'active' : ''}`} aria-label="Inspector" aria-pressed={inspectorOpen} title={`Inspector (${keyLabel('I')})`} onClick={() => setUi({ inspectorOpen: !inspectorOpen })}><IconPanel size={18} /></button>}
      </div>
    </header>
  );
}
