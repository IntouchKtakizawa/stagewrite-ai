import { useCallback, useRef, useState, type KeyboardEvent } from 'react';
import { MenuPopup, type MenuItem } from '../components/Menu';
import { keyLabel, MENUS, useAllCommands, type Command, type MenuId } from './commands';

export function menuItems(commands: Command[], menu: MenuId): MenuItem[] {
  const list = commands.filter((c) => c.menu === menu && !c.hidden);
  const order = [...new Set(list.map((c) => c.group ?? ''))];
  return order.flatMap((g, gi) => list.filter((c) => (c.group ?? '') === g).map((c, i) => ({
    id: c.id, label: c.label, hint: c.keys?.[0] && keyLabel(c.keys[0]), disabled: c.enabled === false, checked: c.checked, rule: gi > 0 && i === 0, run: c.run,
  })));
}

/** File, Edit, Song… as in a desktop application. Left and right arrows move between open menus. */
export function MenuBar() {
  const commands = useAllCommands();
  const [open, setOpen] = useState<{ menu: MenuId; anchor: DOMRect } | null>(null);
  const refs = useRef(new Map<MenuId, HTMLButtonElement>());
  const show = (menu: MenuId) => setOpen({ menu, anchor: refs.current.get(menu)!.getBoundingClientRect() });
  const menus = MENUS.filter((m) => commands.some((c) => c.menu === m && !c.hidden));
  const side = (from: MenuId, dir: 1 | -1) => menus[(menus.indexOf(from) + dir + menus.length) % menus.length];
  const openMenu = open?.menu;
  const close = useCallback((refocus: boolean) => { setOpen(null); if (refocus && openMenu) refs.current.get(openMenu)?.focus(); }, [openMenu]);

  const onKey = (e: KeyboardEvent, m: MenuId) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); show(m); }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); refs.current.get(side(m, e.key === 'ArrowRight' ? 1 : -1))?.focus(); }
  };
  return (
    <div className="menubar" role="menubar" aria-label="Application menu">
      {menus.map((m, i) => (
        <button key={m} ref={(el) => { if (el) refs.current.set(m, el); }} type="button" role="menuitem" aria-haspopup="menu" aria-expanded={openMenu === m} tabIndex={i === 0 ? 0 : -1}
          onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); if (openMenu === m) setOpen(null); else show(m); }}
          onPointerEnter={() => { if (open && openMenu !== m) show(m); }}
          onClick={(e) => { if (e.detail === 0) show(m); }} onKeyDown={(e) => onKey(e, m)}>{m}</button>
      ))}
      {open && <MenuPopup key={open.menu} items={menuItems(commands, open.menu)} anchor={open.anchor} label={open.menu} onClose={close} onSide={(d) => show(side(open.menu, d))} />}
    </div>
  );
}
