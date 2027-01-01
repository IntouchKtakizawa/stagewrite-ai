// How single written notes are played: in the inspector and in the piano roll, for the notes that are selected.
import { useStudio } from '../../app/studio';
import { NumberField } from '../../components/NumberField';
import { soundOfTrack } from '../../audio/library/assign';
import { infoOf } from '../../audio/library/catalogue';
import { ARTICULATION_NAMES } from '../../audio/library/facts';
import { ARTICULATIONS, type Articulation, type NoteTouch } from '../../state/performance';
import { STROKES } from '../../state/playing';
import type { NoteEvent } from '../../music/notes';
import type { Track } from '../../state/project';
import { pitchName } from '../pianoroll/names';
import { Row } from './Group';

/** Take out of a note what is undefined, so that the performance decides it again. */
const touched = (n: NoteEvent, change: NoteTouch): NoteEvent => Object.fromEntries(Object.entries({ ...n, ...change }).filter(([, v]) => v !== undefined)) as unknown as NoteEvent;

/** Nothing for a track whose sound has no choice to make. */
export function TouchFields({ track, notes, onChange }: { track: Track; notes: readonly NoteEvent[]; onChange: (gesture: string, change: (n: NoteEvent) => NoteEvent) => void }) {
  const { project: p, flats } = useStudio(), patch = soundOfTrack(p, track), info = patch?.type === 'samples' ? infoOf(patch.set) : undefined;
  if (!notes.length) return null;
  const same = <T,>(get: (n: NoteEvent) => T): T | 'mixed' => { const v = get(notes[0]); return notes.every((n) => get(n) === v) ? v : 'mixed'; };
  const art = same((n) => n.art), string = same((n) => n.string), stroke = same((n) => n.stroke), human = notes.map((n) => Math.round((n.human ?? 1) * 100)), low = Math.min(...human), high = Math.max(...human);
  const given = new Set(notes.flatMap((n) => n.art ?? [])), arts = ARTICULATIONS.filter((a) => given.has(a) || info?.articulations.includes(a));
  const strokes = info && STROKES[info.family], strings = info?.strings ?? [];
  const choose = (label: string, value: string | number | undefined, options: [value: string | number, name: string][], pick: (v: string) => NoteTouch) => (
    <Row label={label}><select className="select" aria-label={label} value={value ?? ''} onChange={(e) => { const change = pick(e.target.value); onChange(`touch-${label}`, (n) => touched(n, change)); }}>
      {value === 'mixed' && <option value="mixed" disabled>Different</option>}<option value="">The player decides</option>{options.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
    </select></Row>
  );
  return (
    <>
      {(arts.length > 1 || given.size > 0) && choose('Played', art, arts.map((a) => [a, ARTICULATION_NAMES[a]]), (v) => ({ art: (v || undefined) as Articulation | undefined }))}
      {strings.length > 1 && choose('String', string, strings.map((open, i) => [i, `${strings.length - i}, ${pitchName(open, flats)}`]), (v) => ({ string: v === '' ? undefined : Number(v) }))}
      {strokes && choose('Stroke', stroke, [['down', strokes.down], ['up', strokes.up]], (v) => ({ stroke: (v || undefined) as NoteTouch['stroke'] }))}
      {p.performance && <Row label="Human"><NumberField label="Human touch of these notes" value={low} min={0} max={200 - (high - low)} coarse={5} format={(v) => (low === high ? `${v}%` : `${v}% to ${v + high - low}%`)}
        onChange={(v, g) => onChange(g, (n) => { const to = Math.round((n.human ?? 1) * 100) + v - low; return touched(n, { human: to === 100 ? undefined : to / 100 }); })} /></Row>}
    </>
  );
}
