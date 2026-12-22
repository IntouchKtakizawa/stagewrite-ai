import { useEffect, useRef } from 'react';
import { engine } from '../audio/engine';
import { BPM_MAX, BPM_MIN, chordSymbol, clampBpm, MODES, noteName } from '../music/theory';
import { barBeat, pulsesPerBar, ticksToSeconds, TIME_SIGNATURES, tsLabel } from '../music/timing';
import { ChordName, prettySymbol } from '../components/ui';
import { MenuButton } from '../components/Menu';
import { NumberField } from '../components/NumberField';
import { IconLoop, IconMetronome, IconPlay, IconStop, IconToStart } from '../components/Icons';
import { setTimeSignature, transposeSong } from '../state/project';
import { keyLabel } from './commands';
import { useAudition } from './audition';
import { setPlayScope, usePlayhead, useTransport } from './transport';
import { useStudio } from './studio';

const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

/** Position display, written straight to the DOM on every frame. */
function Counter({ bpm }: { bpm: number }) {
  const { project: p } = useStudio();
  const bars = useRef<HTMLSpanElement>(null);
  const time = useRef<HTMLSpanElement>(null);
  usePlayhead((tick) => {
    const b = barBeat(tick, p.timeSig);
    if (bars.current) bars.current.textContent = `${String(b.bar).padStart(3, ' ')}.${b.beat}.${b.sixteenth}`;
    if (time.current) time.current.textContent = clock(ticksToSeconds(tick, bpm));
  });
  return (
    <div className="lcd-cell lcd-position" title="Bar, beat, sixteenth">
      <span ref={bars} className="lcd-big">1.1.1</span>
      <span ref={time} className="lcd-small">0:00.0</span>
    </div>
  );
}

function NowChord() {
  const { project, flats, spell } = useStudio();
  // While an idea is being auditioned, name the chords that are heard, not the ones they would replace.
  const heard = useAudition((a) => a?.project);
  const p = heard ?? project;
  const chord = useTransport((s) => (s.pos && s.pos.chordIndex >= 0 ? p.sections[s.pos.sectionIndex]?.chords[s.pos.chordIndex] : undefined));
  const section = useTransport((s) => (s.pos && s.pos.sectionIndex >= 0 ? p.sections[s.pos.sectionIndex]?.name : undefined));
  const loading = useTransport((s) => s.status === 'loading');
  const active = p.sections[p.activeSection];
  const shown = chord ?? active?.chords[0];
  return (
    <div className="lcd-cell lcd-chord">
      <span className="lcd-big">{shown ? <ChordName symbol={chordSymbol(shown, flats, spell)} /> : '–'}</span>
      <span className="lcd-small">{loading ? 'Loading sounds' : heard ? 'Audition' : section ?? active?.name}</span>
    </div>
  );
}

function BeatLights() {
  const { project: p } = useStudio();
  const beat = useTransport((s) => (s.pos ? s.pos.beat : -1));
  const count = useTransport((s) => !!s.pos?.countIn);
  return <div className="beats" aria-hidden>{Array.from({ length: pulsesPerBar(p.timeSig) }, (_, b) => <i key={b} className={b === beat ? (count ? 'count' : 'on') : ''} />)}</div>;
}

function Meter() {
  const bar = useRef<HTMLElement>(null);
  const playing = useTransport((s) => s.status === 'playing');
  useEffect(() => {
    if (!playing) { if (bar.current) bar.current.style.transform = 'scaleX(0)'; return; }
    let raf = 0, held = 0;
    const buf = new Float32Array(1024);
    const draw = () => {
      engine.analyser?.getFloatTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v));
      held = Math.max(peak, held * 0.92);
      if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, Math.max(0, 1 + (20 * Math.log10(held || 1e-4)) / 48))})`;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
  return <div className="meter" aria-hidden><i ref={bar} /></div>;
}

export function TransportBar({ onStart }: { onStart: () => void }) {
  const { project: p, api, flats, togglePlay } = useStudio();
  const { update } = api;
  const status = useTransport((s) => s.status);
  const scope = useTransport((s) => s.scope);
  const pb = p.playback;
  const toggle = (k: 'loop' | 'metronome') => update((prev) => ({ ...prev, playback: { ...prev.playback, [k]: !prev.playback[k] } }));
  const running = status !== 'stopped';

  return (
    <div className="transport" role="region" aria-label="Transport">
      <div className="transport-buttons">
        <button className="t-btn" aria-label="Go to start" title={`Go to start (${keyLabel('Enter')})`} onClick={onStart}><IconToStart size={18} /></button>
        <button className={`t-btn play ${running ? 'on' : ''} ${status}`} aria-label={running ? 'Stop' : 'Play'} title={`${running ? 'Stop' : 'Play'} (Space)`} onClick={togglePlay}>
          {running ? <IconStop size={18} /> : <IconPlay size={20} />}
        </button>
        <button className={`t-btn ${pb.loop ? 'on' : ''}`} aria-pressed={pb.loop} aria-label="Loop" title={`Loop (${keyLabel('L')})`} onClick={() => toggle('loop')}><IconLoop size={18} /></button>
        <button className={`t-btn wide-only ${pb.metronome ? 'on' : ''}`} aria-pressed={pb.metronome} aria-label="Metronome" title={`Metronome (${keyLabel('K')})`} onClick={() => toggle('metronome')}><IconMetronome size={18} /></button>
      </div>

      <div className="lcd">
        <Counter bpm={p.bpm} />
        <NowChord />
        <div className="lcd-cell lcd-tempo">
          <NumberField className="lcd-big" label="Tempo" value={p.bpm} min={BPM_MIN} max={BPM_MAX} onChange={(v, key) => update((prev) => ({ ...prev, bpm: clampBpm(v) }), { key })} />
          <span className="lcd-small">BPM</span>
        </div>
        <div className="lcd-cell lcd-meter">
          <MenuButton className="lcd-btn lcd-big" label={`Time signature, ${tsLabel(p.timeSig)}`} items={TIME_SIGNATURES.map((ts) => ({ id: tsLabel(ts), label: tsLabel(ts), checked: tsLabel(ts) === tsLabel(p.timeSig), run: () => update((prev) => setTimeSignature(prev, ts)) }))}>{tsLabel(p.timeSig)}</MenuButton>
          <span className="lcd-small">Time</span>
        </div>
        <div className="lcd-cell lcd-key">
          <MenuButton className="lcd-btn lcd-big" label={`Key, ${noteName(p.tonic, flats)} ${MODES[p.mode].label}. Changing it transposes the song`}
            items={Array.from({ length: 12 }, (_, pc) => ({ id: String(pc), label: `${prettySymbol(noteName(pc, flats))} ${MODES[p.mode].label}`, checked: pc === p.tonic, run: () => update((prev) => { const up = (pc - prev.tonic + 12) % 12; return transposeSong(prev, up > 6 ? up - 12 : up); }) }))}>
            {prettySymbol(noteName(p.tonic, flats))}
          </MenuButton>
          <span className="lcd-small">{MODES[p.mode].label}</span>
        </div>
        <BeatLights />
      </div>

      <div className="transport-end">
        <div className="seg scope" role="group" aria-label="Play">
          <button aria-pressed={scope === 'song'} onClick={() => setPlayScope('song')}>Song</button>
          <button aria-pressed={scope === 'section'} onClick={() => setPlayScope('section')}>Section</button>
        </div>
        <Meter />
      </div>
    </div>
  );
}
