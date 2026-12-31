import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { engine } from '../../audio/engine';
import { BASS_STYLES, COMP_STYLES, DRUM_PRESETS, DRUM_VOICES, fitDrums, INSTRUMENTS, type BassStyle, type ChordInstrument, type CompStyle, type DrumPattern, type DrumVoice } from '../../audio/presets';
import { useStudio, useUi } from '../../app/studio';
import { useTransport } from '../../app/transport';
import { MenuButton, type MenuItem } from '../../components/Menu';
import { NumberField } from '../../components/NumberField';
import { IconMore } from '../../components/Icons';
import { useMediaQuery } from '../../components/ui';
import { sameTs, stepsPerBar, tsLabel } from '../../music/timing';
import { playsPads, sectionSig } from '../../state/schema';
import { isBand, updatePlayback, type PlaybackSettings } from '../../state/project';
import { clearVoice, fillChoices, fillVoice, paint, shiftVoice, stepInfo, stepPages } from './steps';
import { DrumStudio } from './DrumStudio';
import './band.css';

const VOICE_LABEL: Record<DrumVoice, string> = { kick: 'Kick', snare: 'Snare', hat: 'Hat', open: 'Open hat', ride: 'Ride', tom: 'Tom' };
/** Cymbals on top and kick at the bottom, as in a drum machine and on a drum staff. */
const ROWS: DrumVoice[] = [...DRUM_VOICES].reverse();

async function hear(voice: DrumVoice) {
  // The sample may not be loaded yet, and the engine skips a hit it has no sound for.
  await engine.preloadNotes([{ tick: 0, dur: 1, pitch: 0, vel: 1, channel: 'drums', instrument: 'drums', drum: voice }]);
  engine.playDrum(voice, engine.ensure().currentTime + 0.01);
}

/** The column that is sounding. On its own, so the grid is not drawn again on every step. */
function NowColumn({ from, to }: { from: number; to: number }) {
  const step = useTransport((s) => (s.pos && !s.pos.countIn ? s.pos.step : -1));
  if (step < from || step >= to) return null;
  return <i className="step-now" style={{ gridColumn: step - from + 2, gridRow: '1 / -1' }} aria-hidden />;
}
function PageDot({ from, to }: { from: number; to: number }) {
  const here = useTransport((s) => !!s.pos && !s.pos.countIn && s.pos.step >= from && s.pos.step < to);
  return here ? <i className="here" aria-hidden /> : null;
}

/** The drums of the band, or the drum studio while a drum track is chosen. */
export function DrumEditor() {
  const { track } = useStudio();
  const band = useUi((s) => isBand(s.trackId));
  return track && playsPads(track) && !band ? <DrumStudio key={track.id} track={track} /> : <BandDrums />;
}

