import { useId, useMemo, useState } from 'react';
import {
  chordFunction, chordSymbol, FUNCTION_INFO, noteName, QUALITIES, QUALITY_ORDER, romanNumeral, scalePitchClasses, suggestReplacements,
  chordPitchClasses, type Chord, type ModeId,
} from '../../music/theory';
import { findShapes } from '../../music/voicings';
import { ChordDiagram } from '../../components/Diagrams';
import { ChordName, Seg } from '../../components/ui';
import { IconArrowLeft, IconChevron, IconCopy, IconDice, IconLock, IconPlay, IconTrash, IconUnlock, IconX } from '../../components/Icons';

export type DiagramKind = 'guitar' | 'ukulele' | 'piano';

interface Props {
  chords: Chord[];
  index: number;
  tonic: number;
  mode: ModeId;
  flats: boolean;
  diagram: DiagramKind;
  onDiagram: (k: DiagramKind) => void;
  onChange: (c: Chord) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onMove: (delta: -1 | 1) => void;
  onNavigate: (i: number) => void;
  onAudition: (c: Chord) => void;
  onClose: () => void;
}

export function ChordEditor({ chords, index, tonic, mode, flats, diagram, onDiagram, onChange, onDelete, onDuplicate, onMove, onNavigate, onAudition, onClose }: Props) {
  const chord = chords[index];
  const [variant, setVariant] = useState(0);
  const [seed, setSeed] = useState(0);
  const [manual, setManual] = useState(false);
  const ids = useId();
  // `seed` is a deliberate dependency: Shuffle re-ranks with fresh randomness.
  const suggestions = useMemo(() => (chords[index] ? suggestReplacements(chords, index, tonic, mode) : []), [chords, index, tonic, mode, seed]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!chord) return null;
  const scale = scalePitchClasses(tonic, mode);
  const fn = chordFunction(chord, tonic, mode);
  const sym = chordSymbol(chord, flats);
  const shapes = diagram === 'piano' ? [] : findShapes(chord, diagram);
  const shapeCount = shapes.length;
  const set = (patch: Partial<Chord>) => { const c = { ...chord, ...patch }; onChange(c); onAudition(c); setVariant(0); };
  // Changing the root keeps a slash bass at the same interval (C/E → D/F♯).
  const setRoot = (root: number) => set({ root, bass: chord.bass === undefined ? undefined : (chord.bass - chord.root + root + 12) % 12 });

  return (
    <>
      <div className="sheet-head">
        <button className="icon-btn" aria-label="Previous chord" disabled={index === 0} onClick={() => { onNavigate(index - 1); setVariant(0); }}><IconArrowLeft /></button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 id={`${ids}-title`}><ChordName symbol={sym} /></h2>
          <div className="roman">{romanNumeral(chord, tonic, mode)} · {QUALITIES[chord.quality].name} · <span className="fn-text" style={{ ['--fn' as string]: `var(--fn-${fn})` }}>{FUNCTION_INFO[fn].label}</span></div>
        </div>
        <button className="icon-btn" aria-label="Next chord" disabled={index >= chords.length - 1} onClick={() => { onNavigate(index + 1); setVariant(0); }}><IconChevron /></button>
        <button className="icon-btn" aria-label="Close editor" onClick={onClose}><IconX /></button>
      </div>

      <div className="editor-actions">
        <button className="btn primary sm" onClick={() => onAudition(chord)}><IconPlay size={16} /> Hear it</button>
        <button className={`btn sm ${chord.locked ? 'is-locked' : ''}`} aria-pressed={!!chord.locked} onClick={() => onChange({ ...chord, locked: !chord.locked })}>
          {chord.locked ? <IconLock size={16} /> : <IconUnlock size={16} />} {chord.locked ? 'Locked' : 'Lock'}
        </button>
        <button className="btn sm" onClick={onDuplicate}><IconCopy size={16} /> Duplicate</button>
        <button className="btn sm danger" onClick={onDelete} disabled={chords.length <= 1}><IconTrash size={16} /> Remove</button>
      </div>

      <section aria-labelledby={`${ids}-try`}>
        <div className="row" style={{ marginBottom: 8 }}>
          <h3 id={`${ids}-try`} style={{ margin: 0 }}>Try instead</h3>
          <span className="spacer" />
          <button className="btn ghost sm" onClick={() => setSeed((s) => s + 1)}><IconDice size={16} /> Shuffle</button>
        </div>
        <div className="suggestions">
          {suggestions.slice(0, 6).map((s) => (
            <button key={`${s.chord.root}-${s.chord.quality}`} className="suggestion" style={{ ['--fn' as string]: `var(--fn-${s.fn})` }} onClick={() => set({ root: s.chord.root, quality: s.chord.quality, bass: undefined })}>
              <span className="sym"><ChordName symbol={chordSymbol(s.chord, flats)} /></span>
              <span className="why">{s.reason}</span>
              <span className="fn-pill">{FUNCTION_INFO[s.fn].label}</span>
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby={`${ids}-shape`}>
        <h3 id={`${ids}-shape`}>How to play it</h3>
        <Seg value={diagram} onChange={(k) => { onDiagram(k); setVariant(0); }} label="Diagram instrument" options={[{ value: 'guitar', label: 'Guitar' }, { value: 'ukulele', label: 'Ukulele' }, { value: 'piano', label: 'Piano' }]} />
        <div className="diagram-wrap" style={{ marginTop: 8 }}>
          {shapeCount > 1 && <button className="icon-btn" aria-label="Previous shape" onClick={() => setVariant((v) => (v + shapeCount - 1) % shapeCount)}><IconArrowLeft /></button>}
          <div className="diagram-center">
            <ChordDiagram chord={chord} kind={diagram} variant={variant} />
            {shapeCount > 1 && <div className="mono muted" style={{ fontSize: 12 }}>Shape {(variant % shapeCount) + 1} of {shapeCount}</div>}
            <div className="mono muted" style={{ fontSize: 12 }}>{chordPitchClasses(chord).map((p) => noteName(p, flats)).join(' · ')}</div>
          </div>
          {shapeCount > 1 && <button className="icon-btn" aria-label="Next shape" onClick={() => setVariant((v) => (v + 1) % shapeCount)}><IconChevron /></button>}
        </div>
      </section>

      <section aria-labelledby={`${ids}-len`}>
        <h3 id={`${ids}-len`}>Length and position</h3>
        <Seg value={chord.beats} onChange={(b) => onChange({ ...chord, beats: b })} label="Chord length" options={[1, 2, 4, 8].map((b) => ({ value: b, label: b === 4 ? '1 bar' : b === 8 ? '2 bars' : `${b} beat${b > 1 ? 's' : ''}` }))} />
        <div className="row" style={{ marginTop: 8, gap: 6 }}>
          <button className="btn sm" disabled={index === 0} onClick={() => onMove(-1)}><IconArrowLeft size={16} /> Move earlier</button>
          <button className="btn sm" disabled={index >= chords.length - 1} onClick={() => onMove(1)}>Move later <IconChevron size={16} /></button>
        </div>
      </section>

      <section>
        <button className="btn ghost sm disclosure" aria-expanded={manual} aria-controls={`${ids}-manual`} onClick={() => setManual((m) => !m)}>
          {manual ? 'Hide manual editing' : 'Change root, quality or bass note'}
        </button>
        {manual && (
          <div id={`${ids}-manual`}>
            <h3 id={`${ids}-root`} style={{ marginTop: 14 }}>Root</h3>
            <div className="note-grid" role="group" aria-labelledby={`${ids}-root`}>
              {Array.from({ length: 12 }, (_, pc) => (
                <button key={pc} aria-pressed={chord.root === pc} className={scale.includes(pc) ? 'in-key' : ''} onClick={() => setRoot(pc)}>{noteName(pc, flats)}</button>
              ))}
            </div>
            <h3 id={`${ids}-q`} style={{ marginTop: 16 }}>Quality</h3>
            <div className="q-grid" role="group" aria-labelledby={`${ids}-q`}>
              {QUALITY_ORDER.map((q) => (
                <button key={q || 'maj'} aria-pressed={chord.quality === q} onClick={() => set({ quality: q })}>{QUALITIES[q].label}</button>
              ))}
            </div>
            <label className="field" htmlFor={`${ids}-bass`} style={{ marginTop: 16 }}>
              <span className="label">Bass note (slash chord)</span>
              <select id={`${ids}-bass`} className="select" value={chord.bass ?? -1} onChange={(e) => { const v = Number(e.target.value); set({ bass: v < 0 ? undefined : v }); }}>
                <option value={-1}>Root ({noteName(chord.root, flats)})</option>
                {chordPitchClasses(chord).filter((p) => p !== chord.root).map((p) => <option key={p} value={p}>/{noteName(p, flats)} — inversion</option>)}
                {Array.from({ length: 12 }, (_, p) => p).filter((p) => !chordPitchClasses(chord).includes(p)).map((p) => <option key={`o${p}`} value={p}>/{noteName(p, flats)}</option>)}
              </select>
            </label>
          </div>
        )}
      </section>
      <p className="muted" style={{ fontSize: 12.5, marginTop: 16 }}>{FUNCTION_INFO[fn].blurb}</p>
    </>
  );
}
