import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { BPM_MAX, BPM_MIN, chordSymbol, clampBpm, MODES, noteName } from '../music/theory';
import { tempoOf } from '../music/tempo';
import { positionAt } from '../music/metre';
import { groupings, groupsLabel, groupUnits, pulsesPerBar, tsFullLabel, tsLabel, type TimeSignature } from '../music/timing';
import { layoutSong } from '../audio/arrange';
import { ChordName, prettySymbol, Seg, Sheet, Switch } from '../components/ui';
import { MenuButton, type MenuItem } from '../components/Menu';
import { NumberField } from '../components/NumberField';
import { IconInspector, IconLoop, IconMetronome, IconMinus, IconPlay, IconPlus, IconRecord, IconStop, IconToStart, IconX } from '../components/Icons';
import { sectionSig, transposeSong, type Project } from '../state/project';
import { placeTempo } from '../state/marks';
import { namesIn, setSectionKey } from '../state/keys';
import { nearestShift } from '../features/inspector/song';
import { SectionKeyFields, SectionMetre, SongMetre, type MetreRow } from '../features/arrange/Metre';
import { keyText, metreChoices, useMetre } from '../features/arrange/useMetre';
import { announce } from './announce';
import { tipOf, useAllCommands } from './commands';
import { useAudition } from './audition';
import { useLayout } from './layout';
import { finishRecording, startRecording, useRecording } from './recording';
import { setPlayScope, usePlayhead, useTransport } from './transport';
import { raiseLevel, useShows, useStudio } from './studio';
import { useRecordTarget } from './record';
import { readLevel, watchLevel } from '../features/band/meters';
import { ArmedInput } from '../features/record/InputMeter';
import { AudioHealth } from './health/AudioHealth';
import { MonitorReminder, useMonitoringNames } from '../features/meters/Monitoring';

const plainBpm = (v: number) => String(+v.toFixed(2));
const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

/** The section and the chord under the playhead, playing or not, and the metre. After the last section, that one still counts. */
function useHere(p: Project) {
  const { segments, chords } = useMemo(() => layoutSong(p), [p]);
  const [at, setAt] = useState(0), [step, setStep] = useState(-1);
  usePlayhead((tick) => {
    setAt(Math.max(0, segments.findLastIndex((s) => s.start <= tick)));
    setStep(chords.findIndex((c) => c.start <= tick && tick < c.start + c.length));
  });
  const index = segments[at]?.sectionIndex ?? 0, section = p.sections[index];
  return { index, section, ts: sectionSig(p, section), chord: chords[step]?.chord };
}

/** The tempo at the playhead, and how to change it there: the change of tempo before it, or that of the song. */
function useTempoHere() {
  const { project: p, api } = useStudio();
  const [bpm, setBpm] = useState(p.bpm), [mark, setMark] = useState<string | null>(null);
  usePlayhead((tick) => {
    const now = p.tempo.findLast((t) => t.tick <= tick), at = tempoOf(p).bpmAt(tick), own = now?.bpm ?? p.bpm;
    setMark(now?.id ?? null);
    // On the way to another tempo whole numbers are enough.
    setBpm(Math.abs(at - own) < 0.005 ? own : Math.round(at));
  });
  const set = (v: number, key: string) => api.update((prev) => { const t = prev.tempo.find((x) => x.id === mark); return t ? placeTempo(prev, t.tick, v, t.id) : { ...prev, bpm: clampBpm(v) }; }, { key: `${key}-${mark}` });
  return { bpm, set, step: mark ? 0.01 : 1 };
}

/** Position display, written straight to the DOM on every frame. */
function Counter() {
  const { project: p } = useStudio();
  const tempo = useMemo(() => tempoOf({ bpm: p.bpm, tempo: p.tempo }), [p.bpm, p.tempo]);
  const { metres } = useMemo(() => layoutSong(p), [p]);
  const bars = useRef<HTMLSpanElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  usePlayhead((tick) => {
    const b = positionAt(metres, tick);
    if (bars.current) bars.current.textContent = `${String(b.bar).padStart(3, ' ')}.${b.beat}.${b.sixteenth}`;
    if (time.current) time.current.textContent = clock(tempo.seconds(tick));
  });
  return (
    <div className="lcd-cell lcd-position" title="Bar, beat, sixteenth">
      <span ref={bars} className="lcd-big">1.1.1</span>
      <span ref={time} className="lcd-small">0:00.0</span>
    </div>
  );
}

