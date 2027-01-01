import { liveArrangement, liveDesk, liveMix } from '../../audio/frozen';
import { thawChanged } from '../../state/freeze';
import { useEffect, useMemo, useState } from 'react';
import { renderArrangement } from '../../audio/arrange';
import { getRecording } from '../../app/recording';
import { tempoOf } from '../../music/tempo';
import { instrumentLabel, isBassInstrument, type InstrumentId } from '../../audio/presets';
import { IconPlay, IconPlus, IconRedo, IconStar, IconStop, IconX } from '../../components/Icons';
import { NumberField } from '../../components/NumberField';
import { selectNotes, setUi, useNoteTrack, useStudio, useUi } from '../../app/studio';
import { useNames } from '../../app/names';
import { audition, useAudition } from '../../app/audition';
import { chordSymbol, MODES, noteName } from '../../music/theory';
import { barTicks, tsLabel, type TimeSignature } from '../../music/timing';
import { ceilBar, floorBar } from '../../music/compose/meter';
import { noteTracks } from '../../state/schema';
import { addBand, LIMITS, newTrack, partNotes, sectionSig, sectionTicks, silentChords, type Project } from '../../state/project';
import { InstrumentOptions } from '../inspector/InstrumentOptions';
import { IdeaPreview } from './IdeaPreview';
import {
  alwaysAdds, applyIdea, bandIsPlaying, bandTwin, basis, describe, isChordIdea, isIdea, loopRange, sectionIndex, selectionRange,
  type ComposeOptions, type ComposeRequest, type Range, type Where, type WriteKind,
} from './ideas';
import { belongs, discard, generate, replaceOne, rewrite, setOptions, setSettings, toggleFavourite, useTable, type Candidate } from './store';
import './compose.css';

const KINDS: { value: WriteKind; label: string }[] = [
  { value: 'chords', label: 'Chords' }, { value: 'melody', label: 'Melody' }, { value: 'harmony', label: 'Harmony' },
  { value: 'bass', label: 'Bass' }, { value: 'accompaniment', label: 'Backing' }, { value: 'variation', label: 'Variation' },
];
const ABOUT: Record<WriteKind, string> = {
  chords: 'A progression in the key of the song. Locked chords stay where they are.',
  melody: 'A single line that rests on the chords and repeats its opening idea.',
  harmony: 'A second voice under or over a melody, in its rhythm.',
  bass: 'A bass line that follows the chords.',
  accompaniment: 'The chords of the section, played as a pattern.',
  variation: 'A change to the selected notes, or a phrase to follow them.',
};

