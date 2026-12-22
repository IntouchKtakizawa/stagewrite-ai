import { useEffect, useMemo, useRef, useState } from 'react';
import {
  chordFunction, chordSymbol, chordTension, detectCadence, detectKey, FUNCTION_INFO, MODES, noteName, QUALITIES, romanNumeral,
  type Chord, type ChordFunction,
} from '../music/theory';
import { addSection, updateSection, type Project, type ProjectApi } from '../state/project';
import { generateProgression } from '../music/theory';
import { ChordDiagram } from '../components/Diagrams';
import type { DiagramKind } from '../features/chords/ChordEditor';
import { ChordName, Seg } from '../components/ui';

function explain(c: Chord, next: Chord | undefined, p: Project, flats: boolean): string {
  const fn = chordFunction(c, p.tonic, p.mode);
  const interval = (c.root - p.tonic + 12) % 12;
  const name = chordSymbol(c, flats);
  if (fn === 'secondary' && next) return `${name} borrows the dominant sound of ${noteName((c.root + 5) % 12, flats)} — it leans into what comes next.`;
  if (fn === 'borrowed') return `${name} is borrowed from ${noteName(p.tonic, flats)} ${MODES[p.mode].minorish ? 'major' : 'minor'} — a bittersweet twist.`;
  if (fn === 'chromatic') return `${name} sits outside the key — a bold color change.`;
  if (interval === 0) return `${name} is home. Starting or ending here feels settled.`;
  if (fn === 'dominant') return `${name} creates tension that wants to resolve${next ? ` — here it moves to ${chordSymbol(next, flats)}` : ''}.`;
  if (fn === 'subdominant') return `${name} steps away from home and sets up motion.`;
  return `${name} shares notes with the home chord, so it feels like a softer version of home.`;
}

interface Tip { text: string; action?: { label: string; run: () => void } }