function NowChord({ here }: { here: ReturnType<typeof useHere> }) {
  const { project, flats, spell } = useStudio();
  // While an idea is being auditioned, name the chords that are heard, not the ones they would replace.
  const heard = useAudition((a) => a?.project);
  const p = heard ?? project, at = useTransport((s) => (s.pos && s.pos.chordIndex >= 0 ? s.pos.sectionIndex : null)), names = namesIn(p, p.sections[at ?? here.index], { flats, spell });
  const chord = useTransport((s) => (s.pos && s.pos.chordIndex >= 0 ? p.sections[s.pos.sectionIndex]?.chords[s.pos.chordIndex] : undefined));
  const section = useTransport((s) => (s.pos && s.pos.sectionIndex >= 0 ? p.sections[s.pos.sectionIndex]?.name : undefined));
  const loading = useTransport((s) => s.status === 'loading');
  // At rest too, all of the display is about the place of the playhead.
  const shown = chord ?? here.chord;
  return (
    <div className="lcd-cell lcd-chord">
      <span className="lcd-big">{shown ? <ChordName symbol={chordSymbol(shown, names.flats, names.spell)} /> : '–'}</span>
      <span className="lcd-small">{loading ? 'Loading sounds' : heard ? 'Audition' : section ?? here.section?.name}</span>
    </div>
  );
}

function BeatLights({ ts }: { ts: TimeSignature }) {
  const beat = useTransport((s) => (s.pos ? s.pos.beat : -1));
  const count = useTransport((s) => !!s.pos?.countIn);
  return <div className="beats" aria-hidden>{Array.from({ length: pulsesPerBar(ts) }, (_, b) => <i key={b} className={b === beat ? (count ? 'count' : 'on') : ''} />)}</div>;
}

/** The quietest level the meter shows, in dB. */
const FLOOR = -48;
const SCALE = [-36, -24, -12, 0];
const place = (db: number) => Math.min(1, Math.max(0, 1 - db / FLOOR));

/** Says that recording has begun, and on what. Where a recording is kept, that is said where it is put on its track. */
function RecordingWords() {
  const studio = useStudio(), { kind, name, recording } = useRecordTarget(studio);
  const names = useRecording((s) => s.arms.map((a) => a.id).join()).split(',').flatMap((id) => studio.project.tracks.find((t) => t.id === id)?.name ?? []);
  // The song has to be running: until then the sounds may still be loading, or it may not start.
  const on = useTransport((s) => s.status === 'playing') && recording, notes = kind === 'notes';
  const said = useEffectEvent(() => announce(notes ? `Recording notes on ${name}` : `Recording on ${names.join(' and ') || name}`));
  const ended = useEffectEvent(() => { if (notes) announce('Recording stopped'); });
  const was = useRef(false);
  useEffect(() => {
    if (on) said(); else if (was.current) ended();
    was.current = on;
  }, [on]);
  return null;
}