type Choice<T> = { value: T; label: string }[];
const CHOICES = {
  cadence: [{ value: 'closed', label: 'Closed, ends at home' }, { value: 'open', label: 'Open, leads on' }, { value: 'any', label: 'Either' }],
  harmonicRhythm: [{ value: 'slow', label: 'Every two bars' }, { value: 'medium', label: 'Every bar' }, { value: 'fast', label: 'Twice a bar' }],
  complexity: [{ value: 'simple', label: 'Triads' }, { value: 'standard', label: 'As the genre does' }, { value: 'rich', label: 'Sevenths, ninths, borrowed' }],
  density: [{ value: 'sparse', label: 'Few, long' }, { value: 'medium', label: 'Medium' }, { value: 'busy', label: 'Many, short' }],
  contour: [{ value: 'arch', label: 'Up and back' }, { value: 'rise', label: 'Rising' }, { value: 'fall', label: 'Falling' }, { value: 'wave', label: 'Wave' }, { value: 'level', label: 'Level' }],
  spread: [{ value: 'narrow', label: 'Narrow' }, { value: 'comfortable', label: 'Medium' }, { value: 'wide', label: 'Wide' }],
  ending: [{ value: 'closed', label: 'Home note, where it fits' }, { value: 'open', label: 'On another chord note' }],
  side: [{ value: 'below', label: 'Below the melody' }, { value: 'above', label: 'Above the melody' }],
  bass: [{ value: 'held', label: 'Held roots' }, { value: 'pulse', label: 'Repeated roots' }, { value: 'fifths', label: 'Roots and fifths' }, { value: 'walking', label: 'Walking' }],
  comp: [{ value: 'held', label: 'Held chords' }, { value: 'broken', label: 'Broken chords' }, { value: 'updown', label: 'Up and down' }, { value: 'alberti', label: 'Alberti' }, { value: 'offbeat', label: 'Off the beat' }],
  vary: [
    { value: 'rhythm', label: 'Another rhythm' }, { value: 'pitches', label: 'Other pitches, same rhythm' }, { value: 'simplify', label: 'Simpler' }, { value: 'ornament', label: 'Decorated' },
    { value: 'invert', label: 'Upside down' }, { value: 'continue', label: 'Carry the phrase on' }, { value: 'answer', label: 'Answer the phrase' },
  ],
} satisfies { [K in Exclude<keyof ComposeOptions, 'fit'>]: Choice<ComposeOptions[K]> };
type ChoiceKey = keyof typeof CHOICES;
const FIELDS: Record<WriteKind, [ChoiceKey, string][]> = {
  chords: [['cadence', 'Ending'], ['harmonicRhythm', 'Chords change'], ['complexity', 'Richness']],
  melody: [['density', 'Notes'], ['contour', 'Shape'], ['spread', 'Range'], ['ending', 'Ends']],
  harmony: [['side', 'Voice']], bass: [['bass', 'Style']], accompaniment: [['comp', 'Pattern']], variation: [['vary', 'Change']],
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="cmp-row"><span>{label}</span>{children}</label>;
}
function Pick<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly { value: T; label: string; disabled?: boolean }[]; onChange: (v: T) => void }) {
  return <Row label={label}><select className="select" value={value} onChange={(e) => onChange(e.target.value as T)}>{options.map((o) => <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>)}</select></Row>;
}

const barsLabel = (r: Range, ts: TimeSignature) => {
  const bar = barTicks(ts), a = Math.floor(r.start / bar) + 1, b = Math.max(a, Math.ceil(r.end / bar));
  return a === b ? `bar ${a}` : `bars ${a} to ${b}`;
};

/** Play an idea in the song, from its first bar, without putting it in the song. */
async function hear(p: Project, c: Candidate, how: 'replace' | 'add', muteBand: boolean): Promise<{ failed: number } | { reason: string } | null> {
  // Two songs cannot share the transport.
  if (['recording', 'saving'].includes(getRecording().status)) return { reason: 'Stop the recording to hear an idea.' };
  if (!isIdea(c.written)) return null;
  const made = applyIdea(p, c.request, c.written, how, muteBand);
  if ('reason' in made) return made;
  let temp = made.project;
  // An idea on a muted track, or beside a soloed one, would be silent.
  const soloing = temp.tracks.some((t) => t.solo) || Object.values(temp.playback.solo).some(Boolean);
  if (c.request.kind === 'chords') { temp = addBand(temp, 'chords'); temp = { ...temp, playback: { ...temp.playback, mute: { ...temp.playback.mute, chords: false }, solo: { ...temp.playback.solo, chords: soloing } } }; }
  else temp = { ...temp, tracks: temp.tracks.map((t) => (t.id === c.request.trackId ? { ...t, mute: false, solo: soloing } : t)) };
  temp = thawChanged(p, temp);
  const arrangement = liveArrangement(temp);
  const seg = arrangement.segments.find((s) => s.sectionId === c.request.sectionId);
  if (!seg) return null;
  const range = isChordIdea(c.written) && c.request.where === 'section' ? { start: 0, end: seg.length } : isChordIdea(c.written) ? c.request.range : c.written.range;
  const ts = sectionSig(temp, temp.sections[seg.sectionIndex]);
  const from = seg.start + floorBar(range.start, ts), to = Math.min(seg.start + seg.length, seg.start + ceilBar(range.end, ts));
  return audition.start({
    key: c.id, project: temp, from, arrangement: { ...arrangement, total: to },
    options: { bpm: p.bpm, tempo: tempoOf(temp), desk: liveDesk(temp), humanize: p.playback.humanize, metronome: false, countIn: false, loop: null, mix: liveMix(temp) },
  });
}

