// How a channel, a section and the song are played. The controls are drawn from what the family of the instrument
// says it has, so an instrument that learns something new shows it here without a change.
import { useMemo, useRef, useState } from 'react';
import { useShows, useStudio } from '../../app/studio';
import { useUpgrade } from '../../app/upgrade';
import { fillParams, formatParam, type ParamDef } from '../../audio/fx/types';
import { soundsOf, suits } from '../../audio/library/assign';
import { infoOf, LIBRARY } from '../../audio/library/catalogue';
import { FAMILY_NAMES } from '../../audio/library/facts';
import type { Family } from '../../audio/library/types';
import { familyOf, paramsFor, presetOf, presetsFor, settingsFor } from '../../audio/performance';
import { SHARED_PARAMS } from '../../audio/performance/params';
import { SHARED_PRESETS, type StylePreset } from '../../audio/performance/presets';
import { NumberField } from '../../components/NumberField';
import { useKeptFocus } from '../../components/useKeptFocus';
import { OLD_SOUND, type PlayStyle } from '../../state/performance';
import { canWrite, choosePreset, chooseSet, chosenSet, newTake, playsOld, resetStyle, setPlayParam, setSectionTouch, usualSet, withoutPlayers, writePerformance } from '../../state/playing';
import { channelName } from '../../state/mixer';
import { isBand, updatePlayback } from '../../state/project';
import { soundProblem } from '../instruments/load';
import { parseValue, tidy } from '../mixer/values';
import { Group, Row } from './Group';
import { useScrub } from './useScrub';

/** What is shown first. The other shared ones are under More. */
const BASIC = new Set(['human', 'tight', 'push', 'swing']);
const NATURAL = 'natural';
const ALL_PRESETS = (Object.keys(FAMILY_NAMES) as Family[]).flatMap(presetsFor);
/** Families that play more than notes can say. */
const BENDING: ReadonlySet<Family> = new Set<Family>(['guitar', 'ukulele', 'bass', 'strings', 'brass', 'woodwind']);

/** A slider whose drag is one undo step. */
function Amount({ label, value, onChange }: { label: string; value: number; onChange: (v: number, gesture: string) => void }) {
  const drag = useRef<string | null>(null), end = () => { drag.current = null; };
  return (
    <span className="insp-amount"><input type="range" min={0} max={200} step={5} value={value} aria-label={label} aria-valuetext={`${value}%`} data-owns-arrows title="Double-click for 100%"
      onPointerDown={() => { drag.current = `${label}-${Date.now()}`; }} onPointerUp={end} onPointerCancel={end} onDoubleClick={() => onChange(100, `${label}-usual`)}
      onChange={(e) => onChange(Number(e.target.value), drag.current ?? label)} /><span className="mono">{value}%</span></span>
  );
}

function Param({ d, value, onChange }: { d: ParamDef; value: number; onChange: (v: number, gesture: string) => void }) {
  return (
    <div className="play-row"><span aria-hidden>{d.name}</span>
      {d.options ? <select className="select" aria-label={d.name} value={Math.round(value)} onChange={(e) => onChange(Number(e.target.value), d.id)}>{d.options.map((o, i) => <option key={o} value={i + d.min}>{o}</option>)}</select>
        : <NumberField label={d.name} value={tidy(d, value)} min={d.min} max={d.max} step={d.step ?? (d.unit === 's' ? 0.1 : 1)} coarse={d.step ?? (d.unit === '%' ? 5 : d.unit === 's' ? 0.1 : 1)} format={(v) => (d.step === 1 && !d.unit ? String(Math.round(v)) : formatParam(d, v))} parse={(t) => parseValue(d, t)} onChange={(v, g) => onChange(tidy(d, v), g)} />}
    </div>
  );
}

