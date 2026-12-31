import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { setUi, showEditor, useShows, useStudio, useUi, type InspectorTab } from '../../app/studio';
import { trackSound } from '../band/channels';
import { useSelectedChannel } from '../band/useChannelActions';
import { IconChevron, IconCopy } from '../../components/Icons';
import { NumberField } from '../../components/NumberField';
import { prettySymbol, Seg } from '../../components/ui';
import { BASS_STYLES, COMP_STYLES, INSTRUMENTS, type BassStyle, type ChordInstrument, type CompStyle, type InstrumentId } from '../../audio/presets';
import { BPM_MAX, BPM_MIN, clampBpm, GENRES, MODES, MOODS, noteName, prefersFlats, type GenreId, type ModeId, type MoodId } from '../../music/theory';
import { clampVel, MIN_NOTE_TICKS, moveNotes, type NoteEvent } from '../../music/notes';
import { barTicks, gridTicks } from '../../music/timing';
import { bandName, channelCount, channelOrder, channelVolume, hasBand, LIMITS, partNotes, sectionSig, sectionTicks, setLook, setPart, setSectionBars, setSectionRepeat, transposeSong, updatePlayback, updateTrack, type BandChannel, type PlaybackSettings, type Project, type Track } from '../../state/project';
import { renameSection } from '../lyrics/lyrics';
import { setFader } from '../../state/stacks';
import { SectionKeyFields, SectionMetre, SongMetre } from '../arrange/Metre';
import { useSectionActions } from '../arrange/useSectionActions';
import { DB_FLOOR, dbText, dbToGain, gainToDb, panText } from '../band/taper';
import { pitchName } from '../pianoroll/names';
import { ComposePanel } from '../compose/ComposePanel';
import { EffectPanel } from '../mixer/EffectPanel';
import { useOpenInsert } from '../mixer/inserts';
import { ProjectNotes } from '../projects/ProjectNotes';
import { showLine, useAutomation } from '../mixer/useAutomation';
import { FinishRow, SoundKnobs } from './SimpleGroups';
import { InstrumentOptions } from './InstrumentOptions';
import { formatLength, formatPlace, nearestShift, parseLength, parsePitch, parsePlace, setGenre, setMode, setMood, transposeSection, transposeTrack } from './song';
import { useScrub } from './useScrub';
import './inspector.css';

export function Inspector() {
  const tab = useUi((s) => s.inspector);
  const base = useId();
  // Below Studio an effect has no controls of its own. It stays chosen, and shows again with its level.
  const open = useOpenInsert(), effect = useShows('studio') ? open : null;
  const tabs: { id: InspectorTab; label: string }[] = [{ id: 'details', label: 'Details' }, { id: 'compose', label: 'Compose' }];
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const to = tab === 'details' ? 'compose' : 'details';
    setUi({ inspector: to });
    document.getElementById(`${base}-${to}`)?.focus();
  };
  if (effect) return <EffectPanel key={effect.insert.id} place={effect} />;
  return (
    <div className="insp">
      <div className="insp-tabs" role="tablist" aria-label="Inspector" data-owns-arrows onKeyDown={onKey}>
        {tabs.map((t) => <button key={t.id} id={`${base}-${t.id}`} type="button" role="tab" aria-selected={t.id === tab} aria-controls={`${base}-panel`} tabIndex={t.id === tab ? 0 : -1} onClick={() => setUi({ inspector: t.id })}>{t.label}</button>)}
      </div>
      <div id={`${base}-panel`} role="tabpanel" aria-labelledby={`${base}-${tab}`}>{tab === 'compose' ? <ComposePanel /> : <Details />}</div>
    </div>
  );
}

