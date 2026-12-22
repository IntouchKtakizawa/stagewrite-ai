import { useEffect, useRef } from 'react';

/** The text field that takes the place of a name while it is being changed. Enter keeps, Escape cancels. */
export function InlineName({ value, max, label, onDone }: { value: string; max: number; label: string; onDone: (name: string | null) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); ref.current?.select(); }, []);
  const finish = (keep: boolean) => {
    if (done.current) return;
    done.current = true;
    const name = ref.current!.value.trim();
    onDone(keep && name && name !== value ? name : null);
  };
  return (
    <input ref={ref} className="inline-name" defaultValue={value} maxLength={max} aria-label={label} autoComplete="off" spellCheck={false}
      onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
      onBlur={() => finish(true)} onKeyDown={(e) => { if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); if (e.key !== 'Tab') e.stopPropagation(); }} />
  );
}
