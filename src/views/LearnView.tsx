import { useEffect, useMemo, useRef, useState } from 'react';
import { chordFunction, chordSymbol, chordTension, MODES, noteName, chordNumeral, type ChordFunction } from '../music/theory';
import { addSection, type Project, type ProjectApi } from '../state/project';
import { namesIn } from '../state/keys';
import { useStudio, type Studio, type ToastFn } from '../app/studio';
import { useTransport } from '../app/transport';
import { ChordDiagram } from '../components/Diagrams';
import { ChordName, prettySymbol, Seg } from '../components/ui';
import type { DiagramKind } from '../features/chords/ChordEditor';
import { endingOf, explain, FUNCTIONS, roleName, summarise, withDeceptiveEnding, withSevenths, type Summary } from './learn';
import './learn.css';

interface Tip { text: string; action?: { label: string; run: () => void } }
interface Props { api: ProjectApi; flats: boolean; diagram: DiagramKind; onDiagram: (k: DiagramKind) => void; toast: ToastFn; onGoWrite: () => void }

export function LearnView({ api, flats, diagram, onDiagram, toast, onGoWrite }: Props) {
  const { project: p, update } = api;
  const { auditionChord, spell } = useStudio();
  const now = useTransport((s) => (s.pos && s.pos.chordIndex >= 0 ? `${s.pos.sectionIndex}:${s.pos.chordIndex}` : null));
  const song = useMemo(() => summarise(p, flats, spell), [p, flats, spell]);
  const section = p.sections[p.activeSection] ?? p.sections[0];
  /** The chords of the open section are explained in its own key. The findings about the whole song use the key of the song. */
  const home = namesIn(p, section, { flats, spell });
  const ending = endingOf(section, home.key.tonic);
  const minorish = MODES[p.mode].minorish;
  const { detected, outside, extended } = song;
  const sameKey = !detected || (detected.tonic === p.tonic && MODES[detected.mode].minorish === minorish);
  const keyName = (tonic: number, mode: string) => `${prettySymbol(noteName(tonic, flats))} ${mode}`;

  if (!song.chords.length) return (
    <div className="view learn">
      <header><h1>Learn</h1><p className="muted">How the harmony of "{p.name}" works.</p></header>
      <div className="learn-empty"><p>This song has no chords yet. Add some, and this page explains what each one does.</p><button type="button" className="btn primary" onClick={onGoWrite}>Open the chord editor</button></div>
    </div>
  );

  // Every change made here is an ordinary edit; the message offers Undo while it is still the latest one.
  const act = (msg: string, fn: (q: Project) => Project) => {
    const next = update(fn);
    toast(msg, { label: 'Undo', run: () => { if (!api.undoIfLatest(next)) toast('The song has changed since then, so nothing was undone.'); } });
  };
  const tips: Tip[] = [];
  if (section.chords.length && ending?.name === 'Authentic cadence') tips.push({
    text: `${section.name} ends V to ${minorish ? 'i' : 'I'}. To surprise the listener, end on ${minorish ? '♭VI' : 'vi'} instead. That is a deceptive cadence.`,
    action: { label: 'Try the deceptive ending', run: () => act(`Last chord of ${section.name} changed`, (q) => withDeceptiveEnding(q, q.activeSection)) },
  });
  if (ending?.name === 'Open ending') tips.push({ text: `${section.name} ends away from home, which suits a verse that leads into a chorus.` });
  if (!outside) tips.push({ text: 'Every chord is in the key. One borrowed chord, such as ♭VI or iv, gives a lift. The chord editor suggests replacements for the chord you select.', action: { label: 'Open the chord editor', run: onGoWrite } });
  if (!extended && section.chords.some((c) => !c.locked)) tips.push({
    text: 'Sevenths make plain chords smoother and a little more jazzy without changing the harmony.',
    action: { label: `Add sevenths to ${section.name}`, run: () => act(`Sevenths added to ${section.name}`, (q) => withSevenths(q, q.activeSection)) },
  });
  if (p.sections.length < 2) tips.push({ text: 'A second section with different chords gives the song somewhere to go.', action: { label: 'Add a section', run: () => act('Section added', addSection) } });
  if (!sameKey && detected && detected.confidence > 0.7) tips.push({ text: `These chords also fit ${keyName(detected.tonic, detected.mode)}. Ending on ${prettySymbol(noteName(detected.tonic, flats))} would tip the balance that way.` });

  return (
    <div className="view learn">
      <header><h1>Learn</h1><p className="muted">How the harmony of "{p.name}" works.</p></header>

      <dl className="learn-facts">
        <div><dt>Key</dt><dd>{keyName(p.tonic, MODES[p.mode].label.toLowerCase())}</dd><dd>{!detected ? 'As set for the song' : sameKey ? 'The chords agree' : `The chords also suggest ${keyName(detected.tonic, detected.mode)}`}</dd></div>
        <div><dt>Chords</dt><dd>{song.chords.length}</dd><dd>{song.unique.length} different</dd></div>
        <div><dt>Colour</dt><dd>{outside + extended}</dd><dd>{outside} outside the key, {extended} with added notes</dd></div>
        <div><dt>Ending of {section.name}</dt><dd>{ending?.name ?? 'None yet'}</dd><dd>{ending ? '' : 'Needs two chords or more'}</dd></div>
      </dl>

      <section aria-labelledby="learn-tension">
        <h2 id="learn-tension">Tension</h2>
        <p className="muted">How strongly each chord pulls towards home, from the start of the song to the end.</p>
        <TensionChart p={p} song={song} flats={flats} spell={spell} now={now} />
      </section>

      <div className="learn-columns">
        <section aria-labelledby="learn-chords">
          <div className="learn-row">
            <h2 id="learn-chords">Chord by chord</h2>
            {p.sections.length > 1 && (
              <select className="select" aria-label="Section" value={p.activeSection} onChange={(e) => { const i = Number(e.target.value); update((q) => ({ ...q, activeSection: i }), { record: false }); }}>
                {p.sections.map((s, i) => <option key={s.id} value={i}>{s.name}</option>)}
              </select>
            )}
          </div>
          {section.chords.length ? (
            <ol className="learn-chords">
              {section.chords.map((c, i) => {
                const fn = chordFunction(c, home.key.tonic, home.key.mode);
                return (
                  <li key={c.id} style={{ ['--fn' as string]: `var(--fn-${fn})` }} data-now={now === `${p.activeSection}:${i}`}>
                    <button type="button" aria-label={`Hear ${chordSymbol(c, home.flats, home.spell)}`} title={`Hear ${chordSymbol(c, home.flats, home.spell)}`} onClick={() => auditionChord(c)}><ChordName symbol={chordSymbol(c, home.flats, home.spell)} /></button>
                    <span className="learn-roman">{chordNumeral(c, home.key.tonic, home.key.mode)}</span>
                    <p><b>{roleName(c, home.key)}.</b> {explain(c, section.chords[i + 1], home.key, home.flats, home.spell)}</p>
                  </li>
                );
              })}
            </ol>
          ) : <p className="muted">{section.name} has no chords.</p>}
          {ending && <p className="learn-ending"><b>{ending.name}.</b> {ending.text}</p>}
        </section>

        <section aria-labelledby="learn-ideas">
          <h2 id="learn-ideas">Ideas to try</h2>
          {tips.length ? (
            <ul className="learn-tips">{tips.slice(0, 4).map((t) => <li key={t.text}><p>{t.text}</p>{t.action && <button type="button" className="btn" onClick={t.action.run}>{t.action.label}</button>}</li>)}</ul>
          ) : <p className="muted">Nothing to suggest for {section.name}. It already uses chords from outside the key and added notes.</p>}
        </section>
      </div>

      <section aria-labelledby="learn-shapes">
        <div className="learn-row">
          <h2 id="learn-shapes">How to play the chords</h2>
          <Seg value={diagram} onChange={onDiagram} label="Instrument" options={[{ value: 'guitar', label: 'Guitar' }, { value: 'ukulele', label: 'Ukulele' }, { value: 'piano', label: 'Piano' }]} />
        </div>
        <ul className="learn-shapes">
          {song.unique.map(([symbol, c]) => <li key={symbol}><b><ChordName symbol={symbol} /></b><ChordDiagram chord={c} kind={diagram} compact /></li>)}
        </ul>
      </section>
    </div>
  );
}