export function LearnView({ api, flats, diagram, onDiagram, toast, onGoWrite }: { api: ProjectApi; flats: boolean; diagram: DiagramKind; onDiagram: (k: DiagramKind) => void; toast: (msg: string, action?: { label: string; run: () => void }) => void; onGoWrite: () => void }) {
  const { project: p, update } = api;
  // Every tip action is a normal undoable edit; the toast offers Undo while it is still the latest change.
  const act = (msg: string, fn: (q: Project) => Project) => {
    const next = update(fn);
    toast(msg, { label: 'Undo', run: () => { if (!api.undoIfLatest(next)) toast('Nothing undone — you have changed the song since.'); } });
  };
  const chartRef = useRef<HTMLDivElement>(null);
  const [chartW, setChartW] = useState(640);
  useEffect(() => {
    const el = chartRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setChartW(Math.max(260, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const all = useMemo(() => p.sections.flatMap((s) => s.chords.map((c) => ({ c, s: s.name }))), [p.sections]);
  const section = p.sections[p.activeSection] ?? p.sections[0];
  const detected = useMemo(() => detectKey(all.map((x) => x.c)), [all]);
  const cadence = detectCadence(section.chords, p.tonic);
  const fnCounts = all.reduce<Record<string, number>>((m, { c }) => { const f = chordFunction(c, p.tonic, p.mode); m[f] = (m[f] ?? 0) + 1; return m; }, {});
  const unique = useMemo(() => {
    const seen = new Map<string, Chord>();
    all.forEach(({ c }) => { const k = chordSymbol(c, flats); if (!seen.has(k)) seen.set(k, c); });
    return [...seen.entries()];
  }, [all, flats]);
  const colorful = (fnCounts.borrowed ?? 0) + (fnCounts.secondary ?? 0) + (fnCounts.chromatic ?? 0);
  const extended = all.filter(({ c }) => QUALITIES[c.quality].intervals.length > 3).length;

  // Tension curve, sized to its container so labels stay readable on phones.
  const W = chartW, H = Math.round(Math.min(220, Math.max(150, chartW * 0.32))), pad = 18;
  const pts = all.map(({ c }, i) => ({ x: pad + (all.length <= 1 ? 0.5 : i / (all.length - 1)) * (W - pad * 2), y: H - pad - chordTension(c, p.tonic, p.mode) * (H - pad * 2.4), fn: chordFunction(c, p.tonic, p.mode), c }));
  const path = pts.map((pt, i) => {
    if (i === 0) return `M${pt.x},${pt.y}`;
    const prev = pts[i - 1];
    const cx = (prev.x + pt.x) / 2;
    return `C${cx},${prev.y} ${cx},${pt.y} ${pt.x},${pt.y}`;
  }).join(' ');

  const minorish = MODES[p.mode].minorish;
  const tips: Tip[] = [];
  if (!colorful) tips.push({ text: 'Everything is in key. Swapping one chord for a borrowed one (like ♭VI or iv) gives an emotional lift. Tap a chord on Write and look under "Try instead".', action: { label: 'Go to Write', run: onGoWrite } });
  if (cadence?.name === 'Open ending') tips.push({ text: 'This section ends away from home — perfect for a verse that leads into a chorus.' });
  if (cadence?.name === 'Authentic cadence') tips.push({
    text: `Strong V → ${minorish ? 'i' : 'I'} ending. For a surprise, end on ${minorish ? '♭VI' : 'vi'} instead (a deceptive cadence).`,
    action: { label: 'Try the deceptive ending', run: () => act('Last chord changed to a deceptive ending', (q) => updateSection(q, q.activeSection, (s) => ({
      ...s, chords: s.chords.map((c, i) => (i === s.chords.length - 1 ? { ...c, root: (q.tonic + (minorish ? 8 : 9)) % 12, quality: minorish ? '' : 'm', bass: undefined } : c)),
    }))) },
  });
  if (!extended) tips.push({
    text: 'Rich complexity adds 7ths and 9ths for a jazzier, smoother color.',
    action: { label: 'Make this section rich', run: () => act(`${section.name} regenerated with rich chords`, (q) => {
      const r = { ...q, complexity: 'rich' as const };
      const chords = generateProgression({ tonic: r.tonic, mode: r.mode, genre: r.genre, complexity: 'rich', length: r.length, existing: r.sections[r.activeSection].chords });
      return updateSection(r, r.activeSection, (s) => ({ ...s, chords }));
    }) },
  });
  if (p.sections.length < 2) tips.push({ text: 'A chorus with a different progression adds contrast, which makes a song feel like a journey.', action: { label: 'Add a section', run: () => act('New section added', addSection) } });
  if (detected.tonic !== p.tonic && detected.confidence > 0.7) tips.push({ text: `Your chords also sound a lot like ${noteName(detected.tonic, flats)} ${detected.mode}. That ambiguity can be a feature!` });
  const sameKey = detected.tonic === p.tonic && MODES[detected.mode].minorish === minorish;

  return (
    <div className="view">
      <header className="view-head">
        <h1>Learn</h1>
        <span className="eyebrow">Why your progression works</span>
      </header>

      <div className="stat-row">
        <div className="stat"><div className="k">Key</div><div className="v">{noteName(p.tonic, flats)} {MODES[p.mode].label}</div><div className="s">{sameKey ? 'Detected from your chords' : `Also sounds like ${noteName(detected.tonic, flats)} ${detected.mode}`}</div></div>
        <div className="stat"><div className="k">Ending</div><div className="v" style={{ fontSize: 18 }}>{cadence?.name ?? '—'}</div><div className="s">{section.name}</div></div>
        <div className="stat"><div className="k">Chords</div><div className="v">{all.length}</div><div className="s">{unique.length} unique</div></div>
        <div className="stat"><div className="k">Color</div><div className="v">{colorful + extended}</div><div className="s">{colorful} outside key · {extended} extended</div></div>
      </div>

      <section className="card tension" style={{ marginTop: 14 }}>
        <div className="card-head"><div><h2>Tension curve</h2><div className="sub">How much each chord pulls against home, across the whole song</div></div></div>
        <div ref={chartRef}>
        <ol className="sr-only">
          {pts.map((pt, i) => <li key={i}>{chordSymbol(pt.c, flats)}: {FUNCTION_INFO[pt.fn].label}, tension {Math.round(chordTension(pt.c, p.tonic, p.mode) * 10)} of 10</li>)}
        </ol>
        <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
          <defs>
            <linearGradient id="tg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity="0.35" /><stop offset="1" stopColor="var(--accent)" stopOpacity="0" /></linearGradient>
          </defs>
          {[0.25, 0.5, 0.75].map((g) => <line key={g} x1={pad} x2={W - pad} y1={H - pad - g * (H - pad * 2.4)} y2={H - pad - g * (H - pad * 2.4)} stroke="var(--line)" />)}
          {pts.length > 1 && <path d={`${path} L${pts[pts.length - 1].x},${H - pad} L${pts[0].x},${H - pad} Z`} fill="url(#tg)" />}
          <path d={path} fill="none" stroke="var(--accent)" strokeWidth={2.5} />
          {pts.map((pt, i) => (
            <g key={i}>
              <circle cx={pt.x} cy={pt.y} r={6} fill={`var(--fn-${pt.fn})`} stroke="var(--surface)" strokeWidth={2.5} />
              {all.length <= Math.floor(W / 42) && <text x={pt.x} y={pt.y - 12} textAnchor="middle" fontSize="12" fontWeight="700" fill="var(--text)" fontFamily="var(--font-display)">{chordSymbol(pt.c, flats)}</text>}
            </g>
          ))}
        </svg>
        </div>
        <div className="legend">
          {(Object.keys(FUNCTION_INFO) as ChordFunction[]).filter((f) => fnCounts[f]).map((f) => (
            <span key={f} style={{ ['--fn' as string]: `var(--fn-${f})` }}><i />{FUNCTION_INFO[f].label} · {fnCounts[f]}</span>
          ))}
        </div>
      </section>

      <div className="grid-2" style={{ marginTop: 14 }}>
        <section className="card">
          <div className="card-head"><div><h2>{section.name}, chord by chord</h2></div></div>
          <div className="breakdown">
            {section.chords.map((c, i) => {
              const fn = chordFunction(c, p.tonic, p.mode);
              return (
                <div key={c.id} className="breakdown-item" style={{ ['--fn' as string]: `var(--fn-${fn})` }}>
                  <div><div className="sym"><ChordName symbol={chordSymbol(c, flats)} /></div><div className="r">{romanNumeral(c, p.tonic, p.mode)}</div></div>
                  <div className="d"><b>{FUNCTION_INFO[fn].label}.</b> {explain(c, section.chords[i + 1], p, flats)}</div>
                </div>
              );
            })}
          </div>
          {cadence && <p className="muted" style={{ fontSize: 13, marginTop: 12 }}><b style={{ color: 'var(--text)' }}>{cadence.name}:</b> {cadence.description}</p>}
        </section>

        <section className="card">
          <div className="card-head"><div><h2>Ideas to try</h2></div></div>
          <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 10, color: 'var(--muted)', fontSize: 14 }}>
            {tips.slice(0, 4).map((t) => (
              <li key={t.text}>{t.text}{t.action && <><br /><button className="btn sm tip-action" onClick={t.action.run}>{t.action.label}</button></>}</li>
            ))}
          </ul>
        </section>
      </div>

      <section className="card" style={{ marginTop: 14 }}>
        <div className="card-head">
          <div><h2>Chord sheet</h2><div className="sub">Every chord in the song</div></div>
        </div>
        <Seg value={diagram} onChange={onDiagram} label="Diagram instrument" options={[{ value: 'guitar', label: 'Guitar' }, { value: 'ukulele', label: 'Ukulele' }, { value: 'piano', label: 'Piano' }]} />
        <div className="sheet-diagrams" style={{ marginTop: 12 }}>
          {unique.map(([sym, c]) => (
            <div className="cell" key={sym}>
              <b><ChordName symbol={sym} /></b>
              <div style={{ display: 'grid', placeItems: 'center', marginTop: 4, minHeight: 90 }}><ChordDiagram chord={c} kind={diagram} compact /></div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
