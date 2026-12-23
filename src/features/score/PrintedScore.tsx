import { useLayoutEffect, useMemo, useRef } from 'react';
import type { Project } from '../../state/project';
import { engraveSystem } from './engrave';
import { layoutScore, type ScoreStaff } from './layout';
import type { ScoreBar } from './model';

/** Units across the page. On A4 a staff is about 7 mm high for one or two parts, and 5 mm in a larger score, so that two systems fit. */
const pageWidth = (staves: number) => (staves <= 2 ? 1000 : staves <= 4 ? 1200 : 1450);

interface Props { project: Project; bars: ScoreBar[]; staves: ScoreStaff[]; fifths: number; tempo: number | null; header: boolean; composer: string }

/** The whole score for paper. It sits beside the app and only print can see it. */
export function PrintedScore({ project, bars, staves, fifths, tempo, header, composer }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const ts = project.timeSig;
  const page = pageWidth(staves.length);
  const systems = useMemo(() => layoutScore(bars, staves, fifths, ts, { width: page, narrow: false, tempo: tempo !== null }), [bars, staves, fifths, ts, tempo, page]);
  useLayoutEffect(() => {
    document.documentElement.classList.add('score-printing');
    return () => document.documentElement.classList.remove('score-printing');
  }, []);
  useLayoutEffect(() => {
    root.current!.querySelectorAll<HTMLElement>('.score-print-system').forEach((el, i) => {
      engraveSystem(el, { system: systems[i], bars, staves, fifths, ts, tempo, narrow: false, width: page });
    });
  }, [systems, bars, staves, fifths, ts, tempo, page]);
  return (
    <div className="score-print" ref={root}>
      {header && (
        <header>
          <h1>{project.name}</h1>
          {composer && <p>{composer}</p>}
        </header>
      )}
      {systems.map((s) => <div key={s.index} className="score-print-system" style={{ aspectRatio: `${page} / ${s.height}` }} />)}
    </div>
  );
}