function BandDrums() {
  const { api, project: p, section } = useStudio();
  const pb = p.playback;
  const ts = p.timeSig;
  const phone = useMediaQuery('(max-width: 767px)');
  const steps = stepsPerBar(ts);
  const here = sectionSig(p, section), played = stepsPerBar(here);
  const paged = phone && steps > 8;
  const pages = stepPages(ts);
  const [pageAt, setPage] = useState(0);
  // The metre can change while a later page is open.
  const page = Math.min(pageAt, pages.length - 1);
  const { from, to } = paged ? pages[page] : { from: 0, to: steps };
  const info = stepInfo(ts).slice(from, to);

  const set = (patch: Partial<PlaybackSettings>, key?: string) => api.update((prev) => updatePlayback(prev, patch), { key });
  const setDrums = (drums: DrumPattern) => { if (drums !== pb.drums) set({ drums, drumPreset: 'custom', drumsOn: true }); };

  // ---------- painting ----------
  const grid = useRef<HTMLDivElement>(null);
  const stroke = useRef<{ on: boolean; voice: DrumVoice; step: number; pattern: DrumPattern } | null>(null);
  /** The pattern while a stroke is being drawn; written once, when the pointer is released. */
  const [draft, setDraft] = useState<DrumPattern | null>(null);
  const shown = draft ?? pb.drums;
  const [focus, setFocus] = useState<{ voice: DrumVoice; step: number }>({ voice: 'kick', step: 0 });

  const cellAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('.step');
    return el && grid.current?.contains(el) ? { voice: el.dataset.voice as DrumVoice, step: Number(el.dataset.step) } : null;
  };
  const down = (e: PointerEvent) => {
    const c = cellAt(e.clientX, e.clientY);
    if (e.button || !c || !(e.target as Element).closest('.step')) return;
    grid.current!.setPointerCapture(e.pointerId);
    const on = !pb.drums[c.voice][c.step];
    const pattern = paint(pb.drums, c.voice, c.step, c.step, on);
    stroke.current = { on, ...c, pattern };
    setDraft(pattern);
    setFocus(c);
    if (on && !engine.playing) void hear(c.voice);
  };
  const move = (e: PointerEvent) => {
    const s = stroke.current;
    const c = s && cellAt(e.clientX, e.clientY);
    if (!s || !c || (c.voice === s.voice && c.step === s.step)) return;
    s.pattern = paint(s.pattern, c.voice, c.voice === s.voice ? s.step : c.step, c.step, s.on);
    s.voice = c.voice; s.step = c.step;
    setDraft(s.pattern);
  };
  const up = () => { if (stroke.current) setDrums(stroke.current.pattern); stroke.current = null; setDraft(null); };
  const cancel = () => { stroke.current = null; setDraft(null); };

  const focusCell = useRef(false);
  useEffect(() => {
    if (!focusCell.current) return;
    focusCell.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-voice="${focus.voice}"][data-step="${focus.step}"]`)?.focus();
  }, [focus]);
  const onKey = (e: KeyboardEvent) => {
    if (e.altKey || e.metaKey || e.ctrlKey || !(e.target as Element).closest('.step')) return;
    const dx = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0, dy = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    const step = e.key === 'Home' ? 0 : e.key === 'End' ? steps - 1 : focus.step + dx;
    const row = ROWS.indexOf(focus.voice) + dy;
    if (step === focus.step && !dy) return;
    e.preventDefault();
    if (step < 0 || step >= steps || !ROWS[row]) return;
    if (paged) setPage(pages.findIndex((x) => step >= x.from && step < x.to));
    focusCell.current = true;
    setFocus({ voice: ROWS[row], step });
  };
  const tabStop = focus.step >= from && focus.step < to ? focus : { voice: focus.voice, step: from };

  const voiceItems = (v: DrumVoice): MenuItem[] => [
    ...(phone ? [{ id: 'hear', label: 'Play the sound', run: () => { void hear(v); } }] : []),
    ...fillChoices(ts).map((f, i): MenuItem => ({ id: `${f.every}/${f.offset}`, label: f.label, rule: phone && i === 0, run: () => setDrums(fillVoice(pb.drums, v, f.every, f.offset)) })),
    { id: 'later', label: 'Shift one step later', rule: true, run: () => setDrums(shiftVoice(pb.drums, v, 1)) },
    { id: 'earlier', label: 'Shift one step earlier', run: () => setDrums(shiftVoice(pb.drums, v, -1)) },
    { id: 'clear', label: 'Clear', rule: true, disabled: !pb.drums[v].some(Boolean), hint: pb.drums[v].some(Boolean) ? undefined : 'Already empty', run: () => setDrums(clearVoice(pb.drums, v)) },
  ];

  /** Chord and bass players. Phones show them after the grid, which is what the page is for. */
  const accompaniment = (
    <>
        <label className="band-field">Chords
          <select className="select" value={pb.instrument} aria-label="Chord instrument" onChange={(e) => set({ instrument: e.target.value as ChordInstrument })}>
            {(Object.keys(INSTRUMENTS) as ChordInstrument[]).map((id) => <option key={id} value={id}>{INSTRUMENTS[id].label}</option>)}
          </select>
        </label>
        <label className="band-field">Rhythm
          <select className="select" value={pb.comp} aria-label="Chord rhythm" onChange={(e) => set({ comp: e.target.value as CompStyle })}>{COMP_STYLES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
        </label>
        <label className="band-field">Bass line
          <select className="select" value={pb.bass} aria-label="Bass line" onChange={(e) => set({ bass: e.target.value as BassStyle })}>{BASS_STYLES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</select>
        </label>
    </>
  );

  return (
    <div className="band">
      <div className="band-bar" role="group" aria-label="Band settings">
        <label className="band-field toggle"><button type="button" role="switch" className="switch" aria-checked={pb.drumsOn} aria-label="Drums" onClick={() => set({ drumsOn: !pb.drumsOn })} />Drums</label>
        <label className="band-field toggle"><button type="button" role="switch" className="switch" aria-checked={pb.humanize} aria-label="Humanise" title="Small differences in timing and loudness" onClick={() => set({ humanize: !pb.humanize })} />Humanise</label>
        <label className="band-field">Beat
          <select className="select" value={pb.drumPreset in DRUM_PRESETS ? pb.drumPreset : 'custom'} aria-label="Beat" onChange={(e) => { const d = DRUM_PRESETS[e.target.value]; if (d) set({ drumPreset: e.target.value, drumsOn: true, drums: fitDrums(d.pattern, steps) }); }}>
            {!(pb.drumPreset in DRUM_PRESETS) && <option value="custom">Custom beat</option>}
            {Object.entries(DRUM_PRESETS).map(([id, d]) => <option key={id} value={id}>{d.label}</option>)}
          </select>
        </label>
        <span className="band-field">Swing<NumberField label="Swing" value={Math.round(pb.swing * 100)} min={0} max={100} format={(v) => `${v}%`} onChange={(v, key) => set({ swing: v / 100 }, key)} /></span>
        {!phone && <><span className="band-sep" aria-hidden />{accompaniment}</>}
      </div>

      {!sameTs(here, ts) && <p className="band-note">{section.name} is in {tsLabel(here)}, and this pattern is in {tsLabel(ts)}. {played < steps ? `There, the first ${played} steps are played.` : played > steps ? `There, the pattern starts again after ${steps} steps to fill the bar.` : 'There, all of it is played.'}</p>}
      <div className={`steps-wrap ${pb.drumsOn ? '' : 'off'}`}>
        {paged && (
          <div className="seg step-pages" role="group" aria-label="Beats shown">
            {pages.map((x, i) => <button key={x.from} type="button" aria-pressed={i === page} onClick={() => setPage(i)}>{pages.length > 3 ? i + 1 : x.label}<PageDot from={x.from} to={x.to} /></button>)}
          </div>
        )}
        <div ref={grid} className="steps-grid" role="group" aria-label="Drum steps" data-owns-arrows style={{ '--n': to - from } as CSSProperties}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onKeyDown={onKey}>
          {info.map((s) => s.first && <span key={`b${s.step}`} className="step-beat" style={{ gridColumn: s.step - from + 2, gridRow: 1 }} aria-hidden>{s.beat}</span>)}
          {ROWS.map((v, r) => (
            <div key={v} className="voice" style={{ gridRow: r + 2 }}>
              {phone
                ? <MenuButton className="voice-name" label={`${VOICE_LABEL[v]} menu`} items={voiceItems(v)}>{VOICE_LABEL[v]}</MenuButton>
                : <><button type="button" className="voice-name" title={`Hear the ${VOICE_LABEL[v].toLowerCase()}`} onClick={() => { void hear(v); }}>{VOICE_LABEL[v]}</button><MenuButton label={`${VOICE_LABEL[v]} menu`} title="Fill, shift or clear" items={voiceItems(v)}><IconMore size={15} /></MenuButton></>}
            </div>
          ))}
          {ROWS.map((v, r) => info.map((s) => (
            <button key={`${v}${s.step}`} type="button" data-voice={v} data-step={s.step} aria-pressed={!!shown[v][s.step]} aria-label={`${VOICE_LABEL[v]}, step ${s.step + 1}`} tabIndex={tabStop.voice === v && tabStop.step === s.step ? 0 : -1}
              className={`step ${s.beat % 2 ? '' : 'alt'} ${shown[v][s.step] ? 'on' : ''} ${s.step % 4 === 0 ? 'strong' : ''}`} style={{ gridColumn: s.step - from + 2, gridRow: r + 2 }}
              onFocus={() => setFocus({ voice: v, step: s.step })}
              // Pointer presses are handled by the grid; this is for the keyboard and screen readers.
              onClick={(e) => { if (e.detail === 0) setDrums(paint(pb.drums, v, s.step, s.step, !pb.drums[v][s.step])); }} />
          )))}
          <NowColumn from={from} to={to} />
        </div>
      </div>
      {phone && <div className="band-bar band-more" role="group" aria-label="Chords and bass">{accompaniment}</div>}
    </div>
  );
}
