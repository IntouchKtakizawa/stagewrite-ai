import { useId, useState, useSyncExternalStore, type ReactNode } from 'react';
import { KITS } from '../../audio/instruments/kits';
import { PRESET_CATEGORIES, PRESETS } from '../../audio/instruments/presets';
import { LIBRARY } from '../../audio/library/catalogue';
import { useRecording } from '../../app/recording';
import { useStudio } from '../../app/studio';
import { asNewSong, canPlay, defaultsFor, anotherTake, editedOnChords, generateSong, GEN_MOODS, readRequest, regeneratePart, regenerateSection, recordedName, PALETTES, regenerateChords, ROLE_LABEL, ROLES, STYLE_INFO, STYLES, wasEdited, type GenMood, type GenSettings, type ReadRequest, type Regenerated, type Role, type StyleId } from '../../music/generate';
import { MODES, noteName, prefersFlats, type ModeId } from '../../music/theory';
import type { Project } from '../../state/project';
import { useActions } from '../projects/actions';
import { ConfirmDialog, type Question } from '../projects/NameDialog';
import './generate.css';

interface Form { /** A kind was chosen for this song here, so new takes follow it. */ kind?: boolean; set: GenSettings; text: string; /** What was made of the words, until they are changed. */ read: ReadRequest | null; song: string; /** The settings before the words were read, until one is changed by hand. */ from?: GenSettings }

const EXAMPLE = 'Dark melodic trap at 145 BPM with atmospheric piano, deep 808s, fast hi-hat rolls and a cinematic introduction';
const LENGTHS = [60, 90, 120, 150, 180, 210, 240, 300];
const SHARES: { key: 'energy' | 'complexity' | 'swing' | 'groove' | 'bassWeight' | 'drumVariation' | 'melodyComplexity' | 'acoustic' | 'space'; label: string; about: string }[] = [
  { key: 'energy', label: 'Energy', about: 'How full the loud sections are' },
  { key: 'complexity', label: 'Complexity', about: 'Richer chords and busier parts' },
  { key: 'swing', label: 'Swing', about: 'From straight to a full triplet feel' },
  { key: 'groove', label: 'Groove', about: 'How strictly or loosely the parts are played. In the middle, as the style has it' },
  { key: 'bassWeight', label: 'Bass', about: 'Level and length of the bass' },
  { key: 'drumVariation', label: 'Drum variation', about: 'Fills, rolls and changes between bars' },
  { key: 'melodyComplexity', label: 'Melody', about: 'From a few long notes to quick lines' },
  { key: 'acoustic', label: 'Acoustic', about: 'Leans towards synthesisers or recorded instruments, as far as the style allows. In the middle, as the style has it' },
  { key: 'space', label: 'Room for a voice', about: 'How much the tune and the mix leave open for singing or rapping' },
];
const clock = (s: number) => `${Math.floor(s / 60)}:${`${Math.round(s % 60)}`.padStart(2, '0')}`;
const title = (s: string) => s[0].toUpperCase() + s.slice(1);

/** What a song says about itself now, or null when the generator did not write it. */
const chance = () => Math.floor(Math.random() * 2 ** 31);
const settingsOf = (p: Project): GenSettings | null => (p.recipe ? { ...p.recipe.settings, bpm: p.bpm, tonic: p.tonic, mode: p.mode } : null);
/** The form outlives its tab, so that a look at the mixer does not clear it. */
let kept: Form | null = null;
const watchers = new Set<() => void>();
const watch = (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; };
const put = (next: Form) => { kept = next; watchers.forEach((f) => f()); };

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <div className="prop"><label className="label" htmlFor={id}>{label}</label>{children(id)}</div>;
}

