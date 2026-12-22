import { useId, useRef, useState, type FormEvent, type KeyboardEvent, type PointerEvent } from 'react';
import {
  chordFunction, chordSymbol, FUNCTION_INFO, generateProgression, GENRES, MODES, MOODS, noteName, parseChordList, romanNumeral, uid,
  type Chord, type GenreId, type ModeId, type MoodId,
} from '../../music/theory';
import {
  addSection, fitToBar, isGenreSound, isTouched, moveChord, restoreChord, transposeSong, playbackForGenre, restoreSection, updateSection, type Project,
} from '../../state/project';
import { useStudio } from '../../app/studio';
import { useTransport } from '../../app/transport';
import { ChordEditor, type DiagramKind } from './ChordEditor';
import { ChordName, prettySymbol, Seg, Sheet } from '../../components/ui';
import { IconDice, IconGrip, IconLock, IconMinus, IconPlus, IconSpark, IconTrash, IconUnlock } from '../../components/Icons';

const vibeSignature = (p: Project) => `${p.genre}|${p.mode}|${p.complexity}|${p.length}`;

export function ChordsEditor() {
  const { api, project: p, section, flats, toast, auditionChord } = useStudio();
  const { update } = api;
  const [editing, setEditing] = useState<number | null>(null);
  const [diagram, setDiagram] = useState<DiagramKind>('guitar');
  const onEdit = setEditing;
  const pos = useTransport((s) => s.pos);
  const ids = useId();
  const [showMore, setShowMore] = useState(false);
  const [typed, setTyped] = useState('');
  const [typedError, setTypedError] = useState('');
  const [generatedFor, setGeneratedFor] = useState(() => vibeSignature(p));
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const drag = useRef<number | null>(null);

  const vibeChanged = vibeSignature(p) !== generatedFor;

  const generate = () => {
    update((prev) => {
      const chords = fitToBar(generateProgression({ tonic: prev.tonic, mode: prev.mode, genre: prev.genre, complexity: prev.complexity, length: prev.length, existing: prev.sections[prev.activeSection].chords }), prev.timeSig);
      return updateSection(prev, prev.activeSection, (s) => ({ ...s, chords }));
    });
    setGeneratedFor(vibeSignature(p));
  };

  // Vibe controls only change settings; the progression changes when the user presses Generate.
  const setGenre = (g: GenreId) => {
    if (g === p.genre) return;
    const keepSound = !isGenreSound(p.playback, p.genre);
    update((prev) => ({
      ...prev,
      genre: g,
      bpm: prev.bpm === GENRES[prev.genre].bpm ? GENRES[g].bpm : prev.bpm,
      playback: keepSound ? prev.playback : playbackForGenre(g, prev.playback, prev.timeSig),
    }));
    if (keepSound) toast(`Genre set to ${GENRES[g].label}. Your own band settings were kept.`);
  };
  const setMood = (m: MoodId) => update((prev) => ({ ...prev, mood: m, mode: MOODS[m].mode }));
  const setMode = (mode: ModeId) => update((prev) => ({
    ...prev, mode,
    mood: MOODS[prev.mood].mode === mode ? prev.mood : (Object.keys(MOODS) as MoodId[]).find((m) => MOODS[m].mode === mode) ?? prev.mood,
  }));

  const transpose = (semis: number) => update((prev) => transposeSong(prev, semis));

  const toggleLock = (i: number) => update((prev) => updateSection(prev, prev.activeSection, (s) => ({ ...s, chords: s.chords.map((c, j) => (j === i ? { ...c, locked: !c.locked } : c)) })));

  const addChords = (e?: FormEvent) => {
    e?.preventDefault();
    const last = section.chords[section.chords.length - 1];
    let added: Chord[];
    if (typed.trim()) {
      const { chords, bad } = parseChordList(typed);
      if (bad.length) { setTypedError(`Couldn't read ${bad.map((b) => `"${b}"`).join(', ')}. Try C, Am7, F#m7b5, C6/9 or G/B.`); return; }
      added = chords.map((c) => ({ id: uid(), ...c, beats: last?.beats ?? 4 }));
    } else {
      added = [{ id: uid(), root: p.tonic, quality: MODES[p.mode].minorish ? 'm' : '', beats: last?.beats ?? 4 }];
    }
    update((prev) => updateSection(prev, prev.activeSection, (s) => ({ ...s, chords: [...s.chords, ...added] })));
    setTyped('');
    setTypedError('');
  };

  const move = (from: number, to: number) => update((prev) => moveChord(prev, from, to));

  // Reordering: drag the grip with mouse, pen or finger, or use arrow keys on it.
  const indexAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-chord-index]');
    return el ? Number(el.dataset.chordIndex) : null;
  };
  const onGripDown = (e: PointerEvent<HTMLButtonElement>, i: number) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = i;
    setDragFrom(i);
    setDragOver(i);
  };
  const onGripMove = (e: PointerEvent<HTMLButtonElement>) => {
    if (drag.current === null) return;
    const over = indexAt(e.clientX, e.clientY);
    if (over !== null) setDragOver(over);
  };
  const endDrag = (commitMove: boolean) => {
    if (commitMove && drag.current !== null && dragOver !== null) move(drag.current, dragOver);
    drag.current = null;
    setDragFrom(null);
    setDragOver(null);
  };
  const onGripKey = (e: KeyboardEvent<HTMLButtonElement>, i: number, id: string) => {
    const to = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowRight' || e.key === 'ArrowDown' ? i + 1 : null;
    if (to === null || to < 0 || to >= section.chords.length) return;
    e.preventDefault();
    move(i, to);
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-grip="${id}"]`)?.focus());
  };

  const removeSection = () => {
    if (p.sections.length <= 1) return;
    const index = p.activeSection;
    const removed = p.sections[index];
    update((prev) => ({ ...prev, sections: prev.sections.filter((_, i) => i !== index), activeSection: Math.max(0, index - 1) }));
    toast(`Removed ${removed.name}`, { label: 'Undo', run: () => update((prev) => restoreSection(prev, index, removed)) });
  };

  const surprise = () => {
    const gs = Object.keys(GENRES) as GenreId[];
    const ms = Object.keys(MOODS) as MoodId[];
    const g = gs[Math.floor(Math.random() * gs.length)];
    const m = ms[Math.floor(Math.random() * ms.length)];
    const tonic = Math.floor(Math.random() * 12);
    const keepSound = !isGenreSound(p.playback, p.genre);
    const next = update((prev) => {
      const base = { ...prev, genre: g, mood: m, mode: MOODS[m].mode, tonic, bpm: GENRES[g].bpm, playback: keepSound ? prev.playback : playbackForGenre(g, prev.playback, prev.timeSig) };
      const chords = fitToBar(generateProgression({ tonic, mode: base.mode, genre: g, complexity: base.complexity, length: base.length, existing: prev.sections[prev.activeSection].chords }), base.timeSig);
      return updateSection(base, base.activeSection, (s) => ({ ...s, chords }));
    });
    setGeneratedFor(vibeSignature(next));
    toast(`Surprise: ${MOODS[m].label} ${GENRES[g].label} in ${noteName(tonic, flats)}`, {
      label: 'Undo', run: () => { if (!api.undoIfLatest(next)) toast('Nothing undone — you have changed the song since.'); },
    });
  };

  const lockedCount = section.chords.filter((c) => c.locked).length;
  const playingHere = pos && !pos.countIn && pos.sectionIndex === p.activeSection;
  const moodMatches = (m: MoodId) => p.mood === m && MOODS[m].mode === p.mode;

  return (
    <div className="view">
      <header className="view-head">
        <h1>Write</h1>
        <span className="eyebrow">{noteName(p.tonic, flats)} {MODES[p.mode].label} · {GENRES[p.genre].label} · {p.bpm} BPM</span>
      </header>
      {!isTouched(p) && (
        <p className="intro">Pick a vibe and press Generate, then tap any chord to hear it, swap it or lock it. Everything runs on music-theory rules on your device.</p>
      )}

      <section className="card" aria-label="Chords">
        <div className="sections" role="group" aria-label="Song sections">
          {p.sections.map((s, i) => (
            <button key={s.id} className={`section-tab ${pos && pos.sectionIndex === i ? 'playing' : ''}`} aria-pressed={i === p.activeSection} onClick={() => update((prev) => ({ ...prev, activeSection: i }), { record: false })}>
              {s.name}{s.repeat > 1 && <span className="rep">×{s.repeat}</span>}
            </button>
          ))}
          <button className="section-tab add" onClick={() => update(addSection)}><IconPlus size={16} /> Section</button>
        </div>

        <div className="chord-grid">
          {section.chords.map((c, i) => {
            const fn = chordFunction(c, p.tonic, p.mode);
            const now = playingHere && pos.chordIndex === i;
            const sym = chordSymbol(c, flats);
            return (
              <div
                key={c.id}
                data-chord-index={i}
                className={`chord-slot ${dragFrom === i ? 'dragging' : ''} ${dragOver === i && dragFrom !== null && dragFrom !== i ? 'drop-target' : ''}`}
                style={{ ['--fn' as string]: `var(--fn-${fn})`, ['--n' as string]: i }}
              >
                <button className={`chord-card ${now ? 'now' : ''}`} onClick={() => onEdit(i)}
                  aria-label={`Chord ${i + 1}: ${sym}, ${romanNumeral(c, p.tonic, p.mode)}, ${FUNCTION_INFO[fn].label}, ${c.beats} beats${c.locked ? ', locked' : ''}. Edit`}>
                  <span className="bar-no" aria-hidden>{String(i + 1).padStart(2, '0')}</span>
                  <span className="chord-name"><ChordName symbol={sym} /></span>
                  <span className="chord-roman">{romanNumeral(c, p.tonic, p.mode)}</span>
                  <span className="chord-foot">
                    <span className="fn-pill">{FUNCTION_INFO[fn].label}</span>
                    <span className="beat-dots" aria-hidden>
                      {Array.from({ length: Math.min(8, c.beats) }, (_, b) => <i key={b} className={now && pos.beat === b % 4 ? 'on' : ''} />)}
                    </span>
                  </span>
                </button>
                <button className={`lock-btn ${c.locked ? 'on' : ''}`} aria-label={`${c.locked ? 'Unlock' : 'Lock'} ${sym}`} aria-pressed={!!c.locked} onClick={() => toggleLock(i)}>
                  {c.locked ? <IconLock size={17} /> : <IconUnlock size={17} />}
                </button>
                {section.chords.length > 1 && (
                  <button className="grip-btn" data-grip={c.id} aria-label={`Move ${sym}. Drag, or use arrow keys`}
                    onPointerDown={(e) => onGripDown(e, i)} onPointerMove={onGripMove} onPointerUp={() => endDrag(true)} onPointerCancel={() => endDrag(false)}
                    onKeyDown={(e) => onGripKey(e, i, c.id)}>
                    <IconGrip size={16} />
                  </button>
                )}
              </div>
            );
          })}
          <form className="chord-add" onSubmit={addChords}>
            <label htmlFor={`${ids}-typed`} className="sr-only">Chords to add</label>
            <input id={`${ids}-typed`} className="input" placeholder="Type chords: Am F C G" value={typed} autoComplete="off" autoCapitalize="off" spellCheck={false}
              aria-invalid={!!typedError} aria-describedby={typedError ? `${ids}-err` : undefined}
              onChange={(e) => { setTyped(e.target.value); setTypedError(''); }} />
            <button type="submit" className="btn sm"><IconPlus size={16} /> {typed.trim() ? 'Add' : 'Add chord'}</button>
            {typedError && <p id={`${ids}-err`} className="field-error" role="alert">{typedError}</p>}
          </form>
        </div>

        <div className="generate-bar">
          <button className="btn primary big" onClick={generate}>
            <IconSpark /> {vibeChanged ? `Generate ${GENRES[p.genre].label}` : 'Generate'}{lockedCount ? ` (keeps ${lockedCount} locked)` : ''}
          </button>
          <button className="btn big" aria-label="Surprise me" title="Surprise me" onClick={surprise}><IconDice /></button>
        </div>
        {vibeChanged && <p className="hint" role="status">New vibe selected. Press Generate to hear it; your current chords stay until you do.</p>}

        <div className="toolbar">
          <div className="group" role="group" aria-label="Key">
            <span className="lbl">Key</span>
            <button className="icon-btn" aria-label="Key down a semitone" onClick={() => transpose(-1)}><IconMinus size={18} /></button>
            <span className="mono key-now">{prettySymbol(noteName(p.tonic, flats))}</span>
            <button className="icon-btn" aria-label="Key up a semitone" onClick={() => transpose(1)}><IconPlus size={18} /></button>
          </div>
          <div className="group" role="group" aria-label="Section repeats">
            <span className="lbl">Repeat</span>
            <button className="icon-btn" aria-label="Fewer repeats" onClick={() => update((prev) => updateSection(prev, prev.activeSection, (s) => ({ ...s, repeat: Math.max(1, s.repeat - 1) })))}><IconMinus size={18} /></button>
            <span className="mono" style={{ minWidth: 22, textAlign: 'center' }}>×{section.repeat}</span>
            <button className="icon-btn" aria-label="More repeats" onClick={() => update((prev) => updateSection(prev, prev.activeSection, (s) => ({ ...s, repeat: Math.min(8, s.repeat + 1) })))}><IconPlus size={18} /></button>
          </div>
          <span className="spacer" />
          <input className="input" style={{ width: 130, height: 44 }} value={section.name} onChange={(e) => update((prev) => updateSection(prev, prev.activeSection, (s) => ({ ...s, name: e.target.value.slice(0, 24) })), { key: 'section-name' })} aria-label="Section name" />
          {p.sections.length > 1 && <button className="icon-btn" aria-label={`Delete section ${section.name}`} onClick={removeSection}><IconTrash size={18} /></button>}
        </div>
      </section>

      <section className="card" aria-labelledby={`${ids}-vibe`}>
        <div className="card-head">
          <div><h2 id={`${ids}-vibe`}>Vibe</h2><div className="sub">Genre sets the feel and band, mood picks the scale. Press Generate to apply.</div></div>
        </div>
        <span className="label" id={`${ids}-genre`}>Genre</span>
        <div className="chips" role="group" aria-labelledby={`${ids}-genre`}>
          {(Object.keys(GENRES) as GenreId[]).map((g) => (
            <button key={g} className="chip" aria-pressed={p.genre === g} onClick={() => setGenre(g)}><span className="em" aria-hidden>{GENRES[g].emoji}</span>{GENRES[g].label}</button>
          ))}
        </div>
        <span className="label" id={`${ids}-mood`} style={{ marginTop: 14 }}>Mood and scale</span>
        <div className="chips" role="group" aria-labelledby={`${ids}-mood`}>
          {(Object.keys(MOODS) as MoodId[]).map((m) => (
            <button key={m} className="chip" aria-pressed={moodMatches(m)} onClick={() => setMood(m)}>
              {MOODS[m].label}<span className="chip-sub">{MODES[MOODS[m].mode].label.replace(' minor', '')}</span>
            </button>
          ))}
        </div>

        <div className="grid-2" style={{ marginTop: 14 }}>
          <div>
            <span className="label">Complexity</span>
            <Seg value={p.complexity} onChange={(c) => update((prev) => ({ ...prev, complexity: c }))} label="Complexity"
              options={[{ value: 'simple', label: 'Simple' }, { value: 'standard', label: 'Standard' }, { value: 'rich', label: 'Rich' }]} />
          </div>
          <div>
            <span className="label">Length</span>
            <Seg value={p.length} onChange={(l) => update((prev) => ({ ...prev, length: l }))} label="Length"
              options={[{ value: 4, label: '4 chords' }, { value: 8, label: '8 chords' }]} />
          </div>
        </div>

        <button className="btn ghost sm disclosure" style={{ marginTop: 10, marginLeft: -8 }} aria-expanded={showMore} aria-controls={`${ids}-more`} onClick={() => setShowMore((s) => !s)}>
          {showMore ? 'Hide key & custom scale' : `Key & custom scale · ${noteName(p.tonic, flats)} ${MODES[p.mode].label}`}
        </button>
        {showMore && (
          <div className="stack" id={`${ids}-more`} style={{ marginTop: 10 }}>
            <div>
              <span className="label" id={`${ids}-key`}>Key (moves every chord)</span>
              <div className="keys12" role="group" aria-labelledby={`${ids}-key`}>
                {Array.from({ length: 12 }, (_, pc) => (
                  <button key={pc} aria-pressed={p.tonic === pc} onClick={() => transpose((pc - p.tonic + 12) % 12)}>{noteName(pc, flats)}</button>
                ))}
              </div>
            </div>
            <label className="field" htmlFor={`${ids}-mode`}>
              <span className="label">Custom scale</span>
              <select id={`${ids}-mode`} className="select" value={p.mode} onChange={(e) => setMode(e.target.value as ModeId)}>
                {(Object.keys(MODES) as ModeId[]).map((m) => <option key={m} value={m}>{MODES[m].label}</option>)}
              </select>
            </label>
          </div>
        )}
      </section>

      <Sheet open={editing !== null && !!section.chords[editing]} onClose={() => setEditing(null)} label="Edit chord">
        {editing !== null && (
          <ChordEditor chords={section.chords} index={editing} tonic={p.tonic} mode={p.mode} flats={flats} diagram={diagram} onDiagram={setDiagram}
            onChange={(c) => update((prev) => updateSection(prev, prev.activeSection, (s) => ({ ...s, chords: s.chords.map((x, i) => (i === editing ? c : x)) })))}
            onAudition={auditionChord}
            onNavigate={(i) => { setEditing(i); auditionChord(section.chords[i]); }}
            onMove={(d) => { update((prev) => moveChord(prev, editing, editing + d)); setEditing(editing + d); }}
            onDuplicate={() => {
              update((prev) => updateSection(prev, prev.activeSection, (s) => ({ ...s, chords: [...s.chords.slice(0, editing + 1), { ...s.chords[editing], id: uid(), locked: false }, ...s.chords.slice(editing + 1)] })));
              setEditing(editing + 1);
            }}
            onDelete={() => {
              const removed = section.chords[editing];
              update((prev) => updateSection(prev, prev.activeSection, (s) => ({ ...s, chords: s.chords.filter((_, j) => j !== editing) })));
              setEditing(null);
              toast(`Removed ${chordSymbol(removed, flats)}`, { label: 'Undo', run: () => update((prev) => restoreChord(prev, section.id, editing, removed)) });
            }}
            onClose={() => setEditing(null)} />
        )}
      </Sheet>
    </div>
  );
}