/** Level of the whole mix. The peak stays for a moment, so short hits can be read. */
function Meter() {
  const lit = useRef<HTMLElement>(null);
  const mark = useRef<HTMLElement>(null);
  const playing = useTransport((s) => s.status === 'playing');
  useEffect(() => {
    let raf = 0, level = 0, peak = 0, since = 0;
    const off = playing ? watchLevel('master') : () => {};
    const show = () => {
      if (lit.current) lit.current.style.clipPath = `inset(0 ${(1 - level) * 100}% 0 0)`;
      if (mark.current) { mark.current.style.left = `${peak * 100}%`; mark.current.style.opacity = peak > 0.01 ? '1' : '0'; }
    };
    const draw = (now: number) => {
      // The louder side, as on the master strip.
      const top = playing ? readLevel('master', now).peak : 0;
      const at = place(20 * Math.log10(top || 1e-6));
      level = Math.max(at, level - 0.02);
      if (at >= peak) { peak = at; since = now; } else if (now - since > 1200) peak = Math.max(at, peak - 0.015);
      show();
      if (playing || level > 0 || peak > 0) raf = requestAnimationFrame(draw);
    };
    if (playing) raf = requestAnimationFrame(draw);
    // After a stop the bar falls from where it was instead of vanishing.
    else { const inset = /inset\(0(?:px)? ([\d.]+)%/.exec(lit.current?.style.clipPath ?? ''); level = peak = inset ? 1 - Number(inset[1]) / 100 : 0; if (level > 0) raf = requestAnimationFrame(draw); }
    return () => { cancelAnimationFrame(raf); off(); };
  }, [playing]);
  return (
    <div className="meter" title="Output level in dB" aria-hidden>
      <div className="meter-bar"><i ref={lit} /><b ref={mark} /></div>
      <div className="meter-scale">{SCALE.map((db) => <span key={db} style={{ left: `${place(db) * 100}%` }}>{db}</span>)}</div>
    </div>
  );
}

function useSongSettings() {
  const { project: p, api, flats, spell } = useStudio();
  const { update } = api, tempo = useTempoHere();
  const setTonic = (pc: number) => update((prev) => { const up = (pc - prev.tonic + 12) % 12; return transposeSong(prev, up > 6 ? up - 12 : up); });
  // Each key by its own usual name, as everywhere else.
  const keyName = (pc: number) => keyText({ tonic: pc, mode: p.mode }, spell ? undefined : flats);
  return {
    setTonic, keyName,
    tempo,
    flip: (k: 'loop' | 'metronome' | 'countIn' | 'humanize') => update((prev) => ({ ...prev, playback: { ...prev.playback, [k]: !prev.playback[k] } })),
  };
}

const SheetRow: MetreRow = ({ label, children }) => <div className="prop"><span className="label" aria-hidden>{label}</span>{children}</div>;

/** On a phone, everything the bar has no room for. */
function PlaybackSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { project: p, section } = useStudio();
  const scope = useTransport((s) => s.scope);
  const { setTonic, keyName, tempo, flip } = useSongSettings();
  const pb = p.playback, listening = useMonitoringNames();
  return (
    <Sheet open={open} onClose={onClose} label="Playback" className="sheet playback-sheet">
      <div className="sheet-head"><h2>Playback</h2><button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><IconX size={18} /></button></div>
      <div className="playback-rows">
        <ArmedInput />
        {listening && <div className="prop"><span className="label">This device</span><MonitorReminder /></div>}
        <div className="prop"><span className="label">Play</span><Seg value={scope} onChange={setPlayScope} label="Play" options={[{ value: 'song', label: 'Whole song' }, { value: 'section', label: 'This section' }]} /></div>
        <div className="prop"><span className="label">Tempo</span>
          <div className="stepper">
            <button type="button" className="btn" aria-label="Slower" disabled={tempo.bpm <= BPM_MIN} onClick={() => tempo.set(tempo.bpm - 1, 'tempo-step')}><IconMinus size={16} /></button>
            <NumberField label="Tempo" value={tempo.bpm} min={BPM_MIN} max={BPM_MAX} step={tempo.step} coarse={1} format={plainBpm} onChange={tempo.set} />
            <button type="button" className="btn" aria-label="Faster" disabled={tempo.bpm >= BPM_MAX} onClick={() => tempo.set(tempo.bpm + 1, 'tempo-step')}><IconPlus size={16} /></button>
            <span className="muted">BPM</span>
          </div>
        </div>
        <SongMetre row={SheetRow} />
        <label className="prop"><span className="label">Key</span>
          <select className="select" value={p.tonic} onChange={(e) => setTonic(Number(e.target.value))}>{Array.from({ length: 12 }, (_, pc) => <option key={pc} value={pc}>{keyName(pc)}</option>)}</select>
        </label>
        <p className="muted playback-note">Changing the key transposes the whole song.</p>
        <h3 className="playback-part">{section.name}</h3>
        <SectionMetre index={p.activeSection} row={SheetRow} />
        <SectionKeyFields index={p.activeSection} row={SheetRow} />
        <Switch label="Loop" checked={pb.loop} onChange={() => flip('loop')} />
        <Switch label="Metronome" checked={pb.metronome} onChange={() => flip('metronome')} />
        <Switch label="Count-in" desc="A bar of clicks before the song starts, and the beats up to there from inside a bar" checked={pb.countIn} onChange={() => flip('countIn')} />
        <Switch label="Humanise the band" desc="Small changes in timing and loudness" checked={pb.humanize} onChange={() => flip('humanize')} />
      </div>
    </Sheet>
  );
}

