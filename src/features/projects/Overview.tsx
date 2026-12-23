import type { Project } from '../../state/schema';
import { factsOf } from './facts';

const W = 1000, H = 24, TOP = 14, GAP = 5;

/** The form of a song at a glance: its sections in order, each repeat a little apart, and where the tracks play. */
export function Overview({ song }: { song: Project }) {
  const { blocks, lanes, total } = factsOf(song);
  const x = (tick: number) => (total ? (tick / total) * W : 0);
  const y = lanes.length ? 0 : (H - TOP) / 2;
  return (
    <svg className="pj-overview" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
      {blocks.map((b, i) => Array.from({ length: b.repeat }, (_, r) => {
        const from = x(b.start + r * b.length), w = x(b.length);
        return <rect key={`${i}-${r}`} x={from} y={y} width={Math.max(2, w - (r === b.repeat - 1 ? GAP : GAP / 3))} height={TOP} fill={`var(--track-${b.colour})`} opacity={r ? 0.45 : 0.8} />;
      }))}
      {lanes.map((l, i) => l.spans.map((s) => <rect key={`${i}-${s.start}`} x={x(s.start)} y={TOP + 2 + i * 3} width={Math.max(2, x(s.length) - GAP)} height={2} fill="var(--muted)" />))}
    </svg>
  );
}

/** The same form, written out: every section with its length. Choosing one plays from there. */
export function Structure({ song, onPlayFrom }: { song: Project; onPlayFrom?: (tick: number) => void }) {
  const { blocks } = factsOf(song);
  return (
    <ol className="pj-structure">
      {blocks.map((b, i) => {
        const s = song.sections[i];
        const body = (
          <>
            <span className="pj-swatch" style={{ background: `var(--track-${b.colour})` }} aria-hidden />
            <span className="pj-structure-name">{s.name}</span>
            <span className="mono">{b.repeat > 1 ? `${s.bars} × ${b.repeat}` : s.bars}</span>
          </>
        );
        return <li key={s.id}>{onPlayFrom && song.sections.some((q) => q.chords.length)
          ? <button type="button" title={`Play from ${s.name}`} aria-label={`Play from ${s.name}, ${s.bars} bars${b.repeat > 1 ? `, ${b.repeat} times` : ''}`} onClick={() => onPlayFrom(b.start)}>{body}</button>
          : <span>{body}</span>}</li>;
      })}
    </ol>
  );
}