function Details() {
  const { project: p, section, track } = useStudio(), id = useSelectedChannel();
  const noteIds = useUi((s) => s.noteIds), simple = !useShows('studio');
  const notes = track ? partNotes(section, track.id).filter((n) => noteIds.has(n.id)) : [];
  return (
    <>
      {notes.length > 0 && track && <NoteGroup key={`${section.id}-${track.id}`} notes={notes} track={track} />}
      <SectionGroup key={section.id} />
      {hasBand(p, id) ? <BandGroup key={id} id={id} /> : track ? <TrackGroup key={track.id} track={track} /> : <Group title="Track"><p className="insp-note">{p.band.length ? 'Choose a track to see its settings.' : 'This song has no tracks yet. Add one in the arrangement.'}</p></Group>}
      {simple && id && <Group title="Sound"><SoundKnobs /></Group>}
      <SongGroup />
      <Group title="Project notes"><ProjectNotes /></Group>
    </>
  );
}

const closed = new Set<string>();
/** A titled part of the inspector that folds away. What is folded is remembered while the app is open. */
function Group({ title, about, children }: { title: string; about?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(() => !closed.has(title));
  const id = useId();
  return (
    <section className="insp-group" aria-labelledby={id}>
      <h2 id={id}><button type="button" aria-expanded={open} onClick={() => { if (open) closed.add(title); else closed.delete(title); setOpen(!open); }}><IconChevron size={13} /><span>{title}</span>{about && <span className="insp-about">{about}</span>}</button></h2>
      {open && <div className="insp-body">{children}</div>}
    </section>
  );
}
const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="insp-row"><span aria-hidden>{label}</span><div>{children}</div></div>;

/** Text that is written to the song as it is typed, one undo step for a burst of typing. */
function TextField({ label, value, max, late, onChange }: { label: string; value: string; max: number; /** Only once it is finished, where half a name would mean something else. */ late?: boolean; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  /** What it was about when typing began: a click elsewhere may choose another section before the field is left. */
  const begun = useRef({ value, onChange });
  return (
    <input className="input" aria-label={label} value={draft ?? value} maxLength={max} autoComplete="off" spellCheck={false}
      onFocus={() => { begun.current = { value, onChange }; setDraft(value); }} onChange={(e) => { setDraft(e.target.value); if (!late && e.target.value.trim()) onChange(e.target.value); }}
      onBlur={() => { if (late && draft?.trim() && draft !== begun.current.value) begun.current.onChange(draft); setDraft(null); }} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur(); }} />
  );
}

function Shift({ label, disabled, onShift }: { label: string; disabled?: string; onShift: (semis: number) => void }) {
  const step = (semis: number, text: string, name: string) => <button type="button" className="btn" disabled={!!disabled} aria-label={`${label} ${name}`} title={disabled || `${label} ${name}`} onClick={() => onShift(semis)}>{text}</button>;
  return <div className="insp-shift">{step(-12, '−12', 'down an octave')}{step(-1, '−1', 'down a semitone')}{step(1, '+1', 'up a semitone')}{step(12, '+12', 'up an octave')}</div>;
}

// ---------- notes ----------