/** Writes whole songs from a few words or settings, and single parts of them anew. Everything it writes is ordinary tracks and notes. */
export function BeatGenerator() {
  const { api, project: p, toast, togglePlay } = useStudio();
  const act = useActions(), ids = useId();
  const recording = useRecording((r) => r.status === 'recording' || r.status === 'saving');
  const saved = useSyncExternalStore(watch, () => kept);
  // When another generated song is opened, the form shows how that one was made, and the words for the last one go.
  const made = settingsOf(p), form: Form = saved?.song === p.id ? saved : made ? { text: '', read: null, song: p.id, set: made } : { text: '', read: null, set: defaultsFor('trap'), ...saved, song: p.id };
  const [only, setOnly] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);

  const { set, text, read } = form, flats = prefersFlats(set.tonic, set.mode);
  const change = (x: Partial<GenSettings>) => { setError(null); put({ ...form, from: undefined, set: { ...set, ...x } }); };
  const sound = (role: Role, id: string) => { const { [role]: _old, ...rest } = set.sounds; change({ sounds: id ? { ...rest, [role]: id } : rest }); };
  const style = (id: StyleId) => change({ ...defaultsFor(id), seconds: set.seconds, acoustic: set.acoustic, space: set.space, groove: set.groove, palette: undefined, sounds: {} });
  const unread = !!text.trim() && !read;
  const understand = (): GenSettings => {
    // Words that were changed are read from where the last ones began, so nothing of those is left over.
    const from = form.from ?? set, r = readRequest(text, from);
    put({ ...form, from, read: r, set: r.settings });
    return r.settings;
  };

  const generate = () => {
    setError(null);
    if (recording) { setError('Stop the recording first. It belongs to the song that is open now.'); return; }
    const wanted = unread ? understand() : set;
    if (!wanted.roles.length) { setError('Choose at least one instrument.'); return; }
    try {
      const made = asNewSong(generateSong(wanted, chance()));
      // Only a song that was worked on is kept in the library, and this one is worth keeping as it is.
      const song = { ...made, updatedAt: made.createdAt + 1 };
      put({ ...(kept ?? form), set: wanted, song: song.id, kind: undefined });
      setOnly('');
      void act.start(song).then(
        (kept) => (kept ? toast(`${song.name} is open. Your other songs are in Projects`, { label: 'Play', run: togglePlay }) : setError(`${song.name} is open, but it could not be saved. The storage of this browser may be full.`)),
      );
    } catch { setError('This song could not be written. Change a setting and try again.'); }
  };

  const places = p.sections.filter((s) => p.recipe?.sections[s.id]), place = places.find((s) => s.id === only);
  const partOf = (role: Role) => { const part = p.recipe?.parts.find((x) => x.role === role); return part && p.tracks.find((t) => t.id === part.trackId); };
  /** What a new take follows. A kind of another style means nothing in this song. */
  const feelOf = (now: Project) => {
    const { energy, complexity, bassWeight, drumVariation, melodyComplexity, acoustic, space, groove, mood, palette } = set, style = now.recipe?.settings.style;
    return { energy, complexity, bassWeight, drumVariation, melodyComplexity, acoustic, space, groove, mood, ...(form.kind && set.style === style && (!palette || PALETTES[style].some((x) => x.id === palette)) ? { palette } : {}) };
  };
  const rechord = () => take(regenerateChords(api.current(), chance(), place?.id, feelOf(api.current())), 'Chords');
  const askChords = () => {
    const edited = editedOnChords(api.current());
    if (!edited.length) { rechord(); return; }
    setQuestion({ title: 'Write other chords?', text: `The parts that follow the chords are written again. You changed ${edited.map((r) => ROLE_LABEL[r].toLowerCase()).join(', ')} by hand, and a new take replaces those notes${place ? ` in ${place.name}` : ''}. You can undo it.`, action: 'Write other chords', run: rechord });
  };
  const rewrite = (role: Role) => {
    const own = set.sounds[role], now = api.current(), was = now.recipe?.settings, feel = feelOf(now), had = was?.sounds[role];
    const r = anotherTake(now, chance(), (seed) => place ? regenerateSection(now, place.id, seed, [role], feel)
      : regeneratePart(now, role, seed, { ...feel, ...(own !== had ? { sounds: { [role]: own } } : {}) }));
    take(r, ROLE_LABEL[role]);
  };
  const take = (r: Regenerated & { same?: boolean }, what: string) => {
    if (!r.ok) { setError(r.reason); return; }
    setError(null);
    const after = api.update(() => r.project);
    toast(r.same ? `${what}: no other notes were found for these settings` : `${what} written anew${place ? ` in ${place.name}` : ''}`, { label: 'Undo', run: () => { if (!after || !api.undoIfLatest(after)) toast('The song was changed since. Use Undo to step back through the changes.'); } });
  };
  const ask = (role: Role) => {
    if (!wasEdited(api.current(), role)) { rewrite(role); return; }
    setQuestion({ title: `Replace your changes to ${ROLE_LABEL[role].toLowerCase()}?`, text: `You changed this part by hand. A new take replaces its notes${place ? ` in ${place.name}` : ''}. You can undo it.`, action: 'Write a new take', run: () => rewrite(role) });
  };

  return (
    <div className="generate">
      <div className="gn-col">
        <section aria-labelledby={`${ids}a`}>
          <h2 id={`${ids}a`}>Describe a beat</h2>
          <textarea className="input" rows={4} maxLength={2000} value={text} placeholder={EXAMPLE} aria-labelledby={`${ids}a`} onChange={(e) => put({ ...form, text: e.target.value, read: null })}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); generate(); } }} />
          <div className="gn-row">
            <button type="button" className="btn primary" onClick={generate}>Generate new song</button>
            <button type="button" className="btn" disabled={!unread} onClick={understand}>Fill in settings</button>
          </div>
          {error && <p className="gn-bad" role="alert">{error}</p>}
          <div aria-live="polite">
            {read && (read.understood.length
              ? <dl className="gn-read">{read.understood.map((u, i) => <div key={i}><dt>{u.words}</dt><dd>{u.meaning}</dd></div>)}</dl>
              : <p>None of these words name a style, mood, key, tempo or instrument. The settings are the usual ones.</p>)}
            {!!read?.ignored.length && <p className="gn-ignored">No effect: {read.ignored.join(', ')}</p>}
          </div>
          <p>It writes by rules on this device, with no service behind it. The notes, sounds and mix are yours to edit.</p>
        </section>
      </div>

      <div className="gn-col">
        <section aria-labelledby={`${ids}b`}>
          <h2 id={`${ids}b`}>Song</h2>
          <Field label="Style">{(id) => <select id={id} className="select" value={set.style} onChange={(e) => style(e.target.value as StyleId)}>{STYLES.map((s) => <option key={s} value={s}>{STYLE_INFO[s].label}</option>)}</select>}</Field>
          <p>{STYLE_INFO[set.style].about}</p>
          <Field label="Kind">{(id) => <select id={id} className="select" value={set.palette ?? ''} onChange={(e) => { setError(null); put({ ...form, from: undefined, kind: true, set: { ...set, palette: e.target.value || undefined } }); }}><option value="">Fits the mood</option>{PALETTES[set.style].map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</Field>
          <Field label="Mood">{(id) => <select id={id} className="select" value={set.mood} onChange={(e) => change({ mood: e.target.value as GenMood })}>{GEN_MOODS.map((m) => <option key={m} value={m}>{title(m)}</option>)}</select>}</Field>
          <Field label="Tempo">{(id) => <Tempo id={id} value={set.bpm} onChange={(bpm) => change({ bpm })} usual={STYLE_INFO[set.style].bpm} />}</Field>
          <Field label="Key">{(id) => (
            <span className="gn-key">
              <select id={id} className="select" value={set.tonic} onChange={(e) => change({ tonic: Number(e.target.value) })}>{Array.from({ length: 12 }, (_, n) => <option key={n} value={n}>{noteName(n, flats).replace('#', '♯').replace('b', '♭')}</option>)}</select>
              <select className="select" aria-label="Scale" value={set.mode} onChange={(e) => change({ mode: e.target.value as ModeId })}>{(Object.keys(MODES) as ModeId[]).map((m) => <option key={m} value={m}>{MODES[m].label}</option>)}</select>
            </span>
          )}</Field>
          <Field label="Length">{(id) => <select id={id} className="select" value={set.seconds} onChange={(e) => change({ seconds: Number(e.target.value) })}>{[...new Set([...LENGTHS, set.seconds])].sort((a, b) => a - b).map((s) => <option key={s} value={s}>About {clock(s)}</option>)}</select>}</Field>
        </section>
        <section aria-labelledby={`${ids}c`}>
          <h2 id={`${ids}c`}>Feel</h2>
          {SHARES.map(({ key, label, about }) => (
            <Field key={key} label={label}>{(id) => <span className="gn-share" title={about}><input id={id} type="range" min={0} max={100} value={Math.round(set[key] * 100)} data-owns-arrows aria-valuetext={`${Math.round(set[key] * 100)} percent`} onChange={(e) => change({ [key]: Number(e.target.value) / 100 })} /><output htmlFor={id}>{Math.round(set[key] * 100)}</output></span>}</Field>
          ))}
        </section>
      </div>

      <div className="gn-col gn-wide">
        <section aria-labelledby={`${ids}d`}>
          <h2 id={`${ids}d`}>Instruments</h2>
          {p.recipe ? (<>
            <div className="prop"><label className="label" htmlFor={`${ids}e`}>New takes in</label>
              <select id={`${ids}e`} className="select" value={place ? only : ''} onChange={(e) => setOnly(e.target.value)}><option value="">The whole song</option>{places.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            </div>
            <p>{place ? 'A take in one section keeps the sound of the part. Change the sound with a take in the whole song.' : 'A new take follows Feel and the chosen sound. It keeps the key, tempo and swing of the song.'}</p>
          </>) : <p>Once a song is generated, each of its parts can be written anew here while the others stay.</p>}
          <ul className="gn-parts">
            {p.recipe && <li data-chords>
              <span>Chord progression</span>
              <small>Also writes bass, chords and melodies to fit. Drums stay.</small>
              <button type="button" className="btn" aria-label="New take of the chord progression" onClick={askChords}>New take</button>
            </li>}
            {ROLES.map((role) => {
              const on = set.roles.includes(role), track = partOf(role), label = ROLE_LABEL[role];
              return (
                <li key={role} data-off={!on || undefined}>
                  <label><input type="checkbox" checked={on} onChange={() => change({ roles: ROLES.filter((r) => (r === role ? !on : set.roles.includes(r))) })} /><span>{label}</span></label>
                  <SoundSelect role={role} value={set.sounds[role] ?? ''} disabled={!on} onChange={(id) => sound(role, id)} />
                  {p.recipe && <button type="button" className="btn" disabled={!track} aria-label={`New take of ${label}`} title={track ? `Write ${track.name} anew and keep the rest` : 'This song has no such part'} onClick={() => ask(role)}>New take</button>}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
      <ConfirmDialog question={question} onClose={() => setQuestion(null)} />
    </div>
  );
}

/** A field that is read when it is left, so that 145 can be typed without passing through 1 and 14. */
function Tempo({ id, value, usual, onChange }: { id: string; value: number; usual: { low: number; high: number }; onChange: (bpm: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const done = () => { const n = Number(draft); if (draft !== null && draft.trim() && Number.isFinite(n)) onChange(Math.min(300, Math.max(30, Math.round(n)))); setDraft(null); };
  return (
    <span className="gn-tempo">
      <input id={id} className="input" type="number" min={30} max={300} value={draft ?? value} onChange={(e) => setDraft(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') done(); }} />
      <small>BPM, usually {usual.low}–{usual.high}</small>
    </span>
  );
}

function SoundSelect({ role, value, disabled, onChange }: { role: Role; value: string; disabled: boolean; onChange: (id: string) => void }) {
  const drums = role === 'drums' || role === 'percussion', recorded = LIBRARY.filter((i) => canPlay(role, recordedName(i.id)));
  return (
    <select className="select" aria-label={`Sound of ${ROLE_LABEL[role]}`} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="">Fits the style</option>
      {drums || role === 'transitions' ? <optgroup label="Kits">{KITS.filter((k) => canPlay(role, `kit-${k.id}`)).map((k) => <option key={k.id} value={`kit-${k.id}`}>{k.name}</option>)}</optgroup> : null}
      {recorded.length > 0 && <optgroup label="Recorded instruments">{recorded.map((i) => <option key={i.id} value={recordedName(i.id)}>{i.name}</option>)}</optgroup>}
      {!drums && PRESET_CATEGORIES.filter((c) => role !== 'bass' || c === 'Bass').map((c) => <optgroup key={c} label={c}>{PRESETS.filter((x) => x.category === c && canPlay(role, x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}
    </select>
  );
}
