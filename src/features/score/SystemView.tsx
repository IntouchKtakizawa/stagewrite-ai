import { memo, useLayoutEffect, useRef, useState } from 'react';
import { engraveSystem, type DrawnSystem, type EngraveInput } from './engrave';

export type Register = (index: number, drawn: DrawnSystem | null) => void;
interface Props extends EngraveInput { top: number; scale: number; register: Register }

/** One line of music. It is engraved again only when something printed on it has changed. */
export const SystemView = memo(function SystemView({ top, scale, register, ...input }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const latest = useRef(input);
  useLayoutEffect(() => { latest.current = input; });
  const { index } = input.system;
  const print = fingerprint(input);
  const parts = useStable([...input.staves.flatMap((s) => s.bars.slice(input.system.from, input.system.to)), ...input.bars.slice(input.system.from, input.system.to).map((b) => b.chords)]);
  useLayoutEffect(() => {
    register(index, engraveSystem(host.current!, latest.current));
    return () => register(index, null);
  }, [index, print, parts, register]);
  return <div ref={host} className="score-system" data-system={index} style={{ top: top * scale, height: input.system.height * scale }} />;
});

/** Everything on the line except its notes and chords, which are compared by identity. */
const fingerprint = ({ system, bars, staves, tempo, narrow, width }: EngraveInput) => JSON.stringify([
  system, bars.slice(system.from, system.to).map((b) => [b.number, b.ticks, b.first, b.last, b.repeat, b.name, b.harmony, b.ts.num, b.ts.den, b.signed, b.fifths, b.caution, tempo && b.tempi]), bars.length === system.to,
  staves.map((s) => [s.id, s.kind, s.clef, s.octave, s.name]), tempo, narrow, width,
]);

/** The same array as long as its members are the same. */
function useStable<T>(list: T[]): T[] {
  const [kept, setKept] = useState(list);
  if (kept === list || (kept.length === list.length && kept.every((x, i) => x === list[i]))) return kept;
  setKept(list);
  return list;
}