function NoteGroup({ notes, track }: { notes: NoteEvent[]; track: Track }) {
  const { api, project: p, section, flats } = useStudio();
  const grid = useUi((s) => s.grid);
  const scrub = useScrub(api);
  const ts = sectionSig(p, section), one = notes.length === 1;
  const ids = new Set(notes.map((n) => n.id));
  const span = (get: (n: NoteEvent) => number): [number, number] => { const v = notes.map(get); return [Math.min(...v), Math.max(...v)]; };
  const pitch = span((n) => n.pitch), start = span((n) => n.start), dur = span((n) => n.dur), vel = span((n) => n.vel);
  const show = ([lo, hi]: [number, number], format: (v: number) => string) => (v: number) => (lo === hi ? format(v) : `${format(v)} to ${format(v + hi - lo)}`);

  /** Rewrite the chosen notes in the newest song. `part` is where they are now, so a delta is never applied twice. */
  const edit = (gesture: string, fn: (part: NoteEvent[], chosen: NoteEvent[]) => NoteEvent[]) => scrub(`note-${track.id}-${gesture}`, (now) => {
    const i = now.sections.findIndex((s) => s.id === section.id);
    if (i < 0) return now;
    const part = partNotes(now.sections[i], track.id), chosen = part.filter((n) => ids.has(n.id));
    return chosen.length ? setPart(now, i, track.id, fn(part, chosen)) : now;
  });
  const low = (list: NoteEvent[], get: (n: NoteEvent) => number) => Math.min(...list.map(get));
  const each = (part: NoteEvent[], fn: (n: NoteEvent) => NoteEvent) => part.map((n) => (ids.has(n.id) ? fn(n) : n));
  const room = Math.max(sectionTicks(section, p.timeSig), barTicks(ts));

  return (
    <Group title={one ? 'Note' : `${notes.length} notes`} about={track.name}>
      <Row label="Pitch"><NumberField label="Pitch" value={pitch[0]} min={0} max={127 - (pitch[1] - pitch[0])} format={show(pitch, (v) => pitchName(v, flats))} parse={parsePitch}
        onChange={(v, g) => edit(g, (part, chosen) => moveNotes(part, ids, 0, v - low(chosen, (n) => n.pitch)))} /></Row>
      <Row label="Start"><NumberField label="Start" value={start[0]} min={0} max={Math.max(start[0], room - (start[1] - start[0]) - 1)} coarse={gridTicks(grid)} format={show(start, (v) => formatPlace(v, ts))} parse={(t) => parsePlace(t, ts)}
        onChange={(v, g) => edit(g, (part, chosen) => moveNotes(part, ids, v - low(chosen, (n) => n.start), 0))} /></Row>
      <Row label="Length">
        <NumberField label="Length" value={dur[0]} min={MIN_NOTE_TICKS} max={LIMITS.bars * barTicks(ts)} coarse={gridTicks(grid)} format={show(dur, formatLength)} parse={parseLength}
          onChange={(v, g) => edit(g, (part, chosen) => { const by = v - low(chosen, (n) => n.dur); return each(part, (n) => ({ ...n, dur: n.dur + by })); })} />
        {dur[0] !== dur[1] && <Even label="length" text={formatLength(notes[0].dur)} onClick={() => edit('even-length', (part, chosen) => each(part, (n) => ({ ...n, dur: chosen[0].dur })))} />}
      </Row>
      <Row label="Velocity">
        <NumberField label="Velocity" value={vel[0]} min={1} max={127 - (vel[1] - vel[0])} format={show(vel, String)}
          onChange={(v, g) => edit(g, (part, chosen) => { const by = v - low(chosen, (n) => n.vel); return each(part, (n) => ({ ...n, vel: clampVel(n.vel + by) })); })} />
        {vel[0] !== vel[1] && <Even label="velocity" text={String(notes[0].vel)} onClick={() => edit('even-velocity', (part, chosen) => each(part, (n) => ({ ...n, vel: chosen[0].vel })))} />}
      </Row>
      {!one && <p className="insp-note">Ranges run from the lowest value to the highest. A change moves all the notes by the same amount.</p>}
    </Group>
  );
}
const Even = ({ label, text, onClick }: { label: string; text: string; onClick: () => void }) => <button type="button" className="btn insp-even" title={`Give every note the ${label} of the first one, ${text}`} aria-label={`Make every ${label} ${text}`} onClick={onClick}>All {text}</button>;

// ---------- section ----------

