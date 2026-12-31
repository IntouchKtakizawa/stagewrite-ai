import { useState, type ReactNode } from 'react';
import { useStudio } from '../../app/studio';
import { prettySymbol } from '../../components/ui';
import { MODES, noteName, prefersFlats, type ModeId } from '../../music/theory';
import { chosenTs, groupings, groupsLabel, groupUnits, sameTs, TIME_SIGNATURES, tsFullLabel, tsLabel, type TimeSignature } from '../../music/timing';
import { sameKey, setSectionKey } from '../../state/keys';
import { sectionKey, sectionSig, setSectionTimeSignature, setTimeSignature, type Project, type SongKey } from '../../state/project';
import { nearestShift } from '../inspector/song';
import './metre.css';

export type MetreRow = (props: { label: string; children: ReactNode }) => ReactNode;

/** The metres to choose from. One that came in with a file is among them. */
export const metreChoices = (now: TimeSignature): TimeSignature[] => (TIME_SIGNATURES.some((x) => tsLabel(x) === tsLabel(now)) ? TIME_SIGNATURES : [now, ...TIME_SIGNATURES]);

/** Change a metre, and say so when recordings moved along, because that can be off screen. */
export function useMetre() {
  const { api, toast } = useStudio();
  const run = (change: (p: Project) => Project) => {
    const was = api.current(), done = api.update(change), before = new Map(was.clips.map((c) => [c.id, c.start]));
    if (done === was || !done.clips.some((c) => before.has(c.id) && before.get(c.id) !== c.start)) return;
    toast('Recordings after the change moved with the music', { label: 'Undo', run: () => { if (!api.undoIfLatest(done)) toast('The song has changed since then. Use Undo to step back.'); } });
  };
  return {
    setSong: (ts: TimeSignature) => run((now) => setTimeSignature(now, chosenTs(ts))),
    setSection: (id: string, ts: TimeSignature | null) => run((now) => setSectionTimeSignature(now, now.sections.findIndex((s) => s.id === id), ts && chosenTs(ts))),
  };
}

/** A metre, and under it how its beats are grouped where there is more than one usual way. */
function MetreFields({ row: Row, label, value, same, onPick }: { row: MetreRow; label: string; value: TimeSignature | null; same?: TimeSignature; onPick: (ts: TimeSignature | null) => void }) {
  const shown = value ?? same!, ways = value ? groupings(value) : [], now = groupsLabel(groupUnits(shown));
  return (
    <>
      <Row label="Metre"><select className="select" aria-label={label} value={value ? tsLabel(value) : ''} title="Chords stay in their bars. Notes stay where they are"
        onChange={(e) => onPick(metreChoices(shown).find((x) => tsLabel(x) === e.target.value) ?? null)}>
        {same && <option value="">Same as the song, {tsLabel(same)}</option>}{metreChoices(shown).map((x) => <option key={tsLabel(x)}>{tsLabel(x)}</option>)}</select></Row>
      {value && ways.length > 1 && <Row label="Beats"><select className="select" aria-label={`${label}, how its beats are grouped`} value={now} title="Where the beats of a bar fall: beams, slashes, clicks and the band follow them"
        onChange={(e) => { const groups = ways.find((g) => groupsLabel(g) === e.target.value); if (groups) onPick({ num: value.num, den: value.den, groups }); }}>
        {!ways.some((g) => groupsLabel(g) === now) && <option>{now}</option>}{ways.map((g) => <option key={groupsLabel(g)}>{groupsLabel(g)}</option>)}</select></Row>}
    </>
  );
}

export function SongMetre({ row }: { row: MetreRow }) {
  const { project: p } = useStudio(), { setSong } = useMetre();
  return <MetreFields row={row} label="Metre" value={p.timeSig} onPick={(ts) => { if (ts) setSong(ts); }} />;
}

