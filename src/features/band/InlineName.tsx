import { useEffect, useRef } from 'react';

/** The text field that takes the place of a name while it is being changed. Enter keeps, Escape cancels. */
export function InlineName({ value, max, label, onDone }: { value: string; max: number; label: string; onDone: (name: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); ref.current?.select(); }, []);
  const finish = (keep: boolean, byKey = false) => {
    if (done.current) return;
    done.current = true;
    // The name takes this field's place, and the focus with it, unless something else was chosen.
    const home = ref.current!.parentElement;
    if (byKey) requestAnimationFrame(() => { if (document.activeElement === document.body) home?.querySelector('button')?.focus({ preventScroll: true }); });
    const name = ref.current!.value.trim();
    onDone(keep && name && name !== value ? name : null);
  };
  return (
    <input ref={ref} className="inline-name" defaultValue={value} maxLength={max} aria-label={label} autoComplete="off" spellCheck={false}
      onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
      onBlur={() => finish(true)} onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === 'Enter') finish(true, true); if (e.key === 'Escape') finish(false, true); if (e.key !== 'Tab') e.stopPropagation(); }} />
  );
}
