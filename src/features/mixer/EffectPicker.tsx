import { PLUGIN } from '../../audio/plugins/catalogue';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { IconPlus, IconSearch } from '../../components/Icons';
import { useShows } from '../../app/studio';
import { effectsAt, findEffects, MOST_USED, useFavourites } from './catalog';

/** A searchable list of effects under a button. */
export function EffectPicker({ label, full, onPick }: { label: string; /** Why nothing more fits. */ full?: string; onPick: (type: string) => void }) {
  const [open, setOpen] = useState<{ anchor: DOMRect; opener: HTMLElement } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = (refocus: boolean) => { setOpen(null); if (refocus) button.current?.focus({ preventScroll: true }); };
  return (
    <>
      <button ref={button} type="button" className="rack-add" disabled={!!full} title={full ?? label} aria-label={label} aria-haspopup="dialog" aria-expanded={!!open} onClick={(e) => setOpen(open ? null : { anchor: e.currentTarget.getBoundingClientRect(), opener: e.currentTarget })}><IconPlus size={12} />Effect</button>
      {open && <Popup label={label} {...open} onClose={close} onPick={(type) => { close(true); onPick(type); }} />}
    </>
  );
}

function Popup({ label, anchor, opener, onClose, onPick }: { label: string; anchor: DOMRect; opener: HTMLElement; onClose: (refocus: boolean) => void; onPick: (type: string) => void }) {
  const [words, setWords] = useState('');
  const favourites = useFavourites(), all = effectsAt(findEffects(words, favourites), useShows('advanced')), shelves = words.trim() ? all : [MOST_USED, ...all];
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const latest = useRef(onClose);
  useEffect(() => { latest.current = onClose; });

  useLayoutEffect(() => {
    const { offsetWidth: w, offsetHeight: h } = ref.current!;
    const right = anchor.right + 6 + w <= innerWidth - 8;
    setAt(innerWidth < 600 ? { left: 8, top: 8 } : { left: right ? anchor.right + 6 : Math.max(8, anchor.left - w - 6), top: Math.max(8, Math.min(anchor.top, innerHeight - h - 8)) });
  }, [anchor]);
  const placed = at !== null;
  useEffect(() => {
    // On a touch screen the keyboard would cover the list; it comes when the field is touched.
    if (placed) (matchMedia('(pointer: coarse)').matches ? ref.current! : ref.current!.querySelector('input')!).focus({ preventScroll: true });
  }, [placed]);
  useEffect(() => {
    const down = (e: PointerEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !opener.contains(t)) latest.current(false); };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [opener]);

  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation();
    const input = ref.current!.querySelector('input')!, all = [input, ...ref.current!.querySelectorAll<HTMLElement>('.fx-item')];
    const i = all.indexOf(document.activeElement as HTMLElement);
    const go = (n: number) => { e.preventDefault(); all[Math.min(all.length - 1, Math.max(0, n))].focus(); };
    if (e.key === 'Escape') { e.preventDefault(); onClose(true); }
    else if (e.key === 'Tab') { e.preventDefault(); go(i < 0 ? 0 : (i + (e.shiftKey ? -1 : 1) + all.length) % all.length); }
    else if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Enter' && i === 0 && shelves[0]) { e.preventDefault(); onPick(shelves[0].effects[0].id); }
  };
  return createPortal(
    <div ref={ref} className="menu fx-picker" role="dialog" aria-label={label} tabIndex={-1} onKeyDown={onKey} style={at ? { left: at.left, top: at.top } : { visibility: 'hidden' }}>
      <label className="fx-search"><IconSearch size={14} /><input type="search" className="input" value={words} onChange={(e) => setWords(e.target.value)} placeholder="Search effects" aria-label="Search effects" autoComplete="off" spellCheck={false} /></label>
      <div className="fx-shelves">
        {shelves.map((s) => (
          <section key={s.title} aria-label={s.title}>
            <h3>{s.title}</h3>
            {s.effects.map((e) => <button key={e.id} type="button" className="fx-item" onClick={() => onPick(e.id)}><strong>{e.name}{e.id.startsWith(PLUGIN) && <em>Plugin</em>}</strong><small>{e.about}</small></button>)}
          </section>
        ))}
        {!shelves.length && <p className="fx-none">No effect matches "{words}".</p>}
      </div>
    </div>, document.body);
}