function SectionGroup() {
  const studio = useShows('studio');
  const { api, project: p, section } = useStudio();
  const act = useSectionActions(), scrub = useScrub(api);
  const i = p.sections.findIndex((s) => s.id === section.id), bar = barTicks(sectionSig(p, section));
  const bars = Math.ceil(sectionTicks(section, p.timeSig) / bar), filled = Math.ceil(sectionTicks({ ...section, bars: 1 }, p.timeSig) / bar);
  const at = (now: Project) => now.sections.findIndex((s) => s.id === section.id);
  const empty = !section.chords.length && !Object.values(section.notes).some((n) => n.length);
  return (
    <Group title="Section" about={`${i + 1} of ${p.sections.length}`}>
      <Row label="Name"><TextField label="Name of this section" value={section.name} max={LIMITS.sectionName} late onChange={(v) => api.update((now) => renameSection(now, at(now), v))} /></Row>
      <Row label="Bars"><NumberField label="Bars" value={bars} min={filled} max={LIMITS.bars} onChange={(v, g) => scrub(`${section.id}-${g}`, (now) => setSectionBars(now, at(now), v))} />
        {filled > 1 && <span className="insp-unit">{filled === bars ? 'filled by its music' : `${filled} have music`}</span>}</Row>
      <Row label="Repeats"><NumberField label="Repeats" value={section.repeat} min={1} max={LIMITS.repeat} format={(v) => (v === 1 ? 'Plays once' : `${v} times`)} onChange={(v, g) => scrub(`${section.id}-${g}`, (now) => setSectionRepeat(now, at(now), v))} /></Row>
      {(studio || section.timeSig) && <SectionMetre index={i} row={Row} />}
      {(studio || section.key) && <SectionKeyFields index={i} row={Row} />}
      {studio && <Row label="Transpose"><Shift label="Move this section" disabled={empty ? 'This section is empty' : ''} onShift={(semis) => api.update((now) => transposeSection(now, at(now), semis))} /></Row>}
      <div className="insp-acts">
        <button type="button" className="btn" disabled={i === 0} title={i === 0 ? 'This is the first section' : 'Move the section earlier'} onClick={() => act.move(i, i - 1)}>Earlier</button>
        <button type="button" className="btn" disabled={i === p.sections.length - 1} title={i === p.sections.length - 1 ? 'This is the last section' : 'Move the section later'} onClick={() => act.move(i, i + 1)}>Later</button>
        <button type="button" className="btn" disabled={act.full} title={act.full ? `A song holds up to ${LIMITS.sections} sections` : 'Copy the section, with its chords and notes'} onClick={() => act.duplicate(i)}><IconCopy size={13} />Copy</button>
      </div>
    </Group>
  );
}

// ---------- track ----------

const placeOf = (p: Project, id: string) => `${channelOrder(p).indexOf(id) + 1} of ${channelCount(p)}`;

function VolumeRow({ id }: { id: string }) {
  const { api, project: p } = useStudio(), scrub = useScrub(api), line = useAutomation(id, 'volume'), gain = channelVolume(p, id);
  return (
    <Row label="Volume">{line.automated ? <button type="button" className="btn" title="A line of automation moves this. Show the line on the timeline." onClick={() => showLine(p.id, id, 'volume')}>{dbText(line.value ?? gain)}, automated</button>
      : <NumberField label="Volume" value={Math.max(DB_FLOOR, Math.round(gainToDb(gain) * 10) / 10)} min={DB_FLOOR} max={0} step={0.1} coarse={0.5} format={(v) => dbText(dbToGain(v))} parse={(s) => (/^silent$/i.test(s.trim()) ? DB_FLOOR : Number.isNaN(parseFloat(s.replace('−', '-'))) ? null : parseFloat(s.replace('−', '-')))} onChange={(v, g) => scrub(`${id}-${g}`, (now) => setFader(now, [id], id, dbToGain(v)))} />}</Row>
  );
}

