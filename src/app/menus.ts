import type { MenuItem } from '../components/Menu';
import { keyLabel, type Command, type MenuId } from './commands';
import { shows, type Level } from './levels';

/** What a menu holds at a level. Something that is on stays, so that it can be turned off. */
export const inMenu = (c: Command, menu: MenuId, level: Level) => c.menu === menu && !c.hidden && (shows(level, c.level ?? 'simple') || !!c.checked);
export function menuItems(commands: Command[], menu: MenuId, level: Level): MenuItem[] {
  const list = commands.filter((c) => inMenu(c, menu, level));
  const order = [...new Set(list.map((c) => c.group ?? ''))];
  return order.flatMap((g, gi) => list.filter((c) => (c.group ?? '') === g).map((c, i) => ({
    id: c.id, label: c.label, hint: c.keys?.[0] && keyLabel(c.keys[0]), disabled: c.enabled === false, why: c.why, checked: c.checked, rule: gi > 0 && i === 0, run: c.run,
  })));
}
