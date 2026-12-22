import { useMemo, useState } from 'react';
import { keyLabel, useAllCommands } from './commands';

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const all = useAllCommands();
  const [q, setQ] = useState('');
  const [at, setAt] = useState(0);
  const hits = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((c) => c.enabled !== false && c.id !== 'help.palette' && words.every((w) => `${c.menu} ${c.label}`.toLowerCase().includes(w)));
  }, [all, q]);
  const cur = Math.min(at, hits.length - 1);
  // Close first: the command may open another dialog.
  const pick = (i: number) => { const c = hits[i]; if (c) { onClose(); setTimeout(c.run, 0); } };
  return (
    <div className="palette">
      <input data-autofocus className="palette-input" placeholder="Type a command" aria-label="Command" role="combobox" aria-expanded aria-controls="palette-list" aria-activedescendant={hits[cur] ? `cmd-${hits[cur].id}` : undefined}
        value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }}
        onKeyDown={(e) => {
          const go = (i: number) => { e.preventDefault(); setAt(i); document.getElementById(`cmd-${hits[i]?.id}`)?.scrollIntoView({ block: 'nearest' }); };
          if (e.key === 'ArrowDown') go(Math.min(cur + 1, hits.length - 1));
          else if (e.key === 'ArrowUp') go(Math.max(0, cur - 1));
          else if (e.key === 'Enter') { e.preventDefault(); pick(cur); }
        }} />
      <ul id="palette-list" role="listbox" aria-label="Commands">
        {hits.map((c, i) => (
          <li key={c.id} id={`cmd-${c.id}`} role="option" aria-selected={i === cur} onPointerMove={() => setAt(i)} onClick={() => pick(i)}>
            <span className="muted">{c.menu}</span><span>{c.label}</span>{c.keys?.[0] && <kbd>{keyLabel(c.keys[0])}</kbd>}
          </li>
        ))}
        {!hits.length && <li className="muted" role="presentation">No command matches "{q}".</li>}
      </ul>
    </div>
  );
}
