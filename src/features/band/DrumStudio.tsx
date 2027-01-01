import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { engine } from '../../audio/engine';
import { warmPatch } from '../../audio/instruments';
import { RECORDED_KITS } from '../../audio/instruments/hits';
import { KITS, kitPatch } from '../../audio/instruments/kits';
import { soundProblem } from '../instruments/load';
import { keepStep } from '../../app/commands';
import { showEditor, useStudio } from '../../app/studio';
import { getTransport, setPlayScope, useTransport } from '../../app/transport';
import { MenuButton, MenuPopup, type MenuItem } from '../../components/Menu';
import { NumberField } from '../../components/NumberField';
import { IconCopy, IconMore, IconPlay, IconPlus, IconTrash } from '../../components/Icons';
import { Seg } from '../../components/ui';
import { layoutSong } from '../../audio/arrange';
import { isTriplet, patternTicks, stepTicks } from '../../audio/patterns';
import { barAt } from '../../music/metre';
import { barTicks, groupsOf, STEP_TICKS, tsLabel } from '../../music/timing';
import { DAW_LIMITS, PAD_DEFAULTS, type Pad, type PadsPatch, type Pattern, type PatternBlock, type Step } from '../../state/daw';
import {
  ACCENT_VEL, addPattern, blockAt, blocksOf, chainPattern, clearLane, clearPattern, duplicatePattern, editPattern, fillAt, fillLane, freeName, gridFits, hitStep, isAccent, isEmpty, laneOf, newPattern, paintSteps, pastePattern, placePattern,
  removePattern, renamePattern, resizePattern, setGrid, setLaneSwing, setStepChance, setStepExtras, setStepVelocity, shiftLane, STEP_VEL, stepAt, toggleAccent,
} from '../../state/patterns';
import { sectionSig, updateTrack, type Project, type Track } from '../../state/project';
import { connectMidi, midiSupported, useMidi } from '../pianoroll/midi';
import { InlineName } from './InlineName';
import { loopWhilePlaying } from './loopWhile';
import { openPattern, useOpenPattern } from './openPattern';
import { PadPanel } from './PadPanel';
import { barChoices, beatsOf, GRID_NAMES, oneBar } from './patternGrid';
import { REPEATS } from './repeat';
import { ROLLS, StepValues, stepWords } from './StepValues';
import { useBlockActions } from './useBlockActions';
import { PAD_KEYS, useDrumInput } from './useDrumInput';
import '../instruments/instruments.css';
import './band.css';
import './drumstudio.css';

/** Synthesised kits, and the recorded ones after them. */
const ALL_KITS = [...KITS.map((k) => ({ ...k, patch: kitPatch(k) })), ...RECORDED_KITS];

/** The beat that was copied last, for pasting in any song. */
let copied: Pattern | null = null;

/** A drum track: its kit, its patterns and where they are on the timeline. */
export function DrumStudio({ track }: { track: Track }) {
  const { api } = useStudio();
  if (track.patch?.type === 'pads') return <Studio track={track} patch={track.patch} />;
  return (
    <div className="band ds-none">
      <h2>{track.name} has no kit yet</h2>
      <p>Choose one to begin. You can change it, or any sound in it, at any time.</p>
      <div>{ALL_KITS.map((k) => <button key={k.id} type="button" className="btn" title={k.about} onClick={() => api.update((p) => updateTrack(p, track.id, { patch: k.patch }))}>{k.name}</button>)}</div>
    </div>
  );
}

