import type { ReactNode } from 'react';
import { keyLabel, runCommand, useAllCommands } from '../../app/commands';
import type { MenuItem } from '../../components/Menu';

/** Buttons for commands take their name, shortcut and state from the command itself. */
export function useCommandButtons() {
  const all = useAllCommands();
  const find = (id: string) => all.find((c) => c.id === id);
  const item = (id: string, rule = false): MenuItem | null => {
    const c = find(id);
    return c ? { id, label: c.label, hint: c.keys?.[0] && keyLabel(c.keys[0]), disabled: c.enabled === false, checked: c.checked, rule, run: c.run } : null;
  };
  const button = (id: string, Icon: () => ReactNode, reason?: string) => {
    const c = find(id);
    if (!c) return null;
    const off = c.enabled === false;
    return (
      <button key={id} type="button" className="icon-btn" aria-label={c.label} aria-pressed={c.checked} aria-disabled={off || undefined}
        title={off && reason ? `${c.label}: ${reason}` : `${c.label}${c.keys ? ` (${keyLabel(c.keys[0])})` : ''}`} onClick={() => runCommand(id)}><Icon /></button>
    );
  };
  return { item, button };
}

export const isItem = (x: MenuItem | null): x is MenuItem => x !== null;

/** The menu for a right-click on notes. The same commands are in the Edit and Notes menus. */
export function useNoteMenu(): MenuItem[] {
  const { item } = useCommandButtons();
  return [
    item('edit.cut'), item('edit.copy'), item('edit.paste'), item('edit.duplicate'), item('edit.delete'),
    item('notes.touch', true), item('notes.quantise', true), item('notes.legato'), item('notes.split'), item('notes.octaveUp', true), item('notes.octaveDown'), item('notes.loop', true),
  ].filter(isItem);
}
