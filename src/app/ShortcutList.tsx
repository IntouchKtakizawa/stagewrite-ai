import { keyLabel, MENUS, useAllCommands } from './commands';

export function ShortcutList() {
  const commands = useAllCommands().filter((c) => c.keys?.length);
  return (
    <div className="shortcuts">
      {MENUS.filter((m) => commands.some((c) => c.menu === m)).map((m) => (
        <section key={m}>
          <h3>{m}</h3>
          <dl>{commands.filter((c) => c.menu === m).map((c) => (
            <div key={c.id}><dt>{c.label}</dt><dd>{c.keys!.map((k) => <kbd key={k}>{keyLabel(k)}</kbd>)}</dd></div>
          ))}</dl>
        </section>
      ))}
      <p className="muted">This list belongs to what is open now. The piano roll, the score, the chords and Projects each add shortcuts of their own while they are showing.</p>
    </div>
  );
}