export function TransportBar({ onStart }: { onStart: () => void }) {
  const studio = useStudio(), { project: p, flats, togglePlay } = studio;
  const status = useTransport((s) => s.status);
  const scope = useTransport((s) => s.scope);
  const phone = useLayout() === 'phone', listening = useMonitoringNames();
  const [sheet, setSheet] = useState(false);
  const commands = useAllCommands();
  const tip = (id: string, name: string) => tipOf(commands.find((c) => c.id === id), name);
  const { setTonic, keyName, tempo, flip } = useSongSettings(), metre = useMetre();
  const simple = !useShows('studio'), advanced = useShows('advanced'), target = useRecordTarget(studio);
  const pb = p.playback;
  const record = useRecording((s) => s.status), recording = record === 'recording';
  const running = status !== 'stopped';
  const { api, spell } = useStudio(), here = useHere(p), own = here.section?.timeSig, names = namesIn(p, here.section, { flats, spell });
  // The menu changes what it shows: the metre of the song, or of the section when that has its own.
  const setMetre = (ts: TimeSignature) => (own ? metre.setSection(here.section.id, ts) : metre.setSong(ts));
  const ways = groupings(here.ts), grouped = groupsLabel(groupUnits(here.ts));
  const meters: MenuItem[] = [
    ...(own ? [{ id: 'song', label: `Song, ${tsLabel(p.timeSig)}`, run: () => metre.setSection(here.section.id, null) }] : []),
    ...metreChoices(here.ts).map((ts, i): MenuItem => ({ id: tsLabel(ts), label: tsLabel(ts), rule: !!own && i === 0, checked: tsLabel(ts) === tsLabel(here.ts), run: () => setMetre(ts) })),
    ...(ways.length > 1 ? ways.map((g, i): MenuItem => ({ id: groupsLabel(g), label: `Beats ${groupsLabel(g)}`, rule: i === 0, checked: groupsLabel(g) === grouped, run: () => setMetre({ num: here.ts.num, den: here.ts.den, groups: g }) })) : []),
  ];
  // The key does the same. Either way the music moves to the new key.
  const ownKey = here.section?.key;
  const moveHere = (tonic: number) => api.update((now) => setSectionKey(now, now.sections.findIndex((s) => s.id === here.section.id), { tonic, mode: names.key.mode }, nearestShift(names.key.tonic, tonic)));
  const keys: MenuItem[] = ownKey
    ? Array.from({ length: 12 }, (_, pc): MenuItem => ({ id: String(pc), label: keyText({ tonic: pc, mode: ownKey.mode }, spell ? undefined : flats), checked: pc === ownKey.tonic, run: () => moveHere(pc) }))
    : [
      ...Array.from({ length: 12 }, (_, pc): MenuItem => ({ id: String(pc), label: keyName(pc), checked: pc === p.tonic, run: () => setTonic(pc) })),
      { id: 'only', label: 'Only change the key', rule: true, items: Array.from({ length: 12 }, (_, pc): MenuItem => ({ id: `only-${pc}`, label: keyName(pc), checked: pc === p.tonic, run: () => api.update((now) => ({ ...now, tonic: pc })) })) },
    ];

  return (
    <section className="transport" aria-label="Transport">
      <RecordingWords />
      <div className="transport-buttons">
        <button type="button" className="t-btn" aria-label="Go to start" title={tip('play.start', 'Go to start')} onClick={onStart}><IconToStart size={18} /></button>
        <button type="button" className={`t-btn play ${running ? 'on' : ''} ${status}`} aria-label={running ? 'Stop' : 'Play'} title={tip('play.toggle', running ? 'Stop' : 'Play')} onClick={togglePlay}>
          {running ? <IconStop size={18} /> : <IconPlay size={20} />}
        </button>
        {simple ? (
          <button type="button" className={`t-btn rec big ${target.recording ? 'on' : ''}`} aria-pressed={target.recording} disabled={target.busy} aria-label={`Record ${target.kind === 'notes' ? 'notes' : 'audio'} on ${target.name}`} title={tip('play.record', target.recording ? 'Stop recording' : `Record ${target.kind === 'notes' ? 'what you play on a MIDI keyboard' : 'from the microphone'} on ${target.name}`)} onClick={target.toggle}>
            <IconRecord size={18} />{!phone && <span><b>{target.recording ? 'Stop' : 'Record'}</b><small>on {target.name}</small></span>}
          </button>
        ) : <button type="button" className={`t-btn rec ${recording ? 'on' : ''}`} aria-pressed={recording} disabled={record === 'opening' || record === 'saving'} aria-label="Record audio" title={tip('play.record', recording ? 'Stop recording' : 'Record')} onClick={() => { void (recording ? finishRecording() : startRecording()); }}><IconRecord size={18} /></button>}
        {/* A phone has room for four buttons. Loop is in its playback options. */}
        {!phone && <button type="button" className={`t-btn ${pb.loop ? 'on' : ''}`} aria-pressed={pb.loop} aria-label="Loop" title={tip('play.loop', 'Loop')} onClick={() => flip('loop')}><IconLoop size={18} /></button>}
        {!phone && <button type="button" className={`t-btn ${pb.metronome ? 'on' : ''}`} aria-pressed={pb.metronome} aria-label="Metronome" title={tip('play.metronome', 'Metronome')} onClick={() => flip('metronome')}><IconMetronome size={18} /></button>}
      </div>

      <div className="lcd">
        <Counter />
        <NowChord here={here} />
        <div className="lcd-cell lcd-tempo">
          <NumberField className="lcd-big" label="Tempo" value={tempo.bpm} min={BPM_MIN} max={BPM_MAX} step={tempo.step} coarse={1} format={plainBpm} onChange={tempo.set} />
          {/* The number is the tempo at the playhead, and changing it changes it there. */}
          {p.tempo.length ? <button type="button" className="lcd-small lcd-varies" aria-label="The tempo varies. Show where" title="The tempo changes along the song. This is the one at the playhead" onClick={() => raiseLevel('advanced', 'Changing the tempo')} disabled={advanced}>varies</button> : <span className="lcd-small">BPM</span>}
        </div>
        {!phone && !simple && <div className="lcd-cell lcd-meter">
          <MenuButton className="lcd-btn lcd-big" label={`Metre, ${tsFullLabel(here.ts)}${own ? ` in ${here.section.name}` : ''}`} items={meters}>{tsLabel(here.ts)}</MenuButton>
          <span className="lcd-small">Metre</span>
        </div>}
        {!phone && <div className="lcd-cell lcd-key">
          <MenuButton className="lcd-btn lcd-big" label={ownKey ? `Key, ${keyText(ownKey, spell ? undefined : flats)} in ${here.section.name}. Changing it transposes the section` : `Key, ${keyName(p.tonic)}. Changing it transposes the song`} items={keys}>{prettySymbol(noteName(names.key.tonic, names.flats))}</MenuButton>
          <span className="lcd-small">{MODES[names.key.mode].label}</span>
        </div>}
        <BeatLights ts={here.ts} />
      </div>

      {phone ? (
        <div className="transport-end">
          <AudioHealth small />
          <button type="button" className={`t-btn ${listening ? 'on' : ''}`} aria-label={`Playback options${listening && `, ${listening} is on`}`} title="Playback options" aria-haspopup="dialog" onClick={() => setSheet(true)}><IconInspector size={18} /></button>
          <PlaybackSheet open={sheet} onClose={() => setSheet(false)} />
        </div>
      ) : (
        <div className="transport-end">
          {(!simple || scope === 'section') && <div className="seg scope" role="group" aria-label="Play">
            <button type="button" aria-pressed={scope === 'song'} title="Play the whole song" onClick={() => setPlayScope('song')}>Song</button>
            <button type="button" aria-pressed={scope === 'section'} title={tip('play.section', 'Play only the open section')} onClick={() => setPlayScope('section')}>Section</button>
          </div>}
          <AudioHealth />
          <MonitorReminder />
          <ArmedInput />
          {!simple && <Meter />}
        </div>
      )}
    </section>
  );
}