export function SectionMetre({ index, row }: { index: number; row: MetreRow }) {
  const { project: p } = useStudio(), { setSection } = useMetre(), s = p.sections[index];
  return s ? <MetreFields row={row} label="Metre of this section" value={s.timeSig ?? null} same={p.timeSig} onPick={(ts) => setSection(s.id, ts)} /> : null;
}

const MODE_IDS = Object.keys(MODES) as ModeId[];
/** "E♭ Minor", by its own usual name unless Settings asks for one spelling throughout. */
export const keyText = (key: SongKey, forced?: boolean) => `${prettySymbol(noteName(key.tonic, forced ?? prefersFlats(key.tonic, key.mode)))} ${MODES[key.mode].label}`;

/** The key of one section. When it holds music, a new key asks whether the music should move. */
export function SectionKeyFields({ index, row: Row }: { index: number; row: MetreRow }) {
  const { api, project: p, flats, spell } = useStudio();
  const [asked, setAsked] = useState<{ id: string; key: SongKey } | null>(null);
  const s = p.sections[index];
  if (!s) return null;
  const forced = spell ? undefined : flats, now = sectionKey(p, s);
  const set = (key: SongKey | null, semis = 0) => { api.update((q) => setSectionKey(q, q.sections.findIndex((x) => x.id === s.id), key, semis)); setAsked(null); };
  const drums = new Set(p.tracks.filter((t) => t.kind === 'drum').map((t) => t.id));
  const holds = s.chords.length > 0 || Object.entries(s.notes).some(([id, n]) => n.length && !drums.has(id));
  const to = asked?.id === s.id && asked.key.tonic !== now.tonic ? asked.key : null, shown = to ?? (s.key ? now : null), shift = to ? nearestShift(now.tonic, to.tonic) : 0;
  const own = to && sameKey(to, p) ? null : to;
  const pick = (tonic: number) => { const key = { tonic, mode: now.mode }; if (holds && tonic !== now.tonic) setAsked({ id: s.id, key }); else set(key); };
  return (
    <>
      <Row label="Key"><select className="select" aria-label="Key of this section" value={shown ? shown.tonic : ''} onChange={(e) => (e.target.value === '' ? set(null) : pick(Number(e.target.value)))}>
        <option value="">Same as the song, {keyText(p, forced)}</option>
        {Array.from({ length: 12 }, (_, pc) => <option key={pc} value={pc}>{prettySymbol(noteName(pc, forced ?? prefersFlats(pc, now.mode)))}</option>)}</select></Row>
      {to && (
        <div className="key-ask" role="group" aria-label={`Change key of this section to ${keyText(to, forced)}`}>
          <p>Change the key of {s.name} from {keyText(now, forced)} to {keyText(to, forced)}. What should happen to its music?</p>
          <button type="button" className="btn primary" autoFocus onClick={() => set(own, shift)}>Move it {shift > 0 ? 'up' : 'down'} {Math.abs(shift)} {Math.abs(shift) === 1 ? 'semitone' : 'semitones'}</button>
          <button type="button" className="btn" onClick={() => set(own)}>Only change the key</button>
          <button type="button" className="btn ghost" onClick={() => setAsked(null)}>Cancel</button>
        </div>
      )}
      {(s.key || to) && <Row label="Scale"><select className="select" aria-label="Scale of this section" value={now.mode} onChange={(e) => set({ tonic: now.tonic, mode: e.target.value as ModeId })}>{MODE_IDS.map((m) => <option key={m} value={m}>{MODES[m].label}</option>)}</select></Row>}
    </>
  );
}

/** "7/8 (2+3+2), E♭ Minor": what sets this section apart from the song. Empty when nothing does. */
export function ownText(p: Project, index: number, forced?: boolean): string {
  const s = p.sections[index], ts = sectionSig(p, s), key = sectionKey(p, s);
  return [s?.timeSig && !sameTs(ts, p.timeSig) ? tsFullLabel(ts) : '', s?.key && !sameKey(key, p) ? keyText(key, forced) : ''].filter(Boolean).join(', ');
}
