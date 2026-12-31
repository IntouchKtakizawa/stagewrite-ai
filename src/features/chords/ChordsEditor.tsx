import { useId, useState, useSyncExternalStore, type FormEvent } from 'react';
import { setUi, useStudio, useUi } from '../../app/studio';
import { keyNow, runCommand, useCommands, withKey } from '../../app/commands';
import { IconCompose, IconCopy, IconLock, IconMore, IconPlus, IconTrash, IconUnlock } from '../../components/Icons';
import { MenuButton, type MenuItem } from '../../components/Menu';
import { GENRES, MOODS, parseChordList, uid, type Chord, type GenreId, type MoodId, type Quality } from '../../music/theory';
import { writeChords } from '../../music/compose/harmony';
import { pick } from '../../music/compose/random';
import { barQuarters, barTicks } from '../../music/timing';
import { addBand, LIMITS, sectionSig, sectionTicks, silentChords, updateSection, withChords, type Project } from '../../state/project';
import { setGenre, setMood } from '../inspector/song';
import { useSectionActions } from '../arrange/useSectionActions';
import { colourOf, setSettings } from '../compose/store';
import { ChordEditor, ChordPicker, ChordShapes, ChordSuggestions } from './ChordEditor';
import { ChordLane } from './ChordLane';
import { CANNOT_READ, insertAfter, setChordAt, split, splitLengths } from './edit';
import './chords.css';

// Copied chords outlive the editor, so they can be pasted into another section or song.
let clip: Chord[] = [];
const clipListeners = new Set<() => void>();
const setClip = (chords: Chord[]) => { clip = chords; clipListeners.forEach((l) => l()); };
const useClip = () => useSyncExternalStore((l) => { clipListeners.add(l); return () => { clipListeners.delete(l); }; }, () => clip);

