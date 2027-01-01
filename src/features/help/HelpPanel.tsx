import { Fragment, useEffect, useRef, useState } from 'react';
import { keyLabel, useAllCommands } from '../../app/commands';
import { getLayout } from '../../app/layout';
import { useOwnKeys } from '../../app/keys';
import { useUi, visibleEditor } from '../../app/studio';
import { IconArrowLeft, IconX } from '../../components/Icons';
import { CATALOGUE } from './catalogue';
import { openHelp, useHelp } from './help';
import { linesOf } from './sheet';
import { hide, show } from './show';
import { TOPICS, type Step, type Topic } from './topics';
import './help.css';

/** Steps beside the work: the page behind stays in use, and each step can show its place. */
export function HelpPanel() {
  const { topic: id, asked } = useHelp(), topic = TOPICS.find((t) => t.id === id);
  const editor = useUi((s) => (s.mode === 'studio' ? visibleEditor(s) : null));
  const panel = useRef<HTMLElement>(null), title = useRef<HTMLHeadingElement>(null), opener = useRef<HTMLElement | null>(null);
  const [away, setAway] = useState(false);
  useEffect(() => {
    opener.current = document.activeElement as HTMLElement | null;
    return () => { hide(); if (opener.current?.isConnected && (document.activeElement === document.body || !document.activeElement)) opener.current.focus(); };
  }, []);
  // A dialog that closes gives the focus back a moment later, and the help is often opened from one.
  useEffect(() => { const t = setTimeout(() => title.current?.focus(), 60); return () => clearTimeout(t); }, [id, asked]);

  const close = () => openHelp(null);
  const lead = async (step: Step) => {
    const el = await show(step);
    if (!el || !panel.current) return !step.at || !!el;
    // Never over the thing it is showing, when there is room at the other side: left, or the top on a phone.
    const a = el.getBoundingClientRect(), b = panel.current.getBoundingClientRect();
    if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) setAway(getLayout() === 'phone' ? (a.top + a.bottom) / 2 > innerHeight / 2 : (a.left + a.right) / 2 > innerWidth / 2);
    return true;
  };
  const near = TOPICS.filter((t) => editor && t.editors.includes(editor)), rest = TOPICS.filter((t) => !near.includes(t));
  const list = (topics: readonly Topic[]) => <ul className="help-topics">{topics.map((t) => <li key={t.id}><button type="button" onClick={() => openHelp(t.id)}>{t.label}</button></li>)}</ul>;
  return (
    <aside ref={panel} className="help" aria-label="Step by step" data-away={away || undefined} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }}>
      <header>
        {topic && <button type="button" className="icon-btn" aria-label="All topics" title="All topics" onClick={() => openHelp('all')}><IconArrowLeft size={16} /></button>}
        <h2 ref={title} tabIndex={-1}>{topic?.label ?? 'Step by step'}</h2>
        <button type="button" className="icon-btn" aria-label="Close help" title="Close" onClick={close}><IconX size={16} /></button>
      </header>
      {topic ? <Steps key={topic.id} topic={topic} onShow={lead} /> : <>
        {near.length > 0 && <><h3>For what is open now</h3>{list(near)}<h3>More</h3></>}
        {list(rest)}
      </>}
    </aside>
  );
}

function Steps({ topic, onShow }: { topic: Topic; onShow: (s: Step) => Promise<boolean> }) {
  const [missing, setMissing] = useState<number | null>(null);
  return (
    <ol className="help-steps">
      {topic.steps.map((s, i) => (
        <li key={i}>
          <p><Text text={s.text} /></p>
          {(s.go || s.at) && <button type="button" className="btn" aria-label={`Show me step ${i + 1}`} onClick={() => { setMissing(null); void onShow(s).then((ok) => { if (!ok) setMissing(i); }); }}>Show me</button>}
          <p role="status" className="muted">{missing === i && 'This is not on the screen now. It may need a step before it.'}</p>
        </li>
      ))}
    </ol>
  );
}

/** A step with its keys as they are now. A command without a key is named instead. */
function Text({ text }: { text: string }) {
  const lines = linesOf(CATALOGUE, useAllCommands(), useOwnKeys());
  return text.split(/\{([\w.]+)\}/).map((part, i) => {
    if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
    const line = lines.find((l) => l.id === part);
    return line?.keys[0] ? <kbd key={i}>{keyLabel(line.keys[0])}</kbd> : <b key={i}>{line?.label ?? part}</b>;
  });
}
