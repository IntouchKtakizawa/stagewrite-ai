import type { CSSProperties } from 'react';
import type { Arrangement } from '../../audio/arrange';
import { useStudio } from '../../app/studio';
import { clipEnd } from '../../state/clips';
import { listChannels } from '../band/channels';
import { visible, type Span } from './layout';

interface Bar { start: number; end: number }
/** What a folded folder holds, in outline: one thin line for each track, drawn where it has something. */
export function StackRow({ members, closed, arrangement, ppt, span }: { members: readonly string[]; closed: boolean; arrangement: Arrangement; ppt: number; span: Span }) {
  const { project: p } = useStudio();
  const segs = visible(arrangement.segments, span, (s) => s.start + s.length);
  const bars = (id: string): Bar[] => {
    const pb = p.playback;
    if (id === 'chords' || id === 'bass' || id === 'drums') {
      if ((id === 'drums' && !pb.drumsOn) || (id === 'bass' && pb.bass === 'off')) return [];
      return segs.filter((s) => p.sections[s.sectionIndex]?.chords.length).map((s) => ({ start: s.start, end: s.start + s.length }));
    }
    return [
      ...p.clips.filter((c) => c.trackId === id && !c.mute).map((c) => ({ start: c.start, end: clipEnd(p, c) })),
      ...p.blocks.filter((b) => b.trackId === id).map((b) => ({ start: b.start, end: b.start + b.length })),
      ...segs.filter((s) => p.sections[s.sectionIndex]?.notes[id]?.length).map((s) => ({ start: s.start, end: s.start + s.length })),
    ].filter((b) => b.end > span.start && b.start < span.end);
  };
  const colours = new Map(listChannels(p).map((c) => [c.id, c.colour]));
  const share = 100 / Math.max(1, members.length);
  return (
    <div role="gridcell" className="arr-stack-row" aria-label={`${members.length} ${members.length === 1 ? 'track' : 'tracks'}${closed ? ', folded' : ' below'}`}>
      {closed && members.flatMap((id, i) => bars(id).map((b, k) => <i key={`${id}/${k}`} style={{ left: b.start * ppt, width: Math.max(1, (b.end - b.start) * ppt - 1), top: `${(i + 0.5) * share}%`, height: `min(9px, ${share}%)`, '--c': colours.get(id) } as CSSProperties} />))}
    </div>
  );
}
