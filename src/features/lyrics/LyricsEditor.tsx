import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStudio } from '../../app/studio';
import { ownText } from '../arrange/useMetre';
import { namesIn } from '../../state/keys';
import { IconPlus } from '../../components/Icons';
import { Seg } from '../../components/ui';
import { chordSymbol } from '../../music/theory';
import { barTicks, PPQ } from '../../music/timing';
import { LIMITS, sectionSig, type Section } from '../../state/project';
import { Sym } from '../../components/Sym';
import { blocks, changeEnd, heading, headingOf, insertHeading, matchSections, plain, syllables } from './lyrics';
import './lyrics.css';

export function LyricsEditor() {
  const { project: p } = useStudio();
  const [view, setView] = useState<'write' | 'read'>('write');
  return (
    <div className="ly">
      <div className="ly-bar">
        <Seg label="View" value={view} onChange={setView} options={[{ value: 'write', label: 'Write' }, { value: 'read', label: 'Read with chords' }]} />
        {p.notes.length > LIMITS.notes * 0.9 && <span className="ly-limit">{p.notes.length.toLocaleString('en-GB')} of {LIMITS.notes.toLocaleString('en-GB')} characters</span>}
      </div>
      {view === 'write' ? <Writer key={p.id} /> : <Reader onWrite={() => setView('write')} />}
    </div>
  );
}

function Writer() {
  const { api, project: p } = useStudio();
  const area = useRef<HTMLTextAreaElement>(null);
  const text = p.notes, lines = useMemo(() => text.split('\n'), [text]);
  const counts = useMemo(() => lines.map(syllables), [lines]);
  const [line, setLine] = useState(0);
  const caret = useRef<number | null>(null);
  const { update, undo, redo, current } = api;

  // React puts the caret at the end when the value changes from outside. Put it where the change was.
  useLayoutEffect(() => {
    if (caret.current === null || !area.current) return;
    area.current.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [text]);

  // The browser's own undo knows nothing of headings put in by a button or of the song's history, and
  // would leave the two out of step. Undo here is always the song's undo, from the keys or the menu.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const step = (back: boolean) => {
      const was = current().notes;
      if (back) undo(); else redo();
      const now = current().notes;
      if (now !== was) caret.current = changeEnd(was, now);
    };
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k !== 'z' && k !== 'y') return;
      e.preventDefault(); e.stopPropagation();
      step(k === 'z' && !e.shiftKey);
    };
    const onInput = (e: InputEvent) => { if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') { e.preventDefault(); step(e.inputType === 'historyUndo'); } };
    el.addEventListener('keydown', onKey);
    el.addEventListener('beforeinput', onInput);
    return () => { el.removeEventListener('keydown', onKey); el.removeEventListener('beforeinput', onInput); };
  }, [undo, redo, current]);

  const track = () => { const el = area.current; if (el) setLine(el.value.slice(0, el.selectionStart).split('\n').length - 1); };
  const type = (value: string, at: number) => {
    // One undo step for a burst of typing on one line.
    update((now) => (now.notes === value ? now : { ...now, notes: value.slice(0, LIMITS.notes) }), { key: `lyrics-${value.slice(0, at).split('\n').length}` });
    track();
  };
  const goTo = (index: number) => {
    const el = area.current;
    if (!el) return;
    const at = lines.slice(0, index + 1).join('\n').length;
    el.focus();
    el.setSelectionRange(at, at);
    el.parentElement?.querySelectorAll('.ly-line')[index]?.scrollIntoView({ block: 'nearest' });
    setLine(index);
  };
  const put = (section: Section) => {
    const el = area.current;
    if (!el) return;
    const next = insertHeading(text, el === document.activeElement || el.selectionStart ? el.selectionStart : text.length, section.name);
    if (next.text.length > LIMITS.notes) return;
    caret.current = next.caret;
    update((now) => ({ ...now, notes: next.text }));
    el.focus();
  };

  // The nth section of a name belongs to the nth heading of that name, as in the reading view.
  const used = new Map<string, number>();
  const found = p.sections.map((s) => {
    const name = plain(s.name), n = used.get(name) ?? 0;
    used.set(name, n + 1);
    return lines.flatMap((l, i) => (plain(headingOf(l) ?? '') === name && headingOf(l) !== null ? [i] : []))[n] ?? -1;
  });
  const missing = p.sections.filter((_, i) => found[i] < 0);
  const putAll = () => update((now) => {
    const add = missing.map((s) => heading(s.name)).join('\n\n\n');
    const notes = `${now.notes.trimEnd()}${now.notes.trim() ? '\n\n' : ''}${add}\n`;
    return notes.length > LIMITS.notes ? now : { ...now, notes };
  });

  return (
    <div className="ly-write">
      <nav className="ly-sections" aria-label="Sections">
        <h2>Sections</h2>
        <ul>
          {p.sections.map((s, i) => (
            <li key={s.id}>
              {found[i] < 0 ? <button type="button" onClick={() => put(s)} aria-label={`Insert a heading for ${s.name}`} title="Insert its heading at the cursor"><span>{s.name}</span><IconPlus size={13} /></button>
                : <button type="button" className="in" onClick={() => goTo(found[i])} aria-label={`Go to ${s.name}`} title="Go to its heading"><span>{s.name}</span><small>line {found[i] + 1}</small></button>}
            </li>
          ))}
        </ul>
        {missing.length > 1 && <button type="button" className="btn" onClick={putAll}>Insert all headings</button>}
      </nav>
      <div className="ly-page">
        <div className="ly-paper">
          {/* The same text, laid out line by line behind the field, keeps each count beside its line however the text wraps. */}
          <div className="ly-mirror" aria-hidden>
            {lines.map((l, i) => <div key={i} className={`ly-line ${headingOf(l) !== null ? 'head' : ''} ${i === line ? 'here' : ''}`}><i>{counts[i] ?? ''}</i>{l || '\u200b'}</div>)}
          </div>
          <textarea ref={area} aria-label="Lyrics and notes" aria-describedby="ly-count" placeholder="Write lyrics or notes. They are saved with the song." maxLength={LIMITS.notes} spellCheck value={text}
            onChange={(e) => type(e.target.value, e.target.selectionStart)} onSelect={track} onFocus={track} />
        </div>
        <p className="ly-count" id="ly-count">{counts[line] ? `Line ${line + 1}: about ${counts[line]} ${counts[line] === 1 ? 'syllable' : 'syllables'}. ` : ''}Syllables are estimated from English spelling.</p>
      </div>
    </div>
  );
}

