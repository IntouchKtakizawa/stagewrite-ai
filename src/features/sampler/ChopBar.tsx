import { useEffect, useMemo, useState } from 'react';
import { soundingRegions, toMono, type TempoEstimate } from '../../audio/analysis';
import { analyse } from '../../audio/analysis/run';
import { NumberField } from '../../components/NumberField';
import { attackSlices, beatSlices, equalSlices, MAX_PADS, slicesFromCuts, type Slice } from '../../state/slices';
import { saidOf } from './library';
import { LEAST } from './make';
import { useFacts, useRested } from './patch';
import type { SoundOnScreen } from './useWave';

type Way = 'marks' | 'attacks' | 'parts' | 'beats' | 'silence';
const WAYS: { id: Way; label: string }[] = [{ id: 'attacks', label: 'At attacks' }, { id: 'parts', label: 'Equal parts' }, { id: 'beats', label: 'On beats' }, { id: 'silence', label: 'Without silence' }];
const PARTS = [4, 8, 16, 32], BEATS = [[0.25, '¼ beat'], [0.5, '½ beat'], [1, '1 beat'], [2, '2 beats'], [4, '4 beats']] as const;

interface Props {
  sound: SoundOnScreen;
  /** The tempo as it is known, and whether that is an estimate. */
  tempo: { bpm: number; estimated: boolean } | null;
  heard: TempoEstimate | null;
  onTempo: (bpm: number) => void;
  /** The cuts as they would be, to draw over the waveform, or null when nothing is being planned. */
  onPlan: (slices: Slice[] | null) => void;
  onChop: (slices: Slice[]) => void;
}

/** Ways to cut a whole sound at once. What it would do is drawn before it is done. */
export function ChopBar({ sound, tempo, heard, onTempo, onPlan, onChop }: Props) {
  const [way, setWay] = useState<Way>('attacks');
  const [sensitivity, setSensitivity] = useState(50), [parts, setParts] = useState(16), [beats, setBeats] = useState(1), [first, setFirst] = useState<number | null>(null), [floor, setFloor] = useState(-48);
  const [planning, setPlanning] = useState(false);
  const { buffer, info } = sound, seconds = info?.seconds ?? 0, firstBeat = first ?? heard?.firstBeat ?? 0;

  const facts = useFacts(info?.id ?? null).sound, cues = useMemo(() => (facts ? saidOf(facts.meta).cues ?? [] : []), [facts]);
  const [bpm, setBpm] = useRested(tempo?.bpm ?? 120, onTempo);

  const [attacks, setAttacks] = useState<{ of: AudioBuffer; sensitivity: number; found: { at: number }[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (way !== 'attacks' || !buffer) return;
    let gone = false;
    // The slider sends many values on its way.
    const t = setTimeout(() => {
      analyse(buffer, { kind: 'attacks', sensitivity: sensitivity / 100 }).then((found) => { if (!gone) { setFailed(false); setAttacks({ of: buffer, sensitivity, found }); } }, () => { if (!gone) setFailed(true); });
    }, 120);
    return () => { gone = true; clearTimeout(t); };
  }, [way, buffer, sensitivity]);

  const slices = useMemo<Slice[] | null>(() => {
    if (way === 'parts') return equalSlices(parts);
    if (way === 'beats') return seconds ? beatSlices(seconds, bpm, firstBeat, beats) : null;
    if (way === 'marks') return seconds ? slicesFromCuts(cues, { least: LEAST / seconds }) : null;
    if (!buffer) return null;
    if (way === 'attacks') return attacks?.of === buffer ? attackSlices(attacks.found, 0.02 / buffer.duration) : null;
    const x = toMono(Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c)));
    return soundingRegions(x, buffer.sampleRate, { floor }).map((r) => ({ start: r.start / x.length, end: r.end / x.length }));
  }, [way, parts, beats, bpm, firstBeat, seconds, buffer, attacks, floor, cues]);
  useEffect(() => { onPlan(planning ? slices : null); }, [planning, slices, onPlan]);
  const plan = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPlanning(true); };

  const waiting = !slices && !failed && !!info, count = slices?.length ?? 0;
  const say = failed ? 'The sound could not be analysed.' : waiting ? 'Listening…' : !count ? (way === 'attacks' ? 'No attacks found. Try more sensitivity, or equal parts.' : way === 'silence' ? 'Nothing is louder than that.' : 'Nothing to cut.') : count > MAX_PADS ? `${count} pieces. Only the first ${MAX_PADS} fit on pads.` : null;
  return (
    <div className="sm-chop" role="group" aria-label="Cut into pads">
      <label className="sm-field"><span>Cut</span>
        <select className="select" value={way} onChange={(e) => plan(setWay)(e.target.value as Way)}>{cues.length > 0 && <option value="marks">At its markers</option>}{WAYS.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}</select>
      </label>
      {way === 'attacks' && <label className="sm-field"><span>Sensitivity</span><input type="range" min={0} max={100} value={sensitivity} data-owns-arrows onChange={(e) => plan(setSensitivity)(Number(e.target.value))} aria-valuetext={`${sensitivity} percent`} /></label>}
      {way === 'parts' && <label className="sm-field"><span>Parts</span><select className="select" value={parts} onChange={(e) => plan(setParts)(Number(e.target.value))}>{PARTS.map((n) => <option key={n} value={n}>{n}</option>)}</select></label>}
      {way === 'beats' && (
        <>
          <label className="sm-field"><span>Every</span><select className="select" value={beats} onChange={(e) => plan(setBeats)(Number(e.target.value))}>{BEATS.map(([n, t]) => <option key={n} value={n}>{t}</option>)}</select></label>
          <span className="sm-field"><span>{!tempo ? 'Tempo, not known' : tempo.estimated ? 'Tempo, estimated' : 'Tempo'}</span><NumberField value={bpm} min={20} max={400} step={0.01} coarse={1} label="Tempo of the sound in beats a minute" format={(v) => String(Math.round(v * 100) / 100)} onChange={(v) => { setBpm(v); setPlanning(true); }} /></span>
          <span className="sm-field"><span>First beat</span><NumberField value={Math.round(firstBeat * 1000) / 1000} min={0} max={Math.max(0, seconds)} step={0.001} coarse={0.005} label="First beat, in seconds" format={(v) => `${v.toFixed(3)} s`} parse={(t) => { const n = parseFloat(t); return Number.isFinite(n) ? n : null; }} onChange={plan(setFirst)} /></span>
        </>
      )}
      {way === 'silence' && <span className="sm-field"><span>Quieter than</span><NumberField value={floor} min={-80} max={-12} label="Silence is quieter than, in decibels" format={(v) => `${v} dB`} parse={(t) => { const n = parseFloat(t.replace('−', '-')); return Number.isFinite(n) ? n : null; }} onChange={plan(setFloor)} /></span>}
      <button type="button" className="btn primary" disabled={!count || waiting} onClick={() => { if (slices) { onChop(slices); setPlanning(false); } }}>{count ? `Cut into ${Math.min(count, MAX_PADS)}` : 'Cut'}</button>
      <span className="sm-say" role="status">{say}</span>
    </div>
  );
}