export function ChordsEditor() {
  const { api, project: p, section, toast, auditionChord } = useStudio();
  const chordId = useUi((s) => s.chordId);
  const copied = useClip();
  const sections = useSectionActions();
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const id = useId();
  const { chords } = section, index = chords.findIndex((c) => c.id === chordId), chord = chords[index] ?? null;
  const ts = sectionSig(p, section), bar = barQuarters(ts);

  /** Change the chords of this section in the newest version of the song. */
  const edit = (fn: (chords: Chord[]) => Chord[], key?: string) => api.update((now) => {
    const i = now.sections.findIndex((s) => s.id === section.id);
    if (i < 0) return now;
    const was = now.sections[i].chords, next = fn(was);
    return next === was ? now : withChords(now, updateSection(now, i, (s) => ({ ...s, chords: next })));
  }, { key });
  /** With `quiet` nothing is selected, so that the next one goes after it and the cards stay where they are. */
  const add = (made: Omit<Chord, 'id'>[], after: string | null, quiet = false) => {
    if (chords.length + made.length > LIMITS.chordsPerSection) { toast(`A section holds up to ${LIMITS.chordsPerSection} chords.`); return false; }
    const fresh = made.map((c) => ({ ...c, id: uid() }));
    edit((l) => insertAfter(l, after, fresh));
    if (!quiet) setUi({ chordId: fresh[fresh.length - 1].id });
    return true;
  };
  const addTyped = (e: FormEvent) => {
    e.preventDefault();
    if (!typed.trim()) { setError(`Type one or more chords. ${CANNOT_READ}`); return; }
    const { chords: read, bad } = parseChordList(typed);
    if (bad.length) { setError(`${bad.map((b) => `"${b}"`).join(' and ')} ${bad.length > 1 ? 'are not chord names' : 'is not a chord name'}. ${CANNOT_READ}`); return; }
    if (add(read.map((c) => ({ ...c, beats: bar })), chord?.id ?? null, !chord)) { setTyped(''); setError(''); if (read.length === 1) auditionChord({ ...read[0], id: '', beats: bar }); }
  };
  const remove = (gone: string) => {
    const at = chords.findIndex((c) => c.id === gone);
    if (at < 0) return;
    const done = edit((l) => l.filter((c) => c.id !== gone));
    setUi({ chordId: (chords[at + 1] ?? chords[at - 1])?.id ?? null });
    toast('Chord removed', { label: 'Undo', run: () => { if (!api.undoIfLatest(done)) toast('The song has changed since then. Use Undo to step back.'); } });
  };
  const copy = () => { setClip(chord ? [chord] : chords); toast(chord ? 'Chord copied' : `${chords.length} chords copied`); };
  const paste = () => add(clip.map(({ id: _id, locked: _locked, ...c }) => c), chord?.id ?? null);
  const duplicate = () => { if (chord) { const { id: _id, locked: _locked, ...c } = chord; add([c], chord.id); } };
  const cut = chord && splitLengths(chord.beats, ts);
  const divide = () => { if (chord) edit((l) => split(l, chord.id, uid(), ts)); };
  const lock = () => { if (chord) edit((l) => setChordAt(l, chord.id, { locked: !chord.locked })); };
  const ideas = () => { setSettings(p.id, { kind: 'chords' }); runCommand('song.compose'); };
  const locked = chords.filter((c) => c.locked).length;

  /** A new key, mood, genre and progression in one step. Locked chords stay, as everywhere. */
  const surprise = () => {
    const genre = pick(Object.keys(GENRES) as GenreId[], Math.random), mood = pick(Object.keys(MOODS) as MoodId[], Math.random), tonic = Math.floor(Math.random() * 12), seed = Math.floor(Math.random() * 1e6);
    const done = api.update((now): Project => {
      const i = now.sections.findIndex((s) => s.id === section.id);
      if (i < 0) return now;
      const q = { ...setMood(setGenre(now, genre), mood), tonic, sections: now.sections.map((x, k) => { const { key: _own, ...rest } = x; return k === i ? rest : x; }) }, s = q.sections[i], sig = sectionSig(q, s), bars = Math.max(1, Math.ceil(sectionTicks(s, q.timeSig) / barTicks(sig)));
      const made = writeChords(s.chords, { tonic, mode: q.mode, ts: sig, genre, complexity: colourOf(q), cadence: 'any', rhythm: 'medium', range: { start: 0, end: Infinity }, until: bars * barTicks(sig), seed });
      return withChords(now, updateSection(q, i, (x) => ({ ...x, bars, chords: made.chords.map((c): Chord => (c.id ? (c as Chord) : { ...c, id: uid() })) })));
    });
    setUi({ chordId: null });
    toast(`${GENRES[genre].label}, ${MOODS[mood].label.toLowerCase()}. Notes already written were not moved.`, { label: 'Undo', run: () => { if (!api.undoIfLatest(done)) toast('The song has changed since then. Use Undo to step back.'); } });
  };

  const noCut = chord && !cut ? 'This chord is too short to split' : '';
  const more: MenuItem[] = [
    { id: 'dup', label: 'Duplicate chord', hint: keyNow('edit.duplicate', 'Mod+D'), disabled: !chord, run: duplicate },
    { id: 'split', label: 'Split chord', hint: noCut || keyNow('chord.split', 'Shift+S'), disabled: !cut, run: divide },
    { id: 'paste', label: chord ? 'Paste after' : 'Paste at the end', hint: copied.length ? keyNow('edit.paste', 'Mod+V') : 'Nothing copied', disabled: !copied.length, run: paste },
    { id: 'lockall', label: 'Lock all chords', rule: true, disabled: !chords.length || locked === chords.length, run: () => edit((l) => l.map((c) => ({ ...c, locked: true }))) },
    { id: 'unlock', label: 'Unlock all chords', disabled: !locked, run: () => edit((l) => l.map((c) => ({ ...c, locked: false }))) },
    { id: 'surprise', label: 'New key, mood and progression', hint: locked ? `Keeps ${locked} locked` : undefined, rule: true, run: surprise },
  ];
  useCommands([
    { id: 'edit.cut', label: 'Cut chord', menu: 'Edit', group: 'clipboard', keys: ['Mod+X'], enabled: !!chord, run: () => { if (chord) { setClip([chord]); remove(chord.id); } } },
    { id: 'edit.copy', label: chord ? 'Copy chord' : 'Copy all chords', menu: 'Edit', group: 'clipboard', keys: ['Mod+C'], enabled: chords.length > 0, run: copy },
    { id: 'edit.paste', label: 'Paste chords', menu: 'Edit', group: 'clipboard', keys: ['Mod+V'], enabled: copied.length > 0, run: paste },
    { id: 'edit.duplicate', label: 'Duplicate chord', menu: 'Edit', group: 'clipboard', keys: ['Mod+D'], enabled: !!chord, run: duplicate },
    { id: 'edit.delete', label: 'Delete chord', menu: 'Edit', group: 'clipboard', keys: ['Backspace', 'Delete'], enabled: !!chord, run: () => { if (chord) remove(chord.id); } },
    { id: 'edit.selectNone', label: 'Select none', menu: 'Edit', group: 'select', keys: ['Escape'], enabled: !!chord, run: () => setUi({ chordId: null }) },
    { id: 'chord.split', label: 'Split chord', menu: 'Song', group: 'chord', keys: ['Shift+S'], enabled: !!cut, run: divide },
    { id: 'chord.lock', label: chord?.locked ? 'Unlock chord' : 'Lock chord', menu: 'Song', group: 'chord', keys: ['Alt+K'], enabled: !!chord, run: lock },
    { id: 'chord.ideas', label: 'Write chord ideas…', menu: 'Song', group: 'chord', keys: ['Alt+G'], run: ideas },
    { id: 'chord.surprise', label: 'New key, mood and progression', menu: 'Song', group: 'chord', run: surprise },
  ]);

  const choose = (c: { root: number; quality: Quality }, how: 'replace' | 'add') => {
    if (how === 'replace' && chord) edit((l) => setChordAt(l, chord.id, { root: c.root, quality: c.quality, bass: undefined }));
    else add([{ root: c.root, quality: c.quality, beats: chord?.beats ?? chords.at(-1)?.beats ?? bar }], chord?.id ?? null, !chord);
    auditionChord({ ...c, id: '', beats: 1 });
  };

  return (
    <div className="ch">
      <div className="ch-bar">
        {p.sections.length > 1 && (
          <select className="select ch-section" aria-label="Section to edit" value={p.activeSection} onChange={(e) => { sections.select(Number(e.target.value)); setUi({ chordId: null }); }}>
            {p.sections.map((s, i) => <option key={s.id} value={i}>{s.name}</option>)}
          </select>
        )}
        <form onSubmit={addTyped} noValidate>
          <input className="input" aria-label="Add chords" placeholder="Am7 F C/E G" value={typed} spellCheck={false} autoCapitalize="off" autoComplete="off" aria-invalid={!!error} aria-describedby={error ? `${id}-e` : undefined} onChange={(e) => { setTyped(e.target.value); setError(''); }} />
          <button type="submit" className="btn" title={chord ? 'Add after the selected chord' : 'Add at the end'}><IconPlus size={14} />Add</button>
        </form>
        <span className="ch-rule" />
        <button type="button" className="icon-btn" aria-label={chord?.locked ? 'Unlock chord' : 'Lock chord'} aria-pressed={!!chord?.locked} disabled={!chord} title={chord ? withKey('Locked chords stay when new ones are written', 'chord.lock', 'Alt+K') : 'Select a chord to lock it'} onClick={lock}>{chord?.locked ? <IconLock size={16} /> : <IconUnlock size={16} />}</button>
        <button type="button" className="icon-btn" aria-label={chord ? 'Copy chord' : 'Copy all chords'} disabled={!chords.length} title={withKey(chord ? 'Copy chord' : 'Copy all chords', 'edit.copy', 'Mod+C')} onClick={copy}><IconCopy size={16} /></button>
        <button type="button" className="icon-btn" aria-label="Delete chord" disabled={!chord} title={chord ? withKey('Delete chord', 'edit.delete', 'Backspace') : 'Select a chord to delete it'} onClick={() => chord && remove(chord.id)}><IconTrash size={16} /></button>
        <MenuButton label="More chord actions" items={more}><IconMore size={16} /></MenuButton>
        <button type="button" className="btn ch-ideas" title={withKey('Write chords from music theory rules', 'chord.ideas', 'Alt+G')} onClick={ideas}><IconCompose size={14} />Chord ideas…</button>
      </div>
      {error && <p className="ch-error" id={`${id}-e`} role="alert">{error}</p>}
      {section.chords.length > 0 && silentChords(p) && <p className="ch-silent"><span>No track plays these chords.</span><button type="button" className="btn" onClick={() => { api.update((q) => addBand(q, 'chords')); setUi({ trackId: 'chords' }); }}>Play them</button></p>}
      {chords.length ? <ChordLane selected={chord?.id ?? null} onEdit={edit} onRemove={remove} />
        : <p className="ch-empty">{section.name} has no chords. Type some above, choose one below, or get ideas.</p>}
      <div className="ch-detail" data-alone={chord ? undefined : true}>
        {chord && <ChordEditor key={chord.id} chord={chord} index={index} onChange={(patch) => edit((l) => setChordAt(l, chord.id, patch))} />}
        <ChordPicker chord={chord} onPick={choose} />
        {chord && <ChordSuggestions key={`s-${chord.id}`} index={index} onReplace={(c) => { edit((l) => setChordAt(l, chord.id, { root: c.root, quality: c.quality, bass: c.bass })); auditionChord(c); }} />}
        {chord && <ChordShapes key={`d-${chord.id}`} chord={chord} />}
      </div>
    </div>
  );
}