/** Style and settings of a channel, or of the song with `channel` null. */
function StyleFields({ channel, family }: { channel: string | null; family: Family | null }) {
  const { api, project: p, toast } = useStudio(), scrub = useScrub(api), studio = useShows('studio'), perf = p.performance!;
  const own: PlayStyle = (channel === null ? perf.song : perf.channels[channel]) ?? {}, values = channel === null ? fillParams(SHARED_PARAMS, { ...SHARED_PRESETS.find((x) => x.id === perf.song.preset)?.params, ...perf.song.params }) : settingsFor(family!, perf.song, own);
  const presets: readonly StylePreset[] = family ? presetsFor(family) : SHARED_PRESETS, defs = family ? paramsFor(family) : SHARED_PARAMS, special = defs.filter((d) => !SHARED_PARAMS.includes(d));
  const inherited = (family ? presetOf(family, perf.song.preset) : undefined) ?? SHARED_PRESETS.find((x) => x.id === (perf.song.preset ?? NATURAL))!;
  const now = own.preset ? presets.find((x) => x.id === own.preset) : inherited;
  const set = (d: ParamDef) => (v: number, gesture: string) => scrub(`play-${channel ?? 'song'}-${d.id}-${gesture}`, (q) => setPlayParam(q, channel, d.id, v));
  const param = (d: ParamDef) => <Param key={d.id} d={d} value={values[d.id]} onChange={set(d)} />;
  const human = SHARED_PARAMS.find((d) => d.id === 'human')!, straight = !p.playback.humanize, keep = useKeptFocus<HTMLDivElement>();
  /** A style that another kind of instrument has. It stays chosen, and does nothing until the instrument fits again. */
  const foreign = own.preset && !now ? ALL_PRESETS.find((x) => x.id === own.preset)?.name ?? 'Unknown style' : null;
  const old = channel === null && perf.song.set === OLD_SOUND, asItWas = !own.preset && (!own.params || (old && own.params.human === 0 && Object.keys(own.params).length === 1));
  return (
    <div className="insp-same" {...keep}>
      <Row label="Style"><select className="select" data-next-focus aria-label={channel === null ? 'Style of the song' : 'Style'} value={own.preset ?? (channel === null ? NATURAL : '')} onChange={(e) => { const id = e.target.value; api.update((q) => choosePreset(q, channel, id || undefined)); }}>
        {channel !== null && <option value="">As the song, {inherited.name}</option>}
        {foreign && <option value={own.preset} disabled>{foreign}, not for this instrument</option>}
        {presets.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select></Row>
      {now ? <p className="insp-note">{now.about}</p> : foreign && <p className="insp-note">{foreign} is a style of another kind of instrument, so nothing of it is heard here. Choose one from the list.</p>}
      {straight && <div className="insp-ask" role="note"><p>Humanise is off for this song, so everything is played exactly in time.</p><button type="button" className="btn" onClick={() => api.update((q) => updatePlayback(q, { humanize: true }))}>Turn it on</button></div>}
      <Row label="Human"><Amount label="Human touch" value={Math.round(values.human)} onChange={set(human)} /></Row>
      {studio && <>
        {defs.filter((d) => BASIC.has(d.id) && d.id !== 'human').map(param)}
        {[...new Set(special.map((d) => d.group ?? 'Playing'))].map((g, i) => <details key={g} className="play-more" open={i < 2}><summary>{g}</summary>{special.filter((d) => (d.group ?? 'Playing') === g).map(param)}</details>)}
        <details className="play-more"><summary>More</summary>{defs.filter((d) => !BASIC.has(d.id) && !special.includes(d)).map(param)}</details>
      </>}
      <div className="play-acts">
        <button type="button" className="btn" title="Plays the whole song once more with the same settings. Small differences fall in other places" onClick={() => { const after = api.update(newTake); toast('This is another take of the whole song', { label: 'Undo', run: () => { api.undoIfLatest(after); } }); }}>New take</button>
        <button type="button" className="btn" disabled={asItWas} onClick={() => api.update((q) => resetStyle(q, channel))}>Reset</button>
      </div>
    </div>
  );
}

/** Which recordings play a channel. Nothing where there is only one answer. */
function Recordings({ channel }: { channel: string }) {
  const { api, project: p, toast } = useStudio(), track = isBand(channel) ? undefined : p.tracks.find((t) => t.id === channel), usual = usualSet(p, channel), chosen = chosenSet(p, channel);
  const other = track?.patch && !(track.patch.type === 'samples' && infoOf(track.patch.set)) ? track.patch : null;
  // A kit belongs on a drum track. One that a track has already is still named.
  const list = LIBRARY.filter((i) => (track ? i.family !== 'drums' || i.id === chosen : suits(channel, i))), home = usual && infoOf(usual)?.family, families = [...new Set(list.map((i) => i.family))].sort((a, b) => Number(b === home) - Number(a === home));
  if ((!list.length && !usual) || (track && track.kind !== 'instrument')) return null;
  const value = other ? 'own' : chosen === OLD_SOUND ? (usual ? OLD_SOUND : '') : chosen ?? '';
  const choose = (v: string) => {
    const after = api.update((q) => chooseSet(q, channel, v || undefined)), patch = soundsOf(after)[channel] ?? null;
    void soundProblem(patch).then((said) => { if (said) toast(said); }, () => { /* playing it says so again */ });
  };
  return (
    <Row label="Recordings"><select className="select" aria-label="Recordings" value={value} onChange={(e) => choose(e.target.value)}>
      {other && <option value="own" disabled>{other.name}</option>}
      <option value="">{usual ? `Usual, ${infoOf(usual)!.name}` : 'Sound of its instrument'}</option>
      {usual && <option value={OLD_SOUND}>Sound from before version 6</option>}
      {families.map((f) => <optgroup key={f} label={FAMILY_NAMES[f]}>{list.filter((i) => i.family === f).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</optgroup>)}
    </select></Row>
  );
}

export function PlayingGroup({ channel }: { channel: string }) {
  const { api, project: p, toast } = useStudio(), [asking, setAsking] = useState(false), keep = useKeptFocus<HTMLDivElement>(), sounds = useMemo(() => soundsOf(p), [p]);
  const track = isBand(channel) ? undefined : p.tracks.find((t) => t.id === channel), instrument = channel === 'chords' ? p.playback.instrument : channel === 'bass' || channel === 'drums' ? channel : track?.instrument ?? 'piano';
  const family = track?.kind === 'drum' && !track.patch ? 'drums' : familyOf({ patches: sounds }, channel, instrument);
  const write = () => {
    const done = writePerformance(api.current(), channel);
    setAsking(false);
    if ('reason' in done) { toast(done.reason); return; }
    const after = api.update(() => done.project);
    toast(`The performance is written into ${done.notes.toLocaleString('en-GB')} ${done.notes === 1 ? 'note' : 'notes'} of ${track?.name ?? 'the track'}`, { label: 'Undo', run: () => { api.undoIfLatest(after); } });
  };
  return (
    <Group title="Playing" about={channelName(p, channel)}>
      <Recordings channel={channel} />
      {p.performance ? <StyleFields channel={channel} family={family} /> : <p className="insp-note">This song is played as it was before version 6. Choose recordings for this track, or change the whole song under Performance.</p>}
      <div className="insp-same" {...keep}>{track && canWrite(p, track) && (asking ? (
        <div className="insp-ask" role="group" aria-label="Write performance into the notes" data-owns-escape onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAsking(false); } }}>
          <p>The notes of {track.name} move to where you hear them, with the strength and length they are played with, and the pedal is drawn where it is used. Notes the player adds become written ones{track.arp ? ', and the arpeggiator is written out' : ''}. {BENDING.has(family) ? 'Bends, slides and swells have no place in the notes and are left out. ' : ''}The style is then set to Natural and the human touch to 0. Where a section repeats, its first time is written. You can undo this.</p>
          <button type="button" className="btn primary" onClick={write}>Write into the notes</button>
          <button type="button" className="btn ghost" onClick={() => setAsking(false)}>Cancel</button>
        </div>
      ) : <button type="button" className="btn" onClick={() => setAsking(true)}>Write performance into the notes…</button>)}</div>
    </Group>
  );
}

