import { useCallback, useRef, useState, type KeyboardEvent } from 'react';
import { MenuPopup, type MenuItem } from '../components/Menu';
import { keyLabel, MENUS, useAllCommands, type Command, type MenuId } from './commands';
import { shows, type Level } from './levels';
import { useLevel } from './studio';

/** What a menu holds at a level. Something that is on stays, so that it can be turned off. */
export const inMenu = (c: Command, menu: MenuId, level: Level) => c.menu === menu && !c.hidden && (shows(level, c.level ?? 'simple') || !!c.checked);
export function menuItems(commands: Command[], menu: MenuId, level: Level): MenuItem[] {
  const list = commands.filter((c) => inMenu(c, menu, level));
  const order = [...new Set(list.map((c) => c.group ?? ''))];
  return order.flatMap((g, gi) => list.filter((c) => (c.group ?? '') === g).map((c, i) => ({
    id: c.id, label: c.label, hint: c.keys?.[0] && keyLabel(c.keys[0]), disabled: c.enabled === false, why: c.why, checked: c.checked, rule: gi > 0 && i === 0, run: c.run,
  })));
}

/** File, Edit, Song… as in a desktop application. Left and right arrows move between open menus. */
export function MenuBar() {
  const commands = useAllCommands(), level = useLevel();
  const [open, setOpen] = useState<{ menu: MenuId; anchor: DOMRect; start: 'first' | 'last' | 'menu' } | null>(null);
  /** The one title that Tab reaches: the last one used. */
  const [entry, setEntry] = useState<MenuId>('File');
  const refs = useRef(new Map<MenuId, HTMLButtonElement>());
  const show = (menu: MenuId, start: 'first' | 'last' | 'menu') => { setEntry(menu); setOpen({ menu, start, anchor: refs.current.get(menu)!.getBoundingClientRect() }); };
  const menus = MENUS.filter((m) => commands.some((c) => inMenu(c, m, level)));
  const side = (from: MenuId, dir: 1 | -1) => menus[(menus.indexOf(from) + dir + menus.length) % menus.length];
  const focus = (m: MenuId | undefined) => { if (m) { setEntry(m); refs.current.get(m)?.focus(); } };
  const openMenu = open?.menu;
  const close = useCallback((refocus: boolean) => { setOpen(null); if (refocus && openMenu) refs.current.get(openMenu)?.focus(); }, [openMenu]);

  const onKey = (e: KeyboardEvent, m: MenuId) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const to = e.key === 'ArrowRight' ? side(m, 1) : e.key === 'ArrowLeft' ? side(m, -1) : e.key === 'Home' ? menus[0] : e.key === 'End' ? menus[menus.length - 1]
      : /^[a-z]$/i.test(e.key) ? [...menus.slice(menus.indexOf(m) + 1), ...menus].find((x) => x.toLowerCase().startsWith(e.key.toLowerCase())) : undefined;
    if (to) focus(to);
    else if (e.key === 'ArrowDown') show(m, 'first');
    else if (e.key === 'ArrowUp') show(m, 'last');
    else return;
    e.preventDefault();
    // A letter that is also a shortcut must not run it as well.
    e.stopPropagation();
    e.nativeEvent.stopImmediatePropagation();
  };
  const tabStop = menus.includes(entry) ? entry : menus[0];
  return (
    <div className="menubar" role="menubar" aria-label="Application menu">
      {menus.map((m) => (
        <button key={m} ref={(el) => { if (el) refs.current.set(m, el); else refs.current.delete(m); }} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={openMenu === m} tabIndex={m === tabStop ? 0 : -1}
          onPointerDown={(e) => { if (e.button) return; e.preventDefault(); e.stopPropagation(); if (openMenu === m) setOpen(null); else show(m, 'menu'); }}
          onPointerEnter={() => { if (open && openMenu !== m) show(m, 'menu'); }}
          onClick={(e) => { if (e.detail === 0) show(m, 'first'); }} onKeyDown={(e) => onKey(e, m)}>{m}</button>
      ))}
      {open && <MenuPopup key={open.menu} items={menuItems(commands, open.menu, level)} anchor={open.anchor} start={open.start} label={open.menu} onClose={close} onSide={(d) => show(side(open.menu, d), 'first')} />}
    </div>
  );
}