/** The chords of a section, bar by bar. A bar without a new chord carries the last one on. */
function chordBars(section: Section, bar: number, name: (c: Section['chords'][number]) => string): string[] {
  const out: string[][] = [];
  let at = 0;
  for (const c of section.chords) { const b = Math.floor(at / bar); (out[b] ??= []).push(name(c)); at += c.beats * PPQ; }
  return Array.from({ length: Math.ceil(at / bar) }, (_, i) => out[i]?.join(' ') ?? '%');
}

function Reader({ onWrite }: { onWrite: () => void }) {
  const { project: p, flats, spell } = useStudio();
  const list = useMemo(() => blocks(p.notes), [p.notes]), sections = matchSections(list, p.sections);
  if (!list.length) return <div className="ly-empty"><p>There are no lyrics yet.</p><button type="button" className="btn" onClick={onWrite}>Write some</button></div>;
  return (
    <div className="ly-read">
      <article>
        {list.map((b, i) => {
          const s = sections[i], names = namesIn(p, s ?? undefined, { flats, spell }), bars = s ? chordBars(s, barTicks(sectionSig(p, s)), (c) => chordSymbol(c, names.flats, names.spell)) : [], own = s ? ownText(p, p.sections.indexOf(s), spell ? undefined : flats) : '';
          return (
            <section key={i}>
              {b.heading && <h2>{b.heading}</h2>}
              {own && <p className="ly-own">{own}</p>}
              {b.heading && !s && <p className="ly-none">No section of this song has this name.</p>}
              {bars.length > 0 && <p className="ly-chords" aria-label={`Chords, bar by bar: ${bars.map((x) => (x === '%' ? 'same' : x)).join(', ')}`}>{bars.map((x, k) => <span key={k} aria-hidden>{x.split(' ').map((y, j) => <Fragment key={j}>{j > 0 && ' '}<Sym symbol={y} /></Fragment>)}</span>)}</p>}
              {b.lines.map((l, k) => <p key={k}>{l || '\u00a0'}</p>)}
            </section>
          );
        })}
      </article>
      <p className="ly-count">Chords are shown by bar above the words of their section. The song does not store which word a chord falls on.</p>
    </div>
  );
}