export function ComposePanel() {
  const { api, project: p, section, toast } = useStudio(), track = useNoteTrack(), { key, flats } = useNames();
  const { settings: s, candidates } = useTable(p.id);
  const noteIds = useUi((u) => u.noteIds);
  const loopRegion = useUi((u) => u.loopRegion);
  const playingId = useAudition((a) => a?.key ?? null);
  const phase = useAudition((a) => a?.phase ?? null);
  const [said, setSaid] = useState('');
  const { kind } = s, o = { ...s.options, complexity: s.colour ?? p.complexity };
  const set = (patch: Partial<typeof s>) => setSettings(p.id, patch);

  // Leaving the panel, or the section, ends the audition. App.tsx ends it when the song changes.
  useEffect(() => () => audition.stop(), [section.id]);

  // ---------- where ----------
  const length = sectionTicks(section, p.timeSig), ts = sectionSig(p, section), bar = barTicks(ts);
  const loop = useMemo(() => {
    const segments = renderArrangement(p).segments.filter((x) => x.sectionId === section.id);
    // A section that repeats is in the song more than once: take the pass the loop is on.
    return loopRange(loopRegion, segments.find((x) => loopRegion && loopRegion.start < x.start + x.length && loopRegion.end > x.start), sectionSig(p, section));
  }, [p, section, loopRegion]);
  const chosen = track ? partNotes(section, track.id).filter((n) => noteIds.has(n.id)) : [];
  const picked = selectionRange(chosen);
  const variation = kind === 'variation';
  const where: Where = variation ? 'selection' : kind === 'chords' && s.where === 'selection' ? 'section' : s.where;
  const bars = s.bars ?? Math.max(1, Math.ceil(length / bar));
  const range: Range | { reason: string } = where === 'section' ? { start: 0, end: kind === 'chords' ? bars * bar : length }
    : where === 'loop' ? loop : picked ?? { reason: variation ? 'Select notes in the piano roll or the score, then choose how to change them.' : 'Select some notes in the piano roll or the score first.' };

  // ---------- which track ----------
  const harmony = kind === 'harmony';
  const making = kind !== 'chords' && !variation && (where !== 'selection' || harmony) && (!track || (harmony ? s.harmonyTo === 'new' : s.newInstrument !== null));
  const other = harmony && s.harmonyTo !== 'same' && s.harmonyTo !== 'new' ? p.tracks.find((t) => t.id === s.harmonyTo && t.id !== track?.id && t.kind !== 'audio') : undefined;
  const wantBass = kind === 'bass';
  const instrument: InstrumentId = s.newInstrument ?? (wantBass ? 'bass' : track && harmony ? track.instrument : 'piano');
  const target = making ? null : other ?? track;
  const melodies = p.tracks.filter((t) => partNotes(section, t.id).length);
  const fit = o.fit && melodies.some((t) => t.id === o.fit) ? o.fit : null;

  let blocked = '';
  if ('reason' in range) blocked = range.reason;
  else if (harmony && !(where === 'selection' ? chosen : track ? partNotes(section, track.id) : []).length) blocked = track ? `${track.name} has no notes in this section to harmonise.` : 'Add a melody first.';
  else if (making && p.tracks.length >= LIMITS.tracks) blocked = `A song holds up to ${LIMITS.tracks} tracks.`;

  const request = (): ComposeRequest | null => {
    if (blocked || 'reason' in range) return null;
    const made = making ? newTrack(instrument, { bass: 'Bass line', harmony: 'Harmony', accompaniment: 'Backing', melody: 'Melody', chords: '', variation: '' }[kind] || undefined) : undefined;
    return { kind, where, sectionId: section.id, trackId: made?.id ?? target?.id ?? '', newTrack: made, sourceId: track?.id ?? '', range, noteIds: chosen.map((n) => n.id), options: { ...o, fit } };
  };
  const write = () => {
    const r = request();
    if (!r) return;
    audition.stop();
    const out = generate(p, r), good = out.filter((c) => isIdea(c.written)).length;
    setSaid(good ? `${good} ${good === 1 ? 'idea' : 'ideas'} written.` : '');
  };

  // ---------- the ideas ----------
  // Chords written for a melody come best fit first. The share of its notes they explain is in the text of each.
  const fitOf = (c: Candidate) => (isIdea(c.written) && isChordIdea(c.written) ? c.written.fit ?? -1 : -1);
  const list = candidates.filter((c) => belongs(c, kind, section.id)).sort((a, b) => fitOf(b) - fitOf(a));
  const howFor = (c: Candidate) => (alwaysAdds(c.request) ? 'add' : s.placing);
  const doubles = bandIsPlaying(p, kind);
  const twin = bandTwin(kind);
  const play = (c: Candidate) => {
    if (playingId === c.id) { audition.stop(); return; }
    hear(p, c, howFor(c), s.muteBand && doubles).then((r) => {
      if (r && 'reason' in r) toast(r.reason);
      else if (r?.failed) toast(`${r.failed} sound file${r.failed > 1 ? 's' : ''} could not load, so some notes are silent. Check your connection.`);
    }, () => toast('Audio could not start on this device.'));
  };
  const apply = (c: Candidate) => {
    const { written } = c;
    if (!isIdea(written)) return;
    audition.stop();
    const now = api.current();
    if (basis(now, c.request) !== c.basis) return;
    const made = applyIdea(now, c.request, written, howFor(c), s.muteBand && doubles);
    if ('reason' in made) { toast(made.reason); return; }
    const done = api.update((prev) => (prev === now ? made.project : prev));
    if (isChordIdea(written)) setUi({ chordId: made.chordId });
    else { setUi({ trackId: c.request.trackId }); selectNotes(made.noteIds); if (c.request.newTrack) set({ newInstrument: null, harmonyTo: harmony ? c.request.trackId : s.harmonyTo }); }
    const name = p.sections[sectionIndex(p, c.request.sectionId)]?.name;
    if (isChordIdea(written) && silentChords(done)) { toast(`Idea ${c.seed} is in ${name}, but no track plays chords.`, { label: 'Play them', run: () => { api.update((q) => addBand(q, 'chords')); } }); return; }
    toast(`Idea ${c.seed} is in ${name}.`, { label: 'Undo', run: () => { if (!api.undoIfLatest(done)) toast('The song has changed since then. Use Undo to step back.'); } });
  };

  const fields = FIELDS[kind];
  return (
    <div className="cmp">
      <div className="cmp-kinds" role="group" aria-label="What to write">
        {KINDS.map((k) => <button key={k.value} type="button" aria-pressed={k.value === kind} onClick={() => { audition.stop(); setSaid(''); set({ kind: k.value }); }}>{k.label}</button>)}
      </div>
      <p className="cmp-about">{ABOUT[kind]}</p>

      <div className="cmp-fields">
        {!variation && <Pick label="Where" value={where} onChange={(v) => set({ where: v })} options={[
          { value: 'section', label: `All of ${section.name}` },
          { value: 'loop', label: 'reason' in loop ? 'Loop range (none here)' : `Loop range, ${barsLabel(loop, ts)}`, disabled: 'reason' in loop && where !== 'loop' },
          ...(kind === 'chords' ? [] : [{ value: 'selection' as const, label: picked ? `Selected notes (${chosen.length})` : 'Selected notes (none)', disabled: !picked && where !== 'selection' }]),
        ]} />}
        {variation && <div className="cmp-row"><span>Notes</span><span className="cmp-fact">{picked && track ? `${chosen.length} selected on ${track.name}, ${barsLabel(picked, ts)}` : 'None selected'}</span></div>}
        {kind === 'chords' && where === 'section' && <Row label="Bars"><NumberField className="cmp-num" label="Bars to write" value={bars} min={1} max={64} onChange={(v) => set({ bars: v })} /></Row>}
        {kind === 'chords' && melodies.length > 0 && <Pick label="Fit to" value={fit ?? ''} onChange={(v) => setOptions(p.id, { fit: v || null })} options={[{ value: '', label: 'No melody' }, ...melodies.map((t) => ({ value: t.id, label: `Notes of ${t.name}` }))]} />}
        {harmony && track && <Pick label="Melody" value={track.id} onChange={(v) => setUi({ trackId: v, noteIds: new Set() })} options={noteTracks(p).map((t) => ({ value: t.id, label: t.name }))} />}
        {harmony && <Pick label="Write on" value={making ? 'new' : other ? other.id : 'same'} onChange={(v) => set({ harmonyTo: v, newInstrument: null })} options={[{ value: 'same', label: 'The same track' }, ...p.tracks.filter((t) => t.id !== track?.id).map((t) => ({ value: t.id, label: t.name })), { value: 'new', label: 'A new track' }]} />}
        {kind !== 'chords' && !variation && !harmony && where !== 'selection' && (
          <Pick label="Write on" value={making ? '' : track?.id ?? ''} onChange={(v) => (v ? (setUi({ trackId: v, noteIds: new Set() }), set({ newInstrument: null })) : set({ newInstrument: wantBass ? 'bass' : 'piano' }))}
            options={[...noteTracks(p).map((t) => ({ value: t.id, label: t.name })), { value: '', label: 'A new track' }]} />
        )}
        {making && (
          <Row label="Instrument"><select className="select" value={instrument} onChange={(e) => set({ newInstrument: e.target.value as InstrumentId })}>
            <InstrumentOptions />
          </select></Row>
        )}
        {fields.map(([key, label]) => {
          const value = o[key] as string, options = CHOICES[key] as Choice<string>;
          return <Pick key={key} label={label} value={value} options={options} onChange={(v) => (key === 'complexity' ? set({ colour: v as ComposeOptions['complexity'] }) : setOptions(p.id, { [key]: v }))} />;
        })}
        {(!variation || o.vary === 'continue' || o.vary === 'answer') && kind !== 'chords' && (alwaysAdds({ kind, trackId: target?.id ?? '', sourceId: track?.id ?? '-' } as ComposeRequest)
          ? <p className="cmp-note">Added beside the melody. The melody stays as it is.</p>
          : !making && (variation || where !== 'selection') && <Pick label={variation ? 'Notes that follow' : 'Notes there'} value={s.placing} onChange={(v) => set({ placing: v })} options={[{ value: 'replace', label: 'Replace them' }, { value: 'add', label: 'Keep them and add' }]} />)}
        {doubles && twin && <label className="cmp-check"><input type="checkbox" checked={s.muteBand} onChange={(e) => set({ muteBand: e.target.checked })} /><span>Mute the band's {twin}, which would play the same role</span></label>}
        {wantBass && target && !isBassInstrument(target.instrument) && target.clef !== 'bass' && <p className="cmp-note">{target.name} is not a bass instrument, so the line is written in its own range.</p>}
        <Row label="Start at idea"><NumberField className="cmp-num" label="Number of the next idea" value={s.next} min={1} max={9999} onChange={(v) => set({ next: v })} /></Row>
      </div>

      <div className="cmp-go">
        <button type="button" className={`btn block ${list.length ? '' : 'primary'}`} disabled={!!blocked} aria-describedby={blocked ? 'cmp-blocked' : undefined} onClick={write}>{list.length ? 'Write more ideas' : 'Write ideas'}</button>
        {blocked && <p id="cmp-blocked" className="cmp-note">{blocked}</p>}
        <p className="sr-only" role="status">{said}</p>
      </div>

      {list.length > 0 && (
        <ol className="cmp-list" aria-label="Ideas">
          {list.map((c) => <IdeaRow key={c.id} c={c} p={p} how={howFor(c)} heard={playingId === c.id ? phase : null} onPlay={() => play(c)} onApply={() => apply(c)} />)}
        </ol>
      )}
      <p className="cmp-foot">Built from music theory rules on this device, in {noteName(key.tonic, flats)} {MODES[key.mode].label.toLowerCase()} and {tsLabel(ts)}. The same number and settings give the same idea. Nothing changes in the song until you choose Apply.</p>
    </div>
  );
}

function IdeaRow({ c, p, how, heard, onPlay, onApply }: { c: Candidate; p: Project; how: 'replace' | 'add'; heard: 'loading' | 'playing' | null; onPlay: () => void; onApply: () => void }) {
  const { flats, spell } = useNames();
  const { written } = c, name = `Idea ${c.seed}`;
  const stale = useMemo(() => basis(p, c.request) !== c.basis, [p, c]);
  if (!isIdea(written)) {
    return (
      <li className="cmp-idea">
        <div className="cmp-head"><strong>{name}</strong><button type="button" className="icon-btn" aria-label={`Remove ${name}`} title="Remove" onClick={() => discard(p.id, c.id)}><IconX size={15} /></button></div>
        <p className="cmp-note">{written.reason}</p>
      </li>
    );
  }
  const facts = isChordIdea(written) ? written.chords.map((x) => chordSymbol(x, flats, spell)).join(', ') : '';
  const target = c.request.newTrack && !p.tracks.some((t) => t.id === c.request.trackId) ? `a new ${instrumentLabel(c.request.newTrack.instrument).toLowerCase()} track` : p.tracks.find((t) => t.id === c.request.trackId)?.name;
  const ts = sectionSig(p, p.sections[sectionIndex(p, c.request.sectionId)]);
  const place = isChordIdea(written) ? barsLabel(c.request.range, ts) : `${target}, ${barsLabel(written.range, ts)}`;
  return (
    <li className="cmp-idea" data-stale={stale} data-heard={!!heard}>
      <div className="cmp-head">
        <strong>{name}</strong><span>{place}</span>
        <button type="button" className="icon-btn" aria-pressed={c.favourite} aria-label={`Keep ${name}`} title={c.favourite ? 'Kept when you write more. Choose again to let it go' : 'Keep when writing more'} onClick={() => toggleFavourite(p.id, c.id)}><IconStar size={15} filled={c.favourite} /></button>
        <button type="button" className="icon-btn" aria-label={`Write another in place of ${name}`} title="Write another in its place" onClick={() => { if (heard) audition.stop(); replaceOne(p, c.id); }}><IconRedo size={15} /></button>
      </div>
      <IdeaPreview request={c.request} idea={written} placing={how} />
      <p className="cmp-facts">{facts && <span className="sr-only">{facts}. </span>}{describe(p, c.request, written, flats)}</p>
      {stale && <p className="cmp-stale">The song has changed since this was written.</p>}
      <div className="cmp-acts">
        <button type="button" className="btn" disabled={stale} aria-pressed={!!heard} aria-label={`${heard ? 'Stop' : 'Listen to'} ${name}`} onClick={onPlay}>{heard ? <IconStop size={13} /> : <IconPlay size={13} />}{heard === 'loading' ? 'Loading' : heard ? 'Stop' : 'Listen'}</button>
        {stale ? <button type="button" className="btn" onClick={() => rewrite(p, c.id)}>Write it again</button> : <button type="button" className="btn" aria-label={`Apply ${name}`} onClick={onApply}><IconPlus size={13} />Apply</button>}
      </div>
    </li>
  );
}
