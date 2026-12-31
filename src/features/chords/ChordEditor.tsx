import { useId, useMemo, useState } from 'react';
import { useStudio } from '../../app/studio';
import { useNames } from '../../app/names';
import { ChordDiagram } from '../../components/Diagrams';
import { IconArrowLeft, IconChevron, IconDice, IconPlay } from '../../components/Icons';
import { NumberField } from '../../components/NumberField';
import { prettySymbol, Seg } from '../../components/ui';
import {
  chordFunction, chordNumeral, chordPitchClasses, chordRole, chordSymbol, chordToneNames, FUNCTION_INFO, noteName, parseChordSymbol, QUALITIES, QUALITY_ORDER, secondaryTarget, suggestReplacements,
  type Chord, type Quality,
} from '../../music/theory';
import { barQuarters, beatTicks, PPQ } from '../../music/timing';
import { seeded } from '../../music/compose/random';
import { findShapes } from '../../music/voicings';
import { MAX_CHORD_BEATS, sectionSig, updateSection } from '../../state/project';
import { useScrub } from '../inspector/useScrub';
import { Sym } from '../../components/Sym';
import { beatsLabel, CANNOT_READ, MIN_BEATS, moveRoot, palette, resize } from './edit';

export type DiagramKind = 'guitar' | 'ukulele' | 'piano';

/** The chosen chord: what it is, how long it lasts, what it does in the key and how to play it. */
export function ChordEditor({ chord: c, index, onChange }: { chord: Chord; index: number; onChange: (patch: Partial<Chord>) => void }) {
  const { api, project: p, section, auditionChord } = useStudio(), { key, flats, spell } = useNames();
  const scrub = useScrub(api);
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState('');
  const id = useId();
  const ts = sectionSig(p, section), unit = beatTicks(ts) / PPQ, bar = barQuarters(ts);
  const fn = chordFunction(c, key.tonic, key.mode), name = chordSymbol(c, flats, spell), role = chordRole(c, key.tonic, key.mode), target = secondaryTarget(c, key.tonic, key.mode);
  const tones = chordPitchClasses(c), toneNames = chordToneNames(c, flats, spell);
  const set = (patch: Partial<Chord>) => { onChange(patch); auditionChord({ ...c, ...patch }); };
  const commit = () => {
    if (typed === null) return;
    const read = typed.trim() ? parseChordSymbol(typed) : null;
    if (typed.trim() === name || !typed.trim()) { setTyped(null); setError(''); return; }
    if (!read) { setError(`"${typed.trim()}" is not a chord name. ${CANNOT_READ}`); return; }
    setTyped(null); setError('');
    set({ root: read.root, quality: read.quality, bass: read.bass });
  };
  const quick = [bar / 2, bar, bar * 2].filter((b) => Number.isInteger(b * 4) && b >= MIN_BEATS && b <= MAX_CHORD_BEATS);

  return (
    <section className="che" aria-labelledby={`${id}-t`}>
      <h2 id={`${id}-t`}><Sym symbol={name} /><span>{chordNumeral(c, key.tonic, key.mode)}</span></h2>
      <p className="che-fn" data-fn={fn}><b>{role.label}.</b> {target ? `A temporary dominant that points to ${prettySymbol(chordSymbol(target, flats, spell))}.` : role.blurb}</p>
      <label className="che-row"><span>Name</span><input className="input" value={typed ?? name} spellCheck={false} autoCapitalize="off" autoComplete="off" aria-invalid={!!error} aria-describedby={error ? `${id}-e` : undefined}
        onFocus={(e) => { setTyped(typed ?? name); e.currentTarget.select(); }} onChange={(e) => { setTyped(e.target.value); setError(''); }} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); else if (e.key === 'Escape') { setTyped(null); setError(''); } }} /></label>
      {error && <p className="che-error" id={`${id}-e`} role="alert">{error}</p>}
      <div className="che-row"><span>Root</span><select className="select" aria-label="Root" value={c.root} onChange={(e) => { const next = moveRoot(c, Number(e.target.value)); set({ root: next.root, bass: next.bass }); }}>
        {Array.from({ length: 12 }, (_, pc) => <option key={pc} value={pc}>{prettySymbol(noteName(pc, flats))}</option>)}</select></div>
      <div className="che-row"><span>Type</span><select className="select" aria-label="Chord type" value={c.quality} onChange={(e) => set({ quality: e.target.value as Quality })}>
        {QUALITY_ORDER.map((q) => <option key={q} value={q}>{QUALITIES[q].name}{q ? ` (${QUALITIES[q].label})` : ''}</option>)}</select></div>
      <div className="che-row"><span>Bass</span><select className="select" aria-label="Bass note" value={c.bass ?? -1} onChange={(e) => { const v = Number(e.target.value); set({ bass: v < 0 ? undefined : v }); }}>
        <option value={-1}>{prettySymbol(toneNames[0])}, the root</option>
        <optgroup label="Inversions">{tones.map((pc, i) => pc !== c.root && <option key={pc} value={pc}>{prettySymbol(toneNames[i])}, {['', 'first', 'second', 'third', 'fourth', 'fifth'][i] ?? `${i}th`} inversion</option>)}</optgroup>
        <optgroup label="Other bass notes">{Array.from({ length: 12 }, (_, pc) => !tones.includes(pc) && <option key={pc} value={pc}>{prettySymbol(noteName(pc, flats))}</option>)}</optgroup>
      </select></div>
      <div className="che-row"><span>Length</span><div className="che-length">
        <NumberField label="Chord length" value={c.beats / unit} min={MIN_BEATS / unit} max={MAX_CHORD_BEATS / unit} step={MIN_BEATS / unit} coarse={1} format={(v) => beatsLabel(v * unit, ts)} parse={(t) => { const n = parseFloat(t.replace(',', '.')); return Number.isNaN(n) ? null : /bar/i.test(t) ? (n * bar) / unit : n; }}
          onChange={(v, g) => scrub(`${c.id}-${g}`, (now) => { const i = now.sections.findIndex((s) => s.id === section.id); return i < 0 ? now : updateSection(now, i, (s) => ({ ...s, chords: resize(s.chords, c.id, v * unit) })); })} />
        <Seg label="Common lengths" value={c.beats} options={quick.map((b) => ({ value: b, label: b === bar / 2 ? '½ bar' : b === bar ? '1 bar' : '2 bars' }))} onChange={(b) => onChange({ beats: b })} />
      </div></div>
      <p className="che-tones">Notes {toneNames.map(prettySymbol).join(', ')}. Chord {index + 1} of {section.chords.length}.</p>
    </section>
  );
}

