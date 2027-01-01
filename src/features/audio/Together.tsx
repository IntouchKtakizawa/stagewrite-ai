import { useState } from 'react';
import { setUi, useStudio } from '../../app/studio';
import { isSure, REACH } from '../../audio/analysis/align';
import { analyse } from '../../audio/analysis/run';
import { toMono } from '../../audio/analysis';
import { loadAsset, loadBuffer } from '../../audio/clips/buffers';
import { engine } from '../../audio/engine';
import { NumberField } from '../../components/NumberField';
import { tempoOf } from '../../music/tempo';
import { carryClip, quantiseTogether } from '../../state/clipTiming';
import type { AudioClip } from '../../state/daw';
import { foundHits, hitsIn } from '../../state/hits';
import type { Project } from '../../state/project';
import { audioFile, useAudioFiles } from '../arrange/useAudioFiles';
import { GRIDS } from './grids';

const secondsOf = (asset: string) => audioFile(asset).info?.seconds ?? 0;
const count = (n: number) => `${n} ${n === 1 ? 'recording' : 'recordings'}`;

/** Timing of several recordings at once, by the hits of one of them. */
export function Together({ clips }: { clips: readonly AudioClip[] }) {
  const { api, project: p, toast } = useStudio();
  useAudioFiles(clips.map((c) => c.asset));
  const [chosen, setChosen] = useState(''), [grid, setGrid] = useState(120), [strength, setStrength] = useState(100), [near, setNear] = useState(100), [busy, setBusy] = useState(false);
  const usable = clips.filter((c) => !c.loopLength && audioFile(c.asset).state !== 'missing'), guide = usable.find((c) => c.id === chosen) ?? usable[0], others = usable.filter((c) => c !== guide);
  const trackOf = (c: AudioClip) => p.tracks.find((t) => t.id === c.trackId)?.name;
  const work = async (f: () => Promise<void>) => {
    setBusy(true);
    try { await f(); } catch { toast('The sound could not be analysed.', undefined, true); } finally { setBusy(false); }
  };

  const fit = () => work(async () => {
    const seconds = secondsOf(guide.asset);
    let put = (now: Project) => now;
    if (!hitsIn(guide, seconds).length) {
      const b = await loadAsset(guide.asset, engine.ensure().sampleRate);
      const found = b ? (await analyse(b, { kind: 'attacks', sensitivity: 0.5 })).map((a) => a.at * b.duration) : [];
      put = (now) => foundHits(now, guide.id, found);
    }
    const make = (now: Project) => {
      const x = put(now), lead = x.clips.find((c) => c.id === guide.id);
      return lead ? quantiseTogether(x, usable.map((c) => c.id), lead.id, secondsOf, hitsIn(lead, seconds).map((h) => h.heard), grid, strength / 100) : now;
    };
    const before = api.current(), after = make(before);
    const moved = after.clips.filter((c) => { const was = before.clips.find((x) => x.id === c.id); return was && was.warp !== c.warp; }).length;
    if (!moved) { toast('No hits were found that could be moved.'); return; }
    const done = api.update(() => after);
    toast(`${count(moved)} fitted to the beat`, { label: 'Undo', run: () => { api.undoIfLatest(done); } });
  });

  const lineUp = () => work(async () => {
    const { sampleRate } = engine.ensure(), before = api.current(), tempo = tempoOf(before), lead = await loadBuffer(guide, sampleRate);
    if (!lead) throw new Error('missing');
    const mono = (b: AudioBuffer) => toMono(Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i)));
    const from = mono(lead);
    let after = before;
    const unlike: string[] = [];
    for (const c of others) {
      const b = await loadBuffer(c, sampleRate);
      if (!b) throw new Error('missing');
      const x = mono(b).slice(Math.round(c.offset * sampleRate), Math.round((c.offset + c.length) * sampleRate)), same = new Float32Array(x.length);
      // The guide from the moment this recording begins, and only as much as is heard of it.
      const shift = Math.round((guide.offset + tempo.between(guide.start, c.start)) * sampleRate), first = Math.round(guide.offset * sampleRate), last = Math.min(from.length, Math.round((guide.offset + guide.length) * sampleRate));
      for (let i = Math.max(0, first - shift); i < x.length && i + shift < last; i++) same[i] = from[i + shift];
      const r = await analyse({ channels: [x], rate: sampleRate }, { kind: 'align', guide: same });
      if (!isSure(r)) { unlike.push(c.name); continue; }
      after = carryClip(after, c.id, secondsOf(c.asset), r.pairs.map(({ at, goes }) => ({ at: at + c.offset, goes: at + (goes - at) * (near / 100) + c.offset })));
    }
    if (api.current() !== before) { toast('The song changed in the meantime, so nothing was moved. Try again.'); return; }
    const moved = others.length - unlike.length, left = unlike.length ? ` ${unlike.join(', ')} ${unlike.length === 1 ? 'does' : 'do'} not sound enough like the guide and ${unlike.length === 1 ? 'was' : 'were'} left alone.` : '';
    if (after === before) { toast(left.trim() || 'There is nothing to move.'); return; }
    const done = api.update(() => after);
    toast(`${count(moved)} lined up with the guide.${left}`, { label: 'Undo', run: () => { api.undoIfLatest(done); } });
  });

  return (
    <div className="sm ae" role="region" aria-label="Audio editor" tabIndex={-1}>
      <header className="sm-head"><h2 className="ae-name">{clips.length} recordings are selected</h2><span role="status" className="ae-status">{busy ? 'Working…' : ''}</span></header>
      <div className="sm-body"><div className="sm-main">
        <div className="ae-intro">
          <p>Choose one of them to edit it here. The Edit menu works on all of them.</p>
          <div className="sm-row">{clips.slice(0, 12).map((c) => <button key={c.id} type="button" className="btn ghost" onClick={() => setUi({ clipIds: new Set([c.id]) })}>{c.name}</button>)}</div>
        </div>
        {usable.length < 2 ? <p className="ae-intro">Loops cannot be fitted together. Turn the loop off first.</p> : <div className="sm-groups">
          <section className="sm-panel"><h3>Guide</h3>
            <label className="sm-field"><span>Go by the hits of</span><select className="select" aria-label="Guide recording" value={guide.id} onChange={(e) => setChosen(e.target.value)}>{usable.map((c) => { const t = trackOf(c); return <option key={c.id} value={c.id}>{t && t !== c.name ? `${c.name}, ${t}` : c.name}</option>; })}</select></label>
          </section>
          <section className="sm-panel"><h3>Fit to the beat together</h3>
            <div className="sm-row">
              <label className="sm-field"><span>Grid</span><select className="select" aria-label="Grid to fit to" value={grid} onChange={(e) => setGrid(Number(e.target.value))}>{GRIDS.map(([n, v]) => <option key={v} value={v}>{n}</option>)}</select></label>
              <label className="sm-field"><span>Strength</span><NumberField label="Strength" value={strength} min={5} max={100} coarse={5} onChange={setStrength} format={(v) => `${v}%`} /></label>
              <button type="button" className="btn" disabled={busy} onClick={() => void fit()}>Fit together</button>
            </div>
            <p className="ae-note">For the microphones of one drum kit. All are cut at the same moments and moved alike. Long notes are cut short or repeated.</p>
          </section>
          <section className="sm-panel"><h3>Line up with the guide</h3>
            <div className="sm-row">
              <label className="sm-field"><span>Closeness</span><NumberField label="Closeness" value={near} min={5} max={100} coarse={5} onChange={setNear} format={(v) => `${v}%`} /></label>
              <button type="button" className="btn" disabled={busy} onClick={() => void lineUp()}>Line up</button>
            </div>
            <p className="ae-note">For doubles that sing or play the same part. Hits up to {REACH} seconds apart are matched.</p>
          </section>
        </div>}
      </div></div>
    </div>
  );
}
