import { useMemo, useState, type KeyboardEvent as KeyEvent } from 'react';
import { comboOf, isMac, keyLabel, useAllCommands } from '../../app/commands';
import { canShare, clashes, refusal, resetKeys, setKeys, unfinished, useOwnKeys, type Keyed } from '../../app/keys';
import { CATALOGUE } from './catalogue';
import { byMenu, linesOf, placeName, PLACES, type Line } from './sheet';
import './help.css';

const names = (list: readonly Keyed[]) => list.map((c) => `${c.label} (${placeName(c.place)})`).join(', ');
const said = (keys: readonly string[]) => keys.map((k) => keyLabel(k)).join(' or ');

/** Every command with its keys, read from the commands themselves, and the place to choose other keys. */
export function ShortcutSheet() {
  const live = useAllCommands(), own = useOwnKeys();
  const lines = useMemo(() => linesOf(CATALOGUE, live, own), [live, own]);
  const [text, setText] = useState(''), [every, setEvery] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [news, setNews] = useState<{ text: string; back?: Readonly<Record<string, readonly string[] | null>> } | null>(null);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  // A search looks at everything, so that a command without a key can be found and given one.
  const shown = lines.filter((l) => (words.length ? words.every((w) => `${l.label} ${l.menu} ${placeName(l.place)} ${said(l.keys)}`.toLowerCase().includes(w)) : every || l.keys.length > 0 || l.own));

  const change = (changes: Readonly<Record<string, readonly string[] | null>>, message: string) => {
    const back = Object.fromEntries(Object.keys(changes).map((id) => [id, own.get(id) ?? null]));
    const kept = setKeys(changes);
    setNews({ text: kept ? message : `${message} This browser did not store it, so it lasts until the page closes.`, back });
    setOpen(null);
  };

  return (
    <div className="keys">
      <div className="keys-top">
        <div className="keys-bar">
          <input data-autofocus type="search" className="input" aria-label="Search the shortcuts" placeholder="Search a command or a key" value={text} onChange={(e) => { setText(e.target.value); setOpen(null); }} />
          <button type="button" className="btn" aria-pressed={every} onClick={() => setEvery(!every)}>Show commands without a key</button>
          <button type="button" className="btn" disabled={!own.size} title={own.size ? undefined : 'You have not changed any key'} onClick={() => { const back = Object.fromEntries(own); resetKeys(); setNews({ text: 'All keys are the ones StageWrite comes with.', back }); setOpen(null); }}>Reset all keys</button>
        </div>
        <p className="keys-news" role="status">{news ? <>{news.text}{news.back && <button type="button" className="btn ghost" onClick={() => { setKeys(news.back!); setNews({ text: 'Your keys are back as they were.' }); }}>Take back</button>}</> : 'Choose a key in the list to change it.'}</p>
      </div>
      <div className="keys-list">
        {PLACES.map((place) => {
          const here = shown.filter((l) => l.place === place.id);
          return here.length > 0 && (
            <section key={place.id} aria-label={place.label}>
              <h3>{place.label}</h3>
              {place.about && <p className="muted">{place.about}</p>}
              {byMenu(here).map(({ menu, list }) => (
                <div key={menu} className="keys-group" role="group" aria-label={`${place.label}, ${menu}`}>
                  <h4>{menu}</h4>
                  <ul>
                    {list.map((l) => {
                      const at = `${l.place}:${l.id}`;
                      return (
                        <li key={at} data-id={l.id}>
                          <span>{l.label}{l.own && <small className="muted">Yours</small>}</span>
                          <button type="button" className="keys-key" aria-expanded={open === at} aria-label={`${l.label}, ${l.keys.length ? said(l.keys) : 'no key'}. Change`} onClick={() => { setNews(null); setOpen(open === at ? null : at); }}>
                            {l.keys.length ? l.keys.map((k) => <kbd key={k}>{keyLabel(k)}</kbd>) : <span className="muted">No key</span>}
                          </button>
                          {open === at && <Chooser line={l} all={lines} onChange={change} onClose={() => setOpen(null)} />}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </section>
          );
        })}
        {!shown.length && <p className="muted">No command matches "{text}".</p>}
      </div>
      <p className="muted keys-foot">Keys that work inside a control are not in this list: the arrow keys on knobs, faders and lanes, the keys that play pads and drums, and Tab and Enter.</p>
    </div>
  );
}

function Chooser({ line, all, onChange, onClose }: { line: Line; all: readonly Line[]; onChange: (c: Readonly<Record<string, readonly string[] | null>>, message: string) => void; onClose: () => void }) {
  const [wanted, setWanted] = useState<string | null>(null), [no, setNo] = useState('');
  const { id, label } = line, others = wanted ? clashes(all, id, wanted) : [], share = others.every((o) => canShare(all, id, o));
  const take = (combo: string, from: readonly Keyed[]) => {
    const changes: Record<string, readonly string[]> = { [id]: [combo] };
    for (const o of from) changes[o.id] = o.keys.filter((k) => k !== combo);
    onChange(changes, `${label} is now ${keyLabel(combo)}.${from.length ? ` ${names(from)} gave it up.` : ''}`);
  };
  const press = (e: KeyEvent) => {
    // Tab leaves for the buttons, and a second press while a key is held is still the same key.
    if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) return;
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape') { onClose(); return; }
    if (e.repeat || e.nativeEvent.isComposing || unfinished(e.key)) return;
    const combo = comboOf(e.nativeEvent), why = refusal(combo, isMac);
    setNo(why ? `${keyLabel(combo)} cannot be used. ${why}.` : '');
    setWanted(why ? null : combo);
    if (!why && line.keys.length === 1 && line.keys[0] === combo) { onClose(); return; }
    if (!why && !clashes(all, id, combo).length) take(combo, []);
  };
  return (
    <div className="keys-chooser" role="group" aria-label={`Change the key of ${label}`}>
      <button type="button" className="keys-catch" autoFocus aria-label={`Press the new key for ${label}`} onKeyDown={press} onKeyUp={(e) => e.preventDefault()}>{wanted ? <kbd>{keyLabel(wanted)}</kbd> : 'Press the new key'}</button>
      <p role="alert">{no || (others.length > 0 && <>{keyLabel(wanted!)} already belongs to {names(others)}.{share && ' Both can keep it: an open editor goes first, then the timeline, then the rest.'}</>)}</p>
      <div className="keys-choices">
        {others.length > 0 && <button type="button" className="btn primary" onClick={() => take(wanted!, others)}>Use it here only</button>}
        {others.length > 0 && share && <button type="button" className="btn" onClick={() => take(wanted!, [])}>Keep both</button>}
        {line.keys.length > 0 && <button type="button" className="btn" onClick={() => onChange({ [id]: [] }, `${label} has no key now.`)}>Remove the key</button>}
        {line.own && <button type="button" className="btn" onClick={() => {
          const lost = line.given.flatMap((k) => clashes(all, id, k).filter((o) => !canShare(all, id, o)).map((o) => ({ o, k })));
          onChange({ [id]: null, ...Object.fromEntries(lost.map(({ o }) => [o.id, o.keys.filter((k) => !line.given.includes(k))])) }, `${label} is ${line.given.length ? said(line.given) : 'without a key'} again.${lost.length ? ` ${names(lost.map((x) => x.o))} gave it up.` : ''}`);
        }}>Back to {line.given.length ? said(line.given) : 'no key'}</button>}
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