export function SongPlaying() {
  const { api, project: p, toast } = useStudio(), upgrade = useUpgrade(), keep = useKeptFocus<HTMLDivElement>();
  const back = () => { const after = api.update(withoutPlayers); toast('This song sounds as it did before version 6.', { label: 'Undo', run: () => { api.undoIfLatest(after); } }); };
  return (
    <Group title="Performance" about="Song"><div className="insp-same" {...keep}>
      {!p.performance ? <>
        <p className="insp-note">This song is played as it was before version 6. Recorded instruments and a human touch can play it instead. Its notes stay as they are.</p>
        <button type="button" className="btn" onClick={upgrade}>Play with the recorded instruments</button>
      </> : <>
        {playsOld(p) ? <>
          <p className="insp-note">Some tracks have recorded instruments. Everything else is played as it was before version 6. The recorded instruments can play all of it. What you chose for single tracks stays.</p>
          <button type="button" className="btn" onClick={upgrade}>Play with the recorded instruments</button>
        </> : <p className="insp-note">For every track that says nothing else.</p>}
        <StyleFields channel={null} family={null} />
        <button type="button" className="btn ghost" title="Takes the recorded instruments and the performance off this song. Instruments you put on tracks yourself stay" onClick={back}>Sound as before version 6</button>
      </>}
    </div></Group>
  );
}

/** How much of the human touch a section gets. */
export function SectionTouch({ sectionId }: { sectionId: string }) {
  const { api, project: p } = useStudio(), scrub = useScrub(api);
  if (!p.performance) return null;
  return <Row label="Human"><Amount label="Human touch in this section" value={Math.round((p.performance.sections[sectionId] ?? 1) * 100)} onChange={(v, g) => scrub(`${sectionId}-${g}`, (q) => setSectionTouch(q, sectionId, v / 100))} /></Row>;
}