/** A track that is played from the chords or the beat. */
function BandGroup({ id }: { id: BandChannel }) {
  const { api, project: p } = useStudio(), pb = p.playback;
  const set = (patch: Partial<PlaybackSettings>) => api.update((now) => updatePlayback(now, patch));
  return (
    <Group title="Track" about={placeOf(p, id)}>
      <Row label="Name"><TextField label="Name of this track" value={bandName(p, id)} max={LIMITS.trackName} onChange={(v) => api.update((now) => setLook(now, id, { name: v }), { key: `track-name-${id}` })} /></Row>
      {id === 'chords' && <>
        <Row label="Instrument"><select className="select" aria-label="Instrument" value={pb.instrument} onChange={(e) => set({ instrument: e.target.value as ChordInstrument })}>{(Object.keys(INSTRUMENTS) as ChordInstrument[]).map((i) => <option key={i} value={i}>{INSTRUMENTS[i].label}</option>)}</select></Row>
        <Row label="Rhythm"><select className="select" aria-label="Rhythm" value={pb.comp} onChange={(e) => set({ comp: e.target.value as CompStyle })}>{COMP_STYLES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></Row>
      </>}
      {id === 'bass' && <Row label="Line"><select className="select" aria-label="Line" value={pb.bass} onChange={(e) => set({ bass: e.target.value as BassStyle })}>{BASS_STYLES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select></Row>}
      {id === 'drums' && <Row label="Beat"><button type="button" className="btn" onClick={() => showEditor('drums')}>Edit the beat</button></Row>}
      <VolumeRow id={id} />
    </Group>
  );
}

function TrackGroup({ track: t }: { track: Track }) {
  const { api, project: p } = useStudio();
  const scrub = useScrub(api);
  const studio = useShows('studio'), pan = useAutomation(t.id, 'pan');
  const set = (g: string, patch: Partial<Track>) => scrub(`${t.id}-${g}`, (now) => updateTrack(now, t.id, patch));
  const empty = !p.sections.some((s) => partNotes(s, t.id).length), audio = t.kind === 'audio';
  return (
    <Group title="Track" about={placeOf(p, t.id)}>
      <Row label="Name"><TextField label="Name of this track" value={t.name} max={LIMITS.trackName} onChange={(v) => api.update((now) => updateTrack(now, t.id, { name: v }), { key: `track-name-${t.id}` })} /></Row>
      {t.kind === 'instrument' && <Row label="Instrument"><select className="select" aria-label="Instrument" value={t.patch ? '' : t.instrument} onChange={(e) => api.update((now) => updateTrack(now, t.id, { instrument: e.target.value as InstrumentId, patch: null }))}>{t.patch && <option value="" disabled>{t.patch.name}</option>}<InstrumentOptions /></select></Row>}
      {!audio && <Row label={t.kind === 'drum' ? 'Kit' : ''}><button type="button" className="btn" onClick={() => setUi({ browser: 'instruments' })}>{t.kind === 'drum' ? trackSound(t) : 'Browse instruments'}</button></Row>}
      <VolumeRow id={t.id} />
      <Row label="Pan">{pan.automated ? <button type="button" className="btn" title="A line of automation moves this. Show the line on the timeline." onClick={() => showLine(p.id, t.id, 'pan')}>{panText((pan.value ?? 0.5) * 2 - 1)}, automated</button>
        : <NumberField label="Pan" value={Math.round(t.pan * 50)} min={-50} max={50} format={(v) => panText(v / 50)} parse={parsePan} onChange={(v, g) => set(g, { pan: v / 50 })} />}</Row>
      {studio && t.kind === 'instrument' && <><Row label="Clef"><Seg label="Clef" value={t.clef} options={[{ value: 'treble', label: 'Treble' }, { value: 'bass', label: 'Bass' }]} onChange={(clef) => api.update((now) => updateTrack(now, t.id, { clef }))} /></Row>
      <Row label="Transpose"><Shift label="Move this track" disabled={empty ? 'This track has no notes' : ''} onShift={(semis) => api.update((now) => transposeTrack(now, t.id, semis))} /></Row></>}
    </Group>
  );
}
/** "20 left", "L20", "-20" or "centre". */
function parsePan(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (/^c(entre|enter)?$/.test(t)) return 0;
  const n = parseFloat(t.replace(/[^\d.-]/g, ''));
  return Number.isNaN(n) ? null : /l/.test(t) ? -Math.abs(n) : n;
}

// ---------- song ----------

function SongGroup() {
  const { api, project: p, flats, toast } = useStudio();
  const scrub = useScrub(api);
  const [asked, setAsked] = useState<{ tonic: number; song: string } | null>(null);
  const holdsMusic = p.sections.some((s) => s.chords.length || Object.values(s.notes).some((n) => n.length));
  const to = asked && asked.song === p.id && asked.tonic !== p.tonic ? asked.tonic : null;
  // Each key by its own usual name (E flat major, not D sharp), unless Settings asks for one spelling throughout.
  const forced = flats !== prefersFlats(p.tonic, p.mode);
  const key = (pc: number) => prettySymbol(noteName(pc, forced ? flats : prefersFlats(pc, p.mode)));
  const shift = to === null ? 0 : nearestShift(p.tonic, to);
  const pickKey = (tonic: number) => { if (holdsMusic) setAsked({ tonic, song: p.id }); else api.update((now) => ({ ...now, tonic })); };
  const genre = (g: GenreId) => {
    const was = api.current(), now = api.update((q) => setGenre(q, g));
    if (now.playback === was.playback) toast('Genre changed. The band keeps the sound you set.');
  };
  return (
    <Group title="Song">
      <Row label="Key"><select className="select" aria-label="Key" value={to ?? p.tonic} onChange={(e) => pickKey(Number(e.target.value))}>{Array.from({ length: 12 }, (_, pc) => <option key={pc} value={pc}>{key(pc)}</option>)}</select></Row>
      {to !== null && (
        <div className="insp-ask" role="group" aria-label={`Change key to ${key(to)}`}>
          <p>Change the key from {key(p.tonic)} to {key(to)}. What should happen to the music?</p>
          <button type="button" className="btn primary" autoFocus onClick={() => { api.update((now) => transposeSong(now, shift)); setAsked(null); }}>Move it {shift > 0 ? 'up' : 'down'} {Math.abs(shift)} {Math.abs(shift) === 1 ? 'semitone' : 'semitones'}</button>
          <button type="button" className="btn" onClick={() => { api.update((now) => ({ ...now, tonic: to })); setAsked(null); }}>Only change the key</button>
          <button type="button" className="btn ghost" onClick={() => setAsked(null)}>Cancel</button>
        </div>
      )}
      <Row label="Scale"><select className="select" aria-label="Scale" value={p.mode} onChange={(e) => api.update((now) => setMode(now, e.target.value as ModeId))}>{(Object.keys(MODES) as ModeId[]).map((m) => <option key={m} value={m}>{MODES[m].label}</option>)}</select></Row>
      <Row label="Tempo"><NumberField label="Tempo" value={p.bpm} min={BPM_MIN} max={BPM_MAX} format={(v) => `${v} BPM`} onChange={(v, g) => scrub(g, (now) => ({ ...now, bpm: clampBpm(v) }))} /></Row>
      <SongMetre row={Row} />
      <Row label="Finish"><FinishRow /></Row>
      <Row label="Genre"><select className="select" aria-label="Genre" value={p.genre} onChange={(e) => genre(e.target.value as GenreId)}>{(Object.keys(GENRES) as GenreId[]).map((g) => <option key={g} value={g}>{GENRES[g].label}</option>)}</select></Row>
      <Row label="Mood"><select className="select" aria-label="Mood" value={p.mood} onChange={(e) => api.update((now) => setMood(now, e.target.value as MoodId))}>{(Object.keys(MOODS) as MoodId[]).map((m) => <option key={m} value={m}>{MOODS[m].label}, {MODES[MOODS[m].mode].label.toLowerCase()}</option>)}</select></Row>
      <p className="insp-note">Scale and mood name the notes the song uses. They do not move music that is already written. Genre shapes the band and the chords Compose writes.</p>
    </Group>
  );
}
