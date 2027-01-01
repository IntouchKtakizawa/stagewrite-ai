import { IconLibrary, IconLogo, IconMenu, IconPanel, IconRedo, IconSettings, IconUndo } from '../components/Icons';
import { MenuButton, type MenuItem } from '../components/Menu';
import { MENUS, tipOf, useAllCommands, type Command } from './commands';
import { useLayout } from './layout';
import { LEVELS, levelName, type Level } from './levels';
import { LevelSwitch } from './LevelSwitch';
import { MenuBar } from './MenuBar';
import { menuItems } from './menus';
import { setUi, toggleBrowser, toggleInspector, useLevel, useStudio, useUi, type Mode } from './studio';

const MODES: { id: Mode; label: string }[] = [
  { id: 'projects', label: 'Projects' }, { id: 'studio', label: 'Song' }, { id: 'learn', label: 'Learn' }, { id: 'tune', label: 'Tuner' },
];

/** The menu bar folded into one button. On a phone it is also the way to the places the bottom bar has no room for. */
function compactMenu(commands: Command[], phone: boolean, level: Level): MenuItem[] {
  const menus: MenuItem[] = MENUS.flatMap((m) => { const items = menuItems(commands, m, level); return items.length ? [{ id: m, label: m, items }] : []; });
  menus.push({ id: 'level', label: 'How much is shown', hint: levelName(level), rule: true, items: LEVELS.map((l) => ({ id: l.id, label: l.label, checked: l.id === level, run: () => setUi({ level: l.id }) })) });
  if (!phone) return menus;
  const places = ['view.learn', 'view.tuner', 'file.settings'].flatMap((id) => commands.find((c) => c.id === id) ?? []);
  return [...menus, ...places.map((c, i) => ({ id: c.id, label: c.label.replace('…', ''), checked: c.checked || undefined, rule: i === 0, run: c.run }))];
}

export function TopBar() {
  const { api, project: p } = useStudio();
  const mode = useUi((s) => s.mode);
  const inspectorOpen = useUi((s) => s.inspectorOpen), browser = useUi((s) => s.browser !== null), level = useLevel();
  const commands = useAllCommands();
  const layout = useLayout();
  const find = (id: string) => commands.find((c) => c.id === id);
  // Projects has an Undo of its own, for what is done to songs there.
  const undo = find('edit.undo'), redo = find('edit.redo');
  const saved = { new: 'Not saved yet', saved: 'Saved', saving: 'Saving', failed: 'Not saved', conflict: 'Not saved' }[api.saveState];
  const why = { new: 'A new song is saved as soon as you change something', saved: 'Saved in this browser', saving: undefined, failed: 'This song could not be written to this browser\u2019s storage', conflict: 'This song was changed in another tab' }[api.saveState];
  return (
    <header className="topbar">
      <div className="brand"><IconLogo size={24} /><span className="brand-name">StageWrite</span></div>
      {layout === 'desk' ? <MenuBar /> : <MenuButton label="Menu" items={compactMenu(commands, layout === 'phone', level)}><IconMenu size={20} /></MenuButton>}
      {/* On the first screen no song has been chosen yet, so there is none to name. */}
      {mode === 'start' ? <div className="doc" /> : <div className="doc">
        <input className="doc-name" value={p.name} aria-label="Song name" spellCheck={false} autoComplete="off"
          onChange={(e) => api.update((prev) => ({ ...prev, name: e.target.value.slice(0, 80) }), { key: 'name' })}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }}
          onBlur={() => { if (!p.name.trim()) api.update((prev) => ({ ...prev, name: 'Untitled song' }), { key: 'name' }); }} />
        <span className={`doc-state ${api.saveState}`} title={why}>{saved}</span>
        {/* Saving happens every few seconds; only a problem, and its end, is worth interrupting for. */}
        <span className="sr-only" role="status">{api.saveState === 'failed' ? 'This song is not saved' : ''}</span>
      </div>}
      <nav className="modes" aria-label="Workspace">
        {MODES.map((m) => <button key={m.id} type="button" aria-current={mode === m.id ? 'page' : undefined} onClick={() => setUi({ mode: m.id })}>{m.label}</button>)}
      </nav>
      {layout === 'desk' && <LevelSwitch />}
      <div className="topbar-actions">
        <button type="button" className="icon-btn" aria-label="Undo" title={tipOf(undo, 'Undo')} disabled={!undo || undo.enabled === false} onClick={undo?.run}><IconUndo size={18} /></button>
        <button type="button" className="icon-btn" aria-label="Redo" title={tipOf(redo, 'Redo')} disabled={!redo || redo.enabled === false} onClick={redo?.run}><IconRedo size={18} /></button>
        {layout !== 'phone' && <button type="button" className="icon-btn" aria-label="Settings" title={tipOf(find('file.settings'), 'Settings')} onClick={() => find('file.settings')?.run()}><IconSettings size={18} /></button>}
        {layout !== 'phone' && mode === 'studio' && <button type="button" className="icon-btn" aria-label="Browser" aria-pressed={browser} title={tipOf(find('view.browser'), 'Sounds, instruments and effects')} onClick={toggleBrowser}><IconLibrary size={18} /></button>}
        {layout !== 'phone' && mode === 'studio' && <button type="button" className="icon-btn" data-inspector-toggle aria-label="Inspector" aria-pressed={inspectorOpen} title={tipOf(find('view.inspector'), 'Inspector')} onClick={toggleInspector}><IconPanel size={18} /></button>}
      </div>
    </header>
  );
}