function Studio({ track, patch }: { track: Track; patch: PadsPatch }) {
  const { api, project: p, section, toast, togglePlay } = useStudio();
  const { metres } = useMemo(() => layoutSong(p), [p]);
  const pads = patch.pads;
  useEffect(() => { const t = setTimeout(() => { void warmPatch(patch, engine.ensure()); }, 200); return () => clearTimeout(t); }, [patch]);

  // ---------- which pattern ----------
  const blocks = useMemo(() => blocksOf(p, track.id), [p, track.id]);
  /** A pattern that is not in the song until something is written into it. */
  const [blank, setBlank] = useState(() => newPattern('Beat'));
  const chosen = useOpenPattern(track.id), setChosen = (id: string | null) => openPattern(track.id, id), actions = useBlockActions(), { write } = actions;
  const known = p.patterns.find((x) => x.id === chosen) ?? p.patterns.find((x) => x.id === (chosen === blank.id ? '' : blocks[0]?.patternId));
  // It has the bar of the open section, whatever that is by now.
  const blankNamed = useMemo(() => ({ ...blank, ...oneBar(sectionSig(p, section)), name: freeName(p, 'Beat') }), [blank, p, section]);
  const pattern = known ?? blankNamed;
  // Beats are those of the bar where it plays, or of the open section while it plays nowhere.
  const played = blocks.find((b) => b.patternId === pattern.id), sig = played ? barAt(metres, played.start).ts : sectionSig(p, section), metre = tsLabel(sig) + groupsOf(sig).join();
  const beats = useMemo(() => beatsOf(pattern, sig), [pattern.steps, pattern.grid, metre]); // eslint-disable-line react-hooks/exhaustive-deps
  const has = (now: Project) => now.patterns.some((x) => x.id === pattern.id);
  const withPattern = (now: Project) => (has(now) ? now : addPattern(now, pattern));
  const edit = (fn: (x: Pattern) => Pattern, key?: string) => { api.update((now) => editPattern(withPattern(now), pattern.id, fn), { key: key && `${pattern.id}-${key}` }); setChosen(pattern.id); };
  const full = p.patterns.length >= DAW_LIMITS.patterns;
  const fresh = () => { const n = { ...newPattern(freeName(p, 'Beat'), pattern.steps), ...(pattern.grid ? { grid: pattern.grid } : {}) }; api.update((now) => addPattern(now, n)); setBlank(newPattern('Beat')); setChosen(n.id); };
  const [naming, setNaming] = useState(false);

  // ---------- pads ----------
  const [padNote, setPad] = useState((pads.find((x) => x.note === 36) ?? pads[0])?.note ?? 36);
  const pad = pads.find((x) => x.note === padNote) ?? pads[0];
  const setPads = (fn: (list: Pad[]) => Pad[], key?: string) => api.update((now) => {
    const t = now.tracks.find((x) => x.id === track.id);
    return t?.patch?.type === 'pads' ? updateTrack(now, track.id, { patch: { ...t.patch, pads: fn(t.patch.pads) } }) : now;
  }, { key: key && `pad-${track.id}-${key}` });
  const changePad = (note: number, change: Partial<Pad>, key?: string) => setPads((list) => list.map((x) => (x.note === note ? { ...x, ...change } : x)), key);
  const hear = (x: Pad) => { void engine.preview(track.instrument, x.note, 0.8, track.id, 0.3, { ...patch, pads: patch.pads.map((y) => (y.note === x.note ? { ...x, mute: false, solo: true } : y)) }); };
  const addPad = () => {
    const used = new Set(pads.map((x) => x.note)), note = Array.from({ length: 128 }, (_, i) => (i + 36) % 128).find((n) => !used.has(n));
    if (note === undefined) return;
    setPads((list) => [...list, { ...PAD_DEFAULTS, note, name: `Pad ${list.length + 1}`, sound: pads[0]?.sound ?? 'drum:studio-kick' }]);
    setPad(note);
  };

  // ---------- playing and recording ----------
  const [keys, setKeys] = useState(false);
  const [recording, setRecording] = useState(false);
  const midi = useMidi();
  const [repeat, setRepeat] = useState('off'), repeating = REPEATS.find((r) => r.id === repeat)!.repeat;
  const lit = useRef<HTMLDivElement>(null);
  const flash = (note: number) => {
    const el = lit.current?.querySelector<HTMLElement>(`.ds-lane-name[data-pad="${note}"]`);
    if (!el) return;
    el.dataset.lit = '';
    setTimeout(() => { delete el.dataset.lit; }, 110);
  };
  const here = (tick: number) => { const b = blockAt(p, track.id, tick); return b?.patternId === pattern.id ? b : null; };
  const play = useDrumInput({
    track, pads, pattern, keys, recording, repeat: repeating, bpm: p.bpm, blockAt: here, onHit: flash,
    write: (note, step, vel, roll = 1) => { api.update((now) => editPattern(now, pattern.id, (x) => { const hit = hitStep(x, note, step, vel); return roll > 1 ? setStepExtras(hit, note, step, { roll }) : hit; }), { key: `take-${pattern.id}` }); },
  });
  const status = useTransport((s) => s.status);
  const wasPlaying = useRef(false);
  useEffect(() => { if (wasPlaying.current && status === 'stopped') setRecording(false); wasPlaying.current = status === 'playing'; }, [status]);

  /** Go round in a block of this pattern, placing one first when there is none. */
  const loopPattern = () => {
    const length = patternTicks(pattern);
    let block: PatternBlock | null = here(engine.tick) ?? blocks.find((b) => b.patternId === pattern.id) ?? null;
    if (!block) {
      const { start } = barAt(metres, engine.tick), taken = blockAt(p, track.id, start);
      const now = api.update((q) => (taken ? chainPattern(withPattern(q), track.id, pattern.id) : placePattern(withPattern(q), track.id, pattern.id, start)));
      block = blocksOf(now, track.id).filter((b) => b.patternId === pattern.id).at(-1) ?? null;
      setChosen(pattern.id);
      if (block) toast(`${pattern.name} is on the timeline, from bar ${barAt(metres, block.start).bar + 1}`);
    }
    if (!block) return;
    loopWhilePlaying(api, { start: block.start, end: block.start + Math.min(block.length, length) });
    setPlayScope('song');
    engine.seek(block.start);
    // The transport reads the new loop once it has been drawn.
    if (getTransport().status === 'stopped') setTimeout(togglePlay);
  };
  const record = () => {
    if (recording) { setRecording(false); return; }
    setRecording(true); setKeys(true);
    if (!engine.playing || !here(engine.tick)) loopPattern();
  };

  // ---------- timeline ----------
  const place = () => {
    const { start } = barAt(metres, engine.tick);
    api.update((now) => placePattern(withPattern(now), track.id, pattern.id, start));
    setChosen(pattern.id);
  };
  const chain = () => { api.update((now) => chainPattern(withPattern(now), track.id, pattern.id)); setChosen(pattern.id); };
  const mine = blocks.filter((b) => b.patternId === pattern.id);

  const kit = ALL_KITS.find((k) => k.name === patch.name);
  const takeKit = (id: string) => {
    const k = ALL_KITS.find((x) => x.id === id);
    if (!k) return;
    api.update((now) => updateTrack(now, track.id, { patch: k.patch }));
    void soundProblem(k.patch).then((said) => { if (said) toast(said); }, () => { /* playing it says so again */ });
  };
  const patternItems: MenuItem[] = [
    { id: 'rename', label: 'Rename', disabled: !known, why: 'Write something first', run: () => setNaming(true) },
    { id: 'duplicate', label: 'Duplicate', icon: <IconCopy size={13} />, disabled: !known || full, why: known ? `A song holds ${DAW_LIMITS.patterns} patterns` : 'Write something first', run: () => { const id = newPattern('').id; api.update((now) => duplicatePattern(now, pattern.id, id)); setChosen(id); } },
    { id: 'copy', label: 'Copy the beat', rule: true, disabled: isEmpty(pattern), run: () => { copied = pattern; toast('The beat is copied. Open another pattern to paste it.'); } },
    { id: 'paste', label: 'Paste the beat', disabled: !copied, why: 'Copy a beat first', run: () => { if (copied) { const from = copied; edit((x) => pastePattern(x, from)); } } },
    { id: 'double', label: 'Double the length', disabled: pattern.steps * 2 > DAW_LIMITS.steps, why: `A pattern has up to ${DAW_LIMITS.steps} steps`, run: () => edit((x) => resizePattern(x, x.steps * 2)) },
    { id: 'clear', label: 'Clear', rule: true, disabled: isEmpty(pattern), run: () => edit(clearPattern) },
    { id: 'write', label: 'Write to notes', disabled: !mine.length, why: 'Place it on the timeline first', run: () => write(mine) },
    { id: 'delete', label: 'Delete pattern', icon: <IconTrash size={13} />, danger: true, rule: true, disabled: !known, run: () => { const n = mine.length; api.update((now) => removePattern(now, pattern.id)); setChosen(null); toast(`${pattern.name} is deleted${n ? `, with its ${n === 1 ? 'place' : `${n} places`} on the timeline` : ''}`, { label: 'Undo', run: api.undo }); } },
  ];

  return (
    <div className="band ds">
      <div className="band-bar ds-bar" role="group" aria-label="Pattern settings">
        {naming
          ? <InlineName value={pattern.name} max={40} label="Name of the pattern" onDone={(name) => { if (name) api.update((now) => renamePattern(now, pattern.id, name)); setNaming(false); }} />
          : <select className="select ds-which" aria-label="Pattern" value={pattern.id} onChange={(e) => setChosen(e.target.value)}>{!known && <option value={pattern.id}>{pattern.name}</option>}{p.patterns.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
        <span className="ds-pair">
          <button type="button" className="icon-btn" aria-label="New pattern" title={full ? `A song holds ${DAW_LIMITS.patterns} patterns` : 'New pattern'} disabled={full} onClick={fresh}><IconPlus size={15} /></button>
          <MenuButton label="Pattern menu" title="Rename, copy, clear or delete" items={patternItems}><IconMore size={15} /></MenuButton>
        </span>
        <span className="ds-pair">
          <Seg label="Length" value={pattern.steps} options={barChoices(pattern, sig).map((x) => ({ value: x.steps, label: x.bars === 1 ? '1 bar' : `${x.bars} bars` }))} onChange={(n) => edit((x) => resizePattern(x, n))} />
          <span className="band-field"><NumberField label="Number of steps" value={pattern.steps} min={1} max={DAW_LIMITS.steps} format={(v) => `${v} steps`} parse={(t) => { const n = parseInt(t, 10); return Number.isNaN(n) ? null : n; }} onChange={(v, g) => edit((x) => resizePattern(x, v), g)} /></span>
        </span>
        <label className="band-field">Step<select className="select" aria-label="Length of a step" title="How long one step is. The pattern stays as long as it is, so grey ones do not fit it" value={stepTicks(pattern)} onChange={(e) => edit((x) => setGrid(x, Number(e.target.value)))}>{GRID_NAMES.filter((g) => g.ticks === stepTicks(pattern) || !['1/4', '1/4 triplets', '1/32 triplets'].includes(g.name)).map((g) => <option key={g.ticks} value={g.ticks} disabled={!gridFits(pattern, g.ticks)}>{g.name}</option>)}</select></label>
        {isTriplet(pattern) ? <span className="band-field ds-still" title="Triplets have no second step that could come late">Swing<span>none</span></span> : <span className="band-field" title="0% is straight, 50% is about triplets">Swing<NumberField label="Pattern swing" value={Math.round(pattern.swing * 100)} min={0} max={100} format={(v) => `${v}%`} parse={parsePercent} onChange={(v, g) => edit((x) => ({ ...x, swing: v / 100 }), g)} /></span>}
        <span className="band-field">Humanise<NumberField label="Pattern humanise" value={Math.round(pattern.humanize * 100)} min={0} max={100} format={(v) => `${v}%`} parse={parsePercent} onChange={(v, g) => edit((x) => ({ ...x, humanize: v / 100 }), g)} /></span>
        <span className="ds-pair ds-play">
          <button type="button" className="btn" title="Play this pattern round and round" onClick={loopPattern}><IconPlay size={13} />Loop it</button>
          <button type="button" className="btn ds-rec" aria-pressed={recording} title="Play the pads while the pattern goes round, and keep what you play" onClick={record}><i aria-hidden />Record</button>
          <button type="button" className="btn param-toggle" aria-pressed={keys} title="Letters on your keyboard play the pads. Hold Shift for an accent" onClick={() => setKeys(!keys)}>Keys play pads</button>
          <label className="band-field">Repeat<select className="select" aria-label="Note repeat" title="A pad that you hold is struck again and again, in time with the steps" value={repeat} onChange={(e) => setRepeat(e.target.value)}>{REPEATS.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          {midiSupported() && midi.status !== 'on' && <button type="button" className="btn ghost" disabled={midi.status === 'asking'} title={midi.status === 'refused' ? 'This browser did not allow MIDI. Allow it in the settings of this page, then try again' : 'Play the pads from a MIDI keyboard or pad controller'} onClick={() => { void connectMidi().then((ok) => { if (!ok) toast('MIDI is not allowed for this page. Allow it in the settings of your browser, then try again.'); }); }}>Connect MIDI</button>}
        </span>
      </div>

      <div className="ds-main" ref={lit}>
        <Grid pattern={pattern} pads={pads} padNote={pad?.note ?? -1} keys={keys} beats={beats} bpm={p.bpm} press={recording || repeating ? (note, vel, at) => play.current(note, vel, at) : null} edit={edit} here={here} choose={setPad} hear={hear} changePad={changePad} addPad={pads.length < DAW_LIMITS.pads ? addPad : undefined} />
        <div className="ds-side">
          <label className="field ds-kit"><span className="label">Kit</span>
            <select className="select" aria-label="Kit" value={kit?.id ?? ''} onChange={(e) => takeKit(e.target.value)}>
              {!kit && <option value="">{patch.name}</option>}{ALL_KITS.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
            </select>
          </label>
          {pad && <PadPanel pad={pad} patch={patch} onChange={(c, g) => changePad(pad.note, c, g)} onHear={hear} onRemove={() => { setPads((list) => list.filter((x) => x.note !== pad.note)); setPad(pads.find((x) => x !== pad)?.note ?? 36); }} />}
        </div>
      </div>

      <div className="ds-line" role="group" aria-label="Patterns on the timeline">
        <button type="button" className="btn" title="Put this pattern on the timeline, from the bar the playhead is in" onClick={place}>Place at playhead</button>
        <button type="button" className="btn" title="Put this pattern after the last one on this track" onClick={chain}>Add to the end</button>
        {blocks.length ? (
          <ol>
            {blocks.map((b) => {
              const of = p.patterns.find((x) => x.id === b.patternId), rounds = of ? b.length / patternTicks(of) : 1, whole = Math.max(1, Math.ceil(rounds - 1e-6));
              const line = barAt(metres, b.start), from = line.bar + 1 + (b.start - line.start) / barTicks(line.ts), name = of?.name ?? 'Pattern', at = Number.isInteger(from) ? String(from) : from.toFixed(1);
              return (
                <li key={b.id} className={b.patternId === pattern.id ? 'here' : ''}>
                  <button type="button" className="ds-block" title={`${name}, from bar ${at}. Click to open it there`} onClick={() => { setChosen(b.patternId); engine.seek(b.start); }}><small>{at}</small>{name}{whole > 1 && <small>×{whole}</small>}</button>
                  <MenuButton label={`${name} at bar ${at}, menu`} title="Repeat, write to notes or remove" items={actions.items(b)}><IconMore size={14} /></MenuButton>
                </li>
              );
            })}
          </ol>
        ) : p.sections.some((s) => s.notes[track.id]?.length)
          ? <p>The song plays the notes of this track. <button type="button" className="btn" onClick={() => showEditor('piano')}>Edit them in the piano roll</button></p>
          : <p>Nothing on the timeline yet, so the song does not play this beat.</p>}
      </div>
    </div>
  );
}

const parsePercent = (t: string) => { const n = parseFloat(t); return Number.isNaN(n) ? null : n; };

// ---------- the grid ----------

interface GridProps {
  pattern: Pattern; pads: readonly Pad[]; padNote: number; keys: boolean;
  /** Beats of the metre it plays in, for shading. */
  beats: ReturnType<typeof beatsOf>; bpm: number;
  /** Plays a pad for as long as it is held, into the pattern while it records. Null when a pad is only to be heard. */
  press: ((note: number, vel: number, at: number) => () => void) | null;
  edit: (fn: (x: Pattern) => Pattern, key?: string) => void;
  here: (tick: number) => PatternBlock | null;
  choose: (note: number) => void; hear: (x: Pad) => void; changePad: (note: number, change: Partial<Pad>) => void; addPad?: () => void;
}
interface Cell { note: number; at: number }

function Grid({ pattern, pads, padNote, keys, beats, bpm, press, edit, here, choose, hear, changePad, addPad }: GridProps) {
  const grid = useRef<HTMLDivElement>(null);
  const stroke = useRef<{ on: boolean; cell: Cell; pattern: Pattern } | null>(null);
  /** The pattern while a stroke is being drawn; written once, when the pointer is released. */
  const [draft, setDraft] = useState<Pattern | null>(null);
  const shown = draft ?? pattern, n = pattern.steps;
  const [focus, setFocus] = useState<Cell>({ note: pads[0]?.note ?? 36, at: 0 });
  const stop: Cell = { note: pads.some((x) => x.note === focus.note) ? focus.note : pads[0]?.note ?? -1, at: Math.min(focus.at, n - 1) };
  const [menu, setMenu] = useState<{ cell: Cell; anchor: DOMRect } | null>(null);
  /** What each finger holds down. */
  const held = useRef(new Map<number, () => void>());
  const letGo = (e: { pointerId: number }) => { held.current.get(e.pointerId)?.(); held.current.delete(e.pointerId); };
  useEffect(() => { const all = held.current; return () => { all.forEach((stop) => stop()); all.clear(); }; }, []);

  const cellOf = (el: Element | null | undefined): Cell | null => { const s = el?.closest<HTMLElement>('.ds-step'); return s && grid.current?.contains(s) ? { note: Number(s.dataset.note), at: Number(s.dataset.at) } : null; };
  const down = (e: PointerEvent) => {
    const c = cellOf(e.target as Element);
    if (e.button || e.ctrlKey || !c) return;
    setFocus(c); choose(c.note);
    if (e.shiftKey) { edit((x) => (stepAt(x, c.note, c.at) ? toggleAccent(x, c.note, c.at) : hitStep(x, c.note, c.at, ACCENT_VEL))); return; }
    grid.current!.setPointerCapture(e.pointerId);
    const on = !stepAt(pattern, c.note, c.at), next = paintSteps(pattern, c.note, c.at, c.at, on);
    stroke.current = { on, cell: c, pattern: next };
    setDraft(next);
    const pad = pads.find((x) => x.note === c.note);
    if (on && pad && !engine.playing) hear(pad);
  };
  const move = (e: PointerEvent) => {
    const s = stroke.current, c = s && cellOf(document.elementFromPoint(e.clientX, e.clientY));
    if (!s || !c || (c.note === s.cell.note && c.at === s.cell.at)) return;
    s.pattern = paintSteps(s.pattern, c.note, c.note === s.cell.note ? s.cell.at : c.at, c.at, s.on);
    s.cell = c;
    setDraft(s.pattern);
  };
  const up = () => { const s = stroke.current; stroke.current = null; setDraft(null); if (s) edit(() => ({ ...s.pattern })); };
  const cancel = () => { stroke.current = null; setDraft(null); };

  const toFocus = useRef(false);
  useEffect(() => {
    if (!toFocus.current) return;
    toFocus.current = false;
    grid.current?.querySelector<HTMLElement>(`.ds-step[data-note="${focus.note}"][data-at="${focus.at}"]`)?.focus();
  }, [focus]);
  const onKey = (e: KeyboardEvent) => {
    const c = cellOf(e.target as Element);
    if (!c || e.altKey || e.metaKey || e.ctrlKey) return;
    const step = stepAt(pattern, c.note, c.at);
    const go = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0], Home: [0, -c.at], End: [0, n - 1 - c.at] }[e.key];
    if (go) {
      e.preventDefault();
      const row = pads[pads.findIndex((x) => x.note === c.note) + go[0]], at = c.at + go[1];
      if (row && at >= 0 && at < n) { toFocus.current = true; setFocus({ note: row.note, at }); choose(row.note); }
      return;
    }
    const act: Record<string, () => void> = {
      a: () => edit((x) => (step ? toggleAccent(x, c.note, c.at) : hitStep(x, c.note, c.at, ACCENT_VEL))),
      '+': () => edit((x) => setStepVelocity(x, c.note, c.at, step!.vel + 8), 'vel'), '=': () => act['+'](), '-': () => edit((x) => setStepVelocity(x, c.note, c.at, step!.vel - 8), 'vel'),
      ']': () => edit((x) => setStepChance(x, c.note, c.at, step!.prob + 0.1), 'prob'), '[': () => edit((x) => setStepChance(x, c.note, c.at, Math.max(0.1, step!.prob - 0.1)), 'prob'),
      Delete: () => edit((x) => paintSteps(x, c.note, c.at, c.at, false)), Backspace: () => act.Delete(),
    };
    const run = act[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!run || (!step && e.key.toLowerCase() !== 'a')) return;
    e.preventDefault();
    run();
  };
  const onClick = (e: MouseEvent) => {
    // Pointer presses are handled above; this is for the keyboard and screen readers.
    const c = e.detail === 0 && cellOf(e.target as Element);
    if (c) edit((x) => paintSteps(x, c.note, c.at, c.at, !stepAt(x, c.note, c.at)));
  };
  const onMenu = (e: MouseEvent) => {
    const c = cellOf(e.target as Element);
    if (!c) return;
    e.preventDefault();
    cancel(); setFocus(c); choose(c.note);
    const r = (e.target as Element).getBoundingClientRect();
    setMenu({ cell: c, anchor: e.clientX ? new DOMRect(e.clientX, e.clientY, 0, 0) : r });
  };
  const stepItems = ({ note, at }: Cell): MenuItem[] => {
    const s = stepAt(pattern, note, at);
    if (!s) return [{ id: 'add', label: 'Add a hit', run: () => edit((x) => paintSteps(x, note, at, at, true)) }, { id: 'accent', label: 'Add an accent', run: () => edit((x) => hitStep(x, note, at, ACCENT_VEL)) }];
    return [
      { id: 'accent', label: 'Accent', checked: isAccent(s), run: () => edit((x) => toggleAccent(x, note, at)) },
      { id: 'ghost', label: 'Ghost note', checked: s.vel <= 45, run: () => edit((x) => setStepVelocity(x, note, at, s.vel <= 45 ? STEP_VEL : 38)) },
      ...[1, 0.75, 0.5, 0.25].map((c, i): MenuItem => ({ id: `c${c}`, label: c === 1 ? 'Always plays' : `Plays ${c * 100}% of the time`, rule: !i, checked: Math.abs(s.prob - c) < 0.005, run: () => edit((x) => setStepChance(x, note, at, c)) })),
      { id: 'roll', label: 'Roll', hint: s.roll ? String(s.roll) : undefined, rule: true, items: [
        ...ROLLS.map((r): MenuItem => ({ id: `r${r}`, label: r === 1 ? 'One strike' : `${r} strikes`, checked: (s.roll ?? 1) === r, run: () => edit((x) => setStepExtras(x, note, at, { roll: r })) })),
        ...([['Even', undefined], ['Getting louder', 1], ['Getting softer', -1]] as const).map(([label, ramp], i): MenuItem => ({ id: label, label, rule: !i, checked: !!s.roll && s.ramp === ramp, disabled: !s.roll, why: i ? undefined : 'Choose a number of strikes first', run: () => edit((x) => setStepExtras(x, note, at, { ramp })) })),
      ] },
      { id: 'reset', label: 'Same as the pad', disabled: !stepWords(s, bpm), why: 'It has no roll, timing, pitch or pan of its own', run: () => edit((x) => setStepExtras(x, note, at, null)) },
      { id: 'remove', label: 'Remove', rule: true, run: () => edit((x) => paintSteps(x, note, at, at, false)) },
    ];
  };
  const laneItems = (note: number): MenuItem[] => {
    const none = !laneOf(pattern, note).length, share = pattern.lanes.find((l) => l.note === note)?.swing ?? 1;
    const items: MenuItem[] = [
      { id: 'beats', label: 'Every beat', run: () => edit((x) => fillAt(x, note, beats.marks.map((m) => m.at))) },
      { id: 'second', label: 'Every second beat', disabled: beats.marks.length < 2, run: () => edit((x) => fillAt(x, note, beats.marks.filter((_, i) => i % 2).map((m) => m.at))) },
      { id: 'between', label: 'Between the beats', run: () => edit((x) => fillAt(x, note, beats.marks.flatMap((m, i) => { const at = (m.at + (beats.marks[i + 1]?.at ?? n)) / 2; return Number.isInteger(at) ? [at] : [Math.ceil(at)]; }))) },
      { id: 'other', label: 'Every other step', run: () => edit((x) => fillLane(x, note, 2)) },
      { id: 'every', label: 'Every step', run: () => edit((x) => fillLane(x, note, 1)) },
      { id: 'swing', label: 'Swing', rule: true, hint: `${Math.round(share * 100)}%`, disabled: none, why: 'Draw a step first', items: [1, 0.75, 0.5, 0.25, 0].map((v) => ({ id: `s${v}`, label: v === 1 ? 'All of the swing' : v ? `${v * 100}% of the swing` : 'Straight', checked: Math.abs(share - v) < 0.005, run: () => edit((x) => setLaneSwing(x, note, v)) })) },
      { id: 'later', label: 'Shift one step later', rule: true, disabled: none, run: () => edit((x) => shiftLane(x, note, 1)) },
      { id: 'earlier', label: 'Shift one step earlier', disabled: none, run: () => edit((x) => shiftLane(x, note, -1)) },
      { id: 'clear', label: 'Clear', rule: true, disabled: none, run: () => edit((x) => clearLane(x, note)) },
    ];
    return items.map((i) => ({ ...i, run: () => { choose(note); i.run?.(); } }));
  };

  const soloed = pads.some((x) => x.solo);
  const chosen = pads.find((x) => x.note === padNote);
  return (
    <div className="ds-scroll">
      <div ref={grid} className="ds-grid" role="group" aria-label="Steps" data-owns-arrows style={{ '--n': n } as CSSProperties}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onKeyDown={onKey} onKeyUp={keepStep} aria-describedby="ds-help" onClick={onClick} onContextMenu={onMenu}>
        <p id="ds-help" className="sr-only">Arrow keys move between the steps. Enter turns a step on or off, A makes it an accent, plus and minus change how loud it is, and Space plays the song.</p>
        <div className="ds-head" aria-hidden><span className="ds-hint">Shift-click for an accent</span>{beats.marks.map((m) => <span key={m.at} style={{ gridColumn: m.at + 2 }}>{m.label}</span>)}</div>
        {pads.map((x, i) => (
          <div key={x.note} className={`ds-lane ${x.note === padNote ? 'chosen' : ''} ${x.mute || (soloed && !x.solo) ? 'off' : ''}`}>
            <div className="ds-lane-head">
              <button type="button" className={`ds-lane-name ${press ? 'plays' : ''}`} data-pad={x.note} aria-pressed={x.note === padNote} aria-label={`${x.name}, play and choose`} title={`Hear ${x.name} and show its controls`} onPointerDown={(e) => { if (e.button || !press) return; e.currentTarget.setPointerCapture(e.pointerId); letGo(e); choose(x.note); held.current.set(e.pointerId, press(x.note, STEP_VEL, e.timeStamp || performance.now())); }}
                onContextMenu={(e) => { if (press) { e.preventDefault(); e.stopPropagation(); } }} onPointerUp={letGo} onPointerCancel={letGo} onLostPointerCapture={letGo}
                onClick={(e) => { if (press && e.detail) return; choose(x.note); if (press) press(x.note, STEP_VEL, performance.now())(); else hear(x); }}><span>{x.name}</span>{keys && PAD_KEYS[i] && <kbd>{PAD_KEYS[i].slice(3)}</kbd>}</button>
              <button type="button" className="ms" aria-pressed={x.mute} aria-label={`Mute ${x.name}`} title="Mute" onClick={() => changePad(x.note, { mute: !x.mute })}>M</button>
              <button type="button" className="ms solo" aria-pressed={x.solo} aria-label={`Solo ${x.name}`} title="Solo" onClick={() => changePad(x.note, { solo: !x.solo })}>S</button>
              <MenuButton label={`${x.name} menu`} title="Fill, shift or clear" items={laneItems(x.note)}><IconMore size={14} /></MenuButton>
            </div>
            <Cells note={x.note} name={x.name} steps={laneOf(shown, x.note)} n={n} step={stepTicks(pattern)} beats={beats.of} bpm={bpm} stop={stop.note === x.note ? stop.at : -1} onFocus={setFocus} />
          </div>
        ))}
        {!pads.length && <p className="inst-note">This kit has no pads. Add one, or choose another kit.</p>}
        {addPad && <div className="ds-lane"><button type="button" className="btn ghost ds-add" onClick={addPad}><IconPlus size={13} />Add pad</button></div>}
        <Now pattern={pattern} here={here} />
      </div>
      {chosen && <StepValues key={chosen.note} pattern={pattern} pad={chosen} beats={beats.of} bpm={bpm} edit={edit} />}
      {menu && <MenuPopup items={stepItems(menu.cell)} anchor={menu.anchor} label="Step" onClose={() => setMenu(null)} />}
    </div>
  );
}

/** The steps of one lane. Kept apart so that painting one lane does not draw the others again. */
const Cells = memo(function Cells({ note, name, steps, n, step, beats, bpm, stop, onFocus }: { note: number; name: string; steps: readonly Step[]; n: number; /** Ticks of one. */ step: number; beats: readonly number[]; bpm: number; stop: number; onFocus: (c: Cell) => void }) {
  const at = new Map(steps.map((s) => [s.at, s]));
  return (
    <>
      {Array.from({ length: n }, (_, i) => {
        const s = at.get(i), words = s ? stepWords(s, bpm) : '';
        return (
          <button key={i} type="button" className={`ds-step ${beats[i] % 2 ? 'alt' : ''} ${s ? 'on' : ''} ${s?.roll ? 'roll' : ''} ${s?.ramp ? (s.ramp > 0 ? 'rise' : 'fall') : ''} ${s && isAccent(s) ? 'accent' : ''} ${s && s.prob < 1 ? 'maybe' : ''}`} data-note={note} data-at={i} tabIndex={i === stop ? 0 : -1} aria-pressed={!!s} onFocus={() => onFocus({ note, at: i })}
            aria-label={`${name}, step ${i + 1}${s ? `, ${isAccent(s) ? 'accent' : `velocity ${s.vel}`}${s.prob < 1 ? `, plays ${Math.round(s.prob * 100)}% of the time` : ''}${words && `, ${words}`}` : ''}`} title={words || undefined}
            style={s && ({ '--v': s.vel / 127, '--p': s.prob, '--roll': s.roll, '--shift': s.shift ? s.shift / step : undefined } as CSSProperties)}>{s && (s.pitch || s.pan) ? <i aria-hidden /> : null}</button>
        );
      })}
    </>
  );
});

/** The column that is sounding, on its own so that the grid is not drawn again on every step. */
function Now({ pattern, here }: { pattern: Pattern; here: (tick: number) => PatternBlock | null }) {
  const long = stepTicks(pattern), step = useTransport((s) => {
    if (!s.pos || s.pos.countIn) return -1;
    // The transport tells of a step just before or after it falls.
    const tick = engine.tick + STEP_TICKS / 8, b = here(tick);
    return b ? Math.floor((tick - b.start + (b.lead ?? 0)) / long) % pattern.steps : -1;
  });
  return step < 0 ? null : <i className="ds-now" style={{ '--at': step } as CSSProperties} aria-hidden />;
}