/** Chords to choose from: replaces the chosen chord, or adds after it. */
export function ChordPicker({ chord, onPick }: { chord: Chord | null; onPick: (c: { root: number; quality: Quality }, how: 'replace' | 'add') => void }) {
  const { key, flats, spell } = useNames();
  const [how, setHow] = useState<'replace' | 'add'>('replace');
  const [sevenths, setSevenths] = useState(false);
  const id = useId();
  const groups = useMemo(() => palette(key.tonic, key.mode, sevenths), [key.tonic, key.mode, sevenths]);
  const doing = chord ? how : 'add';
  return (
    <section className="chp" aria-labelledby={id}>
      <h2 id={id}>Choose a chord</h2>
      <div className="chp-how">
        {chord && <Seg label="What choosing does" value={how} onChange={setHow} options={[{ value: 'replace', label: 'Replace' }, { value: 'add', label: 'Add after' }]} />}
        <Seg label="Size of chord" value={sevenths ? 7 : 3} onChange={(v) => setSevenths(v === 7)} options={[{ value: 3, label: 'Triads' }, { value: 7, label: 'Sevenths' }]} />
      </div>
      {groups.map((g) => (
        <div key={g.id} role="group" aria-label={g.label}>
          <h3>{g.label}<span>{g.about}</span></h3>
          <div className="chp-keys">
            {g.chords.map((c) => {
              const name = chordSymbol(c, flats, spell), roman = chordNumeral(c, key.tonic, key.mode);
              return (
                <button key={name} type="button" data-fn={c.fn} aria-label={`${doing === 'add' ? 'Add' : 'Replace with'} ${name}, ${roman}, ${FUNCTION_INFO[c.fn].label}`} title={`${name}, ${FUNCTION_INFO[c.fn].label}`} onClick={() => onPick(c, doing)}>
                  <b><Sym symbol={name} /></b><small>{roman}</small>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </section>
  );
}

export function ChordSuggestions({ index, onReplace }: { index: number; onReplace: (c: Chord) => void }) {
  const { section, auditionChord } = useStudio(), { key, flats, spell } = useNames();
  const [shuffle, setShuffle] = useState(1);
  const id = useId();
  const list = useMemo(() => suggestReplacements(section.chords, index, key.tonic, key.mode, seeded(shuffle)), [section.chords, index, key.tonic, key.mode, shuffle]);
  return (
    <section className="chs" aria-labelledby={id}>
      <div className="chs-head"><h2 id={id}>Try instead</h2><button type="button" className="btn ghost" onClick={() => setShuffle((n) => n + 1)}><IconDice size={14} />Shuffle</button></div>
      <ol>
        {list.map((s) => {
          const name = chordSymbol(s.chord, flats, spell);
          return (
            <li key={name}>
              <button type="button" className="icon-btn" aria-label={`Hear ${name}`} title="Hear it" onClick={() => auditionChord(s.chord)}><IconPlay size={13} /></button>
              <button type="button" className="chs-use" data-fn={s.fn} aria-label={`Replace with ${name}. ${s.reason}`} onClick={() => onReplace(s.chord)}><b><Sym symbol={name} /></b><span>{prettySymbol(s.reason)}</span></button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function ChordShapes({ chord }: { chord: Chord }) {
  const { diagram, setDiagram } = useStudio();
  const [variant, setVariant] = useState(0);
  const id = useId();
  const shapes = useMemo(() => (diagram === 'piano' ? [] : findShapes(chord, diagram)), [chord, diagram]);
  const n = shapes.length, at = n ? variant % n : 0;
  return (
    <section className="chd" aria-labelledby={id}>
      <h2 id={id}>How to play it</h2>
      <Seg label="Instrument" value={diagram} onChange={(k) => { setDiagram(k); setVariant(0); }} options={[{ value: 'guitar', label: 'Guitar' }, { value: 'ukulele', label: 'Ukulele' }, { value: 'piano', label: 'Piano' }]} />
      <div className="chd-pic"><ChordDiagram chord={chord} kind={diagram} variant={at} /></div>
      {n > 1 && (
        <div className="chd-nav">
          <button type="button" className="icon-btn" aria-label="Previous shape" onClick={() => setVariant((at + n - 1) % n)}><IconArrowLeft size={15} /></button>
          <span>Shape {at + 1} of {n}</span>
          <button type="button" className="icon-btn" aria-label="Next shape" onClick={() => setVariant((at + 1) % n)}><IconChevron size={15} /></button>
        </div>
      )}
    </section>
  );
}
