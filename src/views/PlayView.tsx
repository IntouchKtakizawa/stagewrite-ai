import { useState } from 'react';
import { BASS_STYLES, cloneDrums, COMP_STYLES, DRUM_PRESETS, DRUM_VOICES, INSTRUMENTS, STEPS_PER_BAR, type ChordInstrument, type DrumVoice, type Position } from '../audio/engine';
import { BPM_MAX, BPM_MIN } from '../music/theory';
import type { PlaybackSettings, ProjectApi } from '../state/project';
import { Seg, Switch, useMediaQuery } from '../components/ui';

const VOICE_LABEL: Record<DrumVoice, string> = { kick: 'Kick', snare: 'Snare', hat: 'Hat', open: 'Open hat', ride: 'Ride', tom: 'Tom' };

export function PlayView({ api, pos }: { api: ProjectApi; pos: Position | null }) {
  const { project: p, update } = api;
  const pb = p.playback;
  // Phones show 8 steps at a time so each step is large enough to tap reliably.
  const narrow = useMediaQuery('(max-width: 600px)');
  const [page, setPage] = useState<0 | 1>(0);
  const stepsShown = narrow ? 8 : STEPS_PER_BAR;
  const offset = narrow ? page * 8 : 0;

  const set = (patch: Partial<PlaybackSettings>, record = true) => update((prev) => ({ ...prev, playback: { ...prev.playback, ...patch } }), record);
  const toggleStep = (voice: DrumVoice, step: number) => {
    const drums = { ...cloneDrums(pb.drums), [voice]: pb.drums[voice].map((v, i) => (i === step ? !v : v)) };
    set({ drums, drumPreset: 'custom' });
  };
  const playingStep = pos && !pos.countIn ? pos.step : null;

  return (
    <div className="view">
      <header className="view-head">
        <h1>Band</h1>
        <span className="eyebrow">{p.bpm} BPM · 4/4 · {INSTRUMENTS[pb.instrument].label}</span>
      </header>

      <div className="grid-2">
        <section className="card">
          <div className="card-head"><div><h2>Instrument</h2><div className="sub">Who plays the chords</div></div></div>
          <div className="chips wrap" role="group" aria-label="Chord instrument">
            {(Object.keys(INSTRUMENTS) as ChordInstrument[]).map((id) => (
              <button key={id} className="chip" aria-pressed={pb.instrument === id} onClick={() => set({ instrument: id })}>{INSTRUMENTS[id].label}</button>
            ))}
          </div>
          <span className="label" style={{ marginTop: 16 }}>Rhythm</span>
          <Seg value={pb.comp} onChange={(v) => set({ comp: v })} options={COMP_STYLES} label="Chord rhythm" />
          <span className="label" style={{ marginTop: 14 }}>Bass line</span>
          <Seg value={pb.bass} onChange={(v) => set({ bass: v })} options={BASS_STYLES} label="Bass style" />
        </section>

        <section className="card">
          <div className="card-head"><div><h2>Tempo & feel</h2><div className="sub">Swing pushes the off-beats late</div></div></div>
          <label className="field">
            <span className="label">Tempo · <span className="mono">{p.bpm} BPM</span></span>
            <input type="range" min={BPM_MIN} max={BPM_MAX} value={p.bpm} onChange={(e) => update((prev) => ({ ...prev, bpm: Number(e.target.value) }), false)} />
          </label>
          <label className="field" style={{ marginTop: 8 }}>
            <span className="label">Swing · <span className="mono">{Math.round(pb.swing * 100)}%</span></span>
            <input type="range" min={0} max={100} value={Math.round(pb.swing * 100)} onChange={(e) => set({ swing: Number(e.target.value) / 100 }, false)} />
          </label>
          <div style={{ marginTop: 6 }}>
            <Switch label="Humanize" desc="Tiny timing & velocity variations" checked={pb.humanize} onChange={(v) => set({ humanize: v })} />
            <Switch label="Count-in" desc="One bar of clicks before playback" checked={pb.countIn} onChange={(v) => set({ countIn: v })} />
            <Switch label="Metronome" checked={pb.metronome} onChange={(v) => set({ metronome: v })} />
          </div>
        </section>
      </div>

      <section className="card" style={{ marginTop: 14 }}>
        <div className="card-head">
          <div><h2>Drums</h2><div className="sub">Tap steps to make your own beat</div></div>
          <button role="switch" aria-checked={pb.drumsOn} aria-label="Drums" className="switch" onClick={() => set({ drumsOn: !pb.drumsOn })} />
        </div>
        <div className="chips" role="group" aria-label="Drum presets">
          {Object.entries(DRUM_PRESETS).map(([id, d]) => (
            <button key={id} className="chip" aria-pressed={pb.drumPreset === id} onClick={() => set({ drumPreset: id, drumsOn: true, drums: cloneDrums(d.pattern) })}>{d.label}</button>
          ))}
          {pb.drumPreset === 'custom' && <span className="chip chip-status">Custom beat</span>}
        </div>
        {narrow && (
          <div style={{ marginTop: 12 }}>
            <Seg value={page} onChange={setPage} label="Steps shown" options={[
              { value: 0, label: <>Beats 1–2{playingStep !== null && playingStep < 8 && <span className="play-dot" aria-hidden />}</> },
              { value: 1, label: <>Beats 3–4{playingStep !== null && playingStep >= 8 && <span className="play-dot" aria-hidden />}</> },
            ]} />
          </div>
        )}
        <div className={`drum-grid ${narrow ? 'paged' : ''}`} style={{ marginTop: 12, opacity: pb.drumsOn ? 1 : 0.45 }}>
          {DRUM_VOICES.map((v) => (
            <div className="drum-row" key={v} role="group" aria-label={VOICE_LABEL[v]}>
              <span className="name" aria-hidden>{VOICE_LABEL[v]}</span>
              <div className="steps" style={{ gridTemplateColumns: `repeat(${stepsShown}, 1fr)` }}>
                {Array.from({ length: stepsShown }, (_, k) => {
                  const s = offset + k;
                  return (
                    <button key={s} aria-pressed={!!pb.drums[v][s]} aria-label={`${VOICE_LABEL[v]}, step ${s + 1}`}
                      className={`${playingStep === s ? 'cursor' : ''} ${s % 4 === 0 ? 'downbeat' : ''}`} onClick={() => toggleStep(v, s)} />
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <div className="card-head"><div><h2>Mixer</h2></div></div>
        <div className="mixer">
          {(['chords', 'bass', 'drums', 'click'] as const).map((k) => (
            <label className="fader" key={k}>
              <input type="range" min={0} max={100} value={Math.round(pb.mix[k] * 100)} onChange={(e) => set({ mix: { ...pb.mix, [k]: Number(e.target.value) / 100 } }, false)} aria-label={`${k} volume`} />
              <b>{Math.round(pb.mix[k] * 100)}</b>
              <span style={{ textTransform: 'capitalize' }}>{k}</span>
            </label>
          ))}
        </div>
      </section>
    </div>
  );
}
