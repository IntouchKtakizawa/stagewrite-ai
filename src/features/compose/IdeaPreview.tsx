import { chordSpans } from '../../music/compose/scale';
import { barTicks } from '../../music/timing';
import { sectionSig } from '../../state/schema';
import { chordFunction, chordSymbol, type ChordFunction } from '../../music/theory';
import { Sym } from '../../components/Sym';
import { useNames } from '../../app/names';
import { useStudio } from '../../app/studio';
import { isChordIdea, place, sectionIndex, type ComposeRequest, type Idea, type Placing } from './ideas';

const W = 256;
const TINT: Record<ChordFunction, string> = { tonic: 'tonic', subdominant: 'subdominant', dominant: 'dominant', borrowed: 'borrowed', secondary: 'secondary', chromatic: 'chromatic' };

/** A drawing of the idea itself, to scale: every note or chord that would be written, and faintly what stays. */
export function IdeaPreview({ request: r, idea, placing }: { request: ComposeRequest; idea: Idea; placing: Placing }) {
  const { project: p } = useStudio(), { key, flats, spell } = useNames();
  const bar = barTicks(sectionSig(p, p.sections[sectionIndex(p, r.sectionId)]));
  if (isChordIdea(idea)) {
    const chords = idea.chords.map((c) => ({ ...c, id: c.id ?? '' }));
    const spans = chordSpans(chords), total = Math.max(bar, spans.at(-1)?.end ?? 0);
    // Four bars to a row keeps the names readable however long the section is.
    const row = Math.max(bar * 4, bar), rows = Math.ceil(total / row);
    return (
      <div className="cmp-chords" aria-hidden>
        {Array.from({ length: rows }, (_, k) => (
          <div key={k} className="cmp-chord-row">
            {spans.flatMap((s, i) => {
              const from = Math.max(s.start, k * row), to = Math.min(s.end, (k + 1) * row);
              if (to <= from) return [];
              const name = chordSymbol(chords[i], flats, spell);
              return [<span key={i} data-fn={TINT[chordFunction(chords[i], key.tonic, key.mode)]} data-kept={!idea.fresh[i]} style={{ left: `${((from - k * row) / row) * 100}%`, width: `${((to - from) / row) * 100}%` }}>{from === s.start && <Sym symbol={name} />}</span>];
            })}
          </div>
        ))}
      </div>
    );
  }
  const { stay, add } = place(p, r, idea, placing);
  const start = Math.floor(idea.range.start / bar) * bar, end = Math.max(start + bar, Math.ceil(idea.range.end / bar) * bar);
  const near = stay.filter((n) => n.start < end && n.start + n.dur > start);
  const pitches = [...add, ...near].map((n) => n.pitch);
  const lo = Math.min(...pitches) - 1, hi = Math.max(...pitches) + 1, H = 44;
  const h = Math.min(5, H / (hi - lo + 1)), x = (t: number) => ((Math.max(start, Math.min(end, t)) - start) / (end - start)) * W;
  const y = (pitch: number) => (H - h) * (1 - (pitch - lo) / Math.max(1, hi - lo));
  const at = p.tracks.findIndex((t) => t.id === r.trackId);
  const note = (n: { start: number; dur: number; pitch: number }) => ({ x: x(n.start), y: y(n.pitch), width: Math.max(1.5, x(n.start + n.dur) - x(n.start) - 0.75), height: h });
  const spans = chordSpans(p.sections[sectionIndex(p, r.sectionId)]?.chords ?? []);
  return (
    <svg className="cmp-notes" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden style={{ '--c': `var(--track-${(at < 0 ? p.tracks.length : at) % 8})` } as React.CSSProperties}>
      {spans.filter((s) => s.start > start && s.start < end && s.start % bar).map((s) => <line key={s.start} className="beat" x1={x(s.start)} x2={x(s.start)} y1={0} y2={H} />)}
      {Array.from({ length: Math.round((end - start) / bar) - 1 }, (_, i) => <line key={i} x1={x(start + (i + 1) * bar)} x2={x(start + (i + 1) * bar)} y1={0} y2={H} />)}
      {near.map((n) => <rect key={n.id} className="stay" {...note(n)} />)}
      {add.map((n, i) => <rect key={i} {...note(n)} />)}
    </svg>
  );
}