const PAD = 16, TOP = 30, BOTTOM = 10;

/** One dot per chord, joined by a line, sized to its container so the labels stay readable on phones. */
function TensionChart({ p, song, flats, spell, now }: { p: Project; song: Summary; flats: boolean; spell: Studio['spell']; now: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(Math.max(240, Math.round(e.contentRect.width))));
    ro.observe(box.current!);
    return () => ro.disconnect();
  }, []);
  const { chords, counts } = song;
  const h = w < 500 ? 150 : 190;
  const gap = chords.length > 1 ? (w - PAD * 2) / (chords.length - 1) : 0;
  const x = (i: number) => (chords.length > 1 ? PAD + i * gap : w / 2);
  const y = (t: number) => h - BOTTOM - t * (h - TOP - BOTTOM);
  const pts = chords.map(({ chord, sectionIndex, chordIndex }, i) => ({
    x: x(i), y: y(chordTension(chord, p.tonic, p.mode)), fn: chordFunction(chord, p.tonic, p.mode), name: chordSymbol(chord, flats, spell), now: now === `${sectionIndex}:${chordIndex}`,
  }));
  const dots = gap > 9 || chords.length < 3;
  // Where each section begins, when there is room to say so.
  const starts = chords.flatMap((c, i) => (i > 0 && c.sectionIndex !== chords[i - 1].sectionIndex ? [i] : []));
  return (
    <div ref={box}>
      <ol className="sr-only">{chords.map(({ chord }, i) => <li key={i}>{pts[i].name}: {roleName(chord, p)}, tension {Math.round(chordTension(chord, p.tonic, p.mode) * 10)} of 10</li>)}</ol>
      <svg className="learn-chart" width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
        {[0, 0.5, 1].map((t) => <line key={t} x1={0} x2={w} y1={y(t)} y2={y(t)} stroke={t ? 'var(--line)' : 'var(--line-strong)'} />)}
        {starts.length <= w / 24 && starts.map((i) => <line key={i} x1={x(i) - gap / 2} x2={x(i) - gap / 2} y1={8} y2={h - BOTTOM} stroke="var(--line-strong)" />)}
        <path d={pts.map((pt, i) => `${i ? 'L' : 'M'}${pt.x},${pt.y}`).join('')} fill="none" stroke="var(--muted)" strokeWidth={1.5} strokeLinejoin="round" />
        {pts.map((pt, i) => (dots || pt.now) && <circle key={i} cx={pt.x} cy={pt.y} r={pt.now ? 7 : 5} fill={`var(--fn-${pt.fn})`} stroke="var(--paper)" strokeWidth={2} />)}
        {(gap > 40 || chords.length < 3) && pts.map((pt, i) => <text key={i} x={pt.x} y={pt.y - 12} textAnchor={i === 0 && chords.length > 1 ? 'start' : i && i === pts.length - 1 ? 'end' : 'middle'} dx={i === 0 && chords.length > 1 ? -6 : i && i === pts.length - 1 ? 6 : 0}>{prettySymbol(pt.name)}</text>)}
      </svg>
      <div className="learn-legend">
        {(Object.keys(FUNCTIONS) as ChordFunction[]).filter((f) => counts[f]).map((f) => <span key={f}><i style={{ background: `var(--fn-${f})` }} />{f === 'tonic' ? 'Home and near home' : FUNCTIONS[f]} {counts[f]}</span>)}
      </div>
    </div>
  );
}
