import { memo, useMemo, type CSSProperties } from 'react';
import type { TempoMap } from '../../music/tempo';
import type { AudioClip } from '../../state/daw';
import { isPiece, isWaiting } from '../../state/takes';
import type { Span } from './layout';
import { audioFile, useAudioFiles, type AudioFile } from './useAudioFiles';
import { clipWave } from './wave';

/** Parts of a clip that can be taken hold of. */
export type Grip = 'body' | 'start' | 'end' | 'fadeIn' | 'fadeOut' | 'takes';

interface ClipProps { clip: AudioClip; file: AudioFile; left: number; width: number; from: number; to: number; ppt: number; tempo: TempoMap; selected: boolean; takes: number; /** What a drag is doing to it, in words. */ note: string }

const Clip = memo(function Clip({ clip: c, file, left, width, from, to, ppt, tempo, selected, takes, note }: ClipProps) {
  const path = useMemo(() => (file.peaks && file.info ? clipWave(c, file.peaks, file.info.seconds, tempo, ppt, from, to) : ''), [c, file, ppt, tempo, from, to]);
  const px = (seconds: number) => (width * seconds) / c.length;
  const wide = width > 44, seconds = (x: number) => `${+x.toFixed(2)} seconds`;
  const slope = wide && (c.fadeIn > 0.01 || c.fadeOut > 0.01) ? `M0 100L${px(c.fadeIn).toFixed(1)} 0M${(width - px(c.fadeOut)).toFixed(1)} 0L${width} 100` : '';
  return (
    <div role="gridcell" id={`clip-${c.id}`} data-clip={c.id} data-grip="body" aria-selected={selected} style={{ left, width, ...(c.colour === null ? {} : { '--c': `var(--track-${c.colour % 8})` }) } as CSSProperties}
      className={`arr-clip ${selected ? 'selected' : ''} ${c.mute ? 'off' : ''} ${file.state === 'missing' ? 'missing' : ''}`}
      aria-label={`${c.name}, ${c.length.toFixed(1)} seconds${c.mute ? ', muted' : ''}${file.state === 'missing' ? ', file missing' : ''}${takes > 1 ? `, ${takes} takes` : ''}`}>
      {path && <svg viewBox={`0 0 ${width} 100`} preserveAspectRatio="none" aria-hidden><path d={path} />{slope && <path className="slope" d={slope} />}</svg>}
      {width > 26 && <span className="arr-clip-name">{file.state === 'missing' ? `Missing: ${c.name}` : c.name}{c.loopLength ? ' (loop)' : ''}</span>}
      {takes > 1 && wide && <button type="button" tabIndex={-1} className="arr-clip-takes" data-grip="takes" aria-label={`Show ${takes} takes`} title="Show takes. There, drag across the parts to use">{width > 110 ? `${takes} takes` : takes}</button>}
      {note && <span className="arr-clip-note" role="status">{note}</span>}
      {wide && <><i data-grip="start" title="Trim the start. Hold Cmd or Ctrl for no snap" /><i data-grip="end" title="Trim the end. Hold Cmd or Ctrl for no snap" />
        <b data-grip="fadeIn" className={c.fadeIn ? 'set' : ''} style={{ left: Math.min(width - 14, px(c.fadeIn)) }} title={`Fade in, ${seconds(c.fadeIn)}`} /><b data-grip="fadeOut" className={c.fadeOut ? 'set' : ''} style={{ left: Math.max(0, width - px(c.fadeOut) - 14) }} title={`Fade out, ${seconds(c.fadeOut)}`} /></>}
    </div>
  );
});

interface Props { clips: readonly AudioClip[]; tempo: TempoMap; ppt: number; span: Span; selected: ReadonlySet<string>; note: string; noteAt: string | null }

/** The recordings of one track. Takes that were not chosen are kept out of sight behind the one that was. */
export function ClipRow({ clips, tempo, ppt, span, selected, note, noteAt }: Props) {
  const seen = clips.filter((c) => c.start < span.end && tempo.after(c.start, c.length) > span.start);
  useAudioFiles(seen.map((c) => c.asset));
  const count = new Map<string, number>(), chosen = new Set<string>(), first = new Map<string, AudioClip>();
  for (const c of clips) if (c.takes) {
    if (!isPiece(c)) count.set(c.takes, (count.get(c.takes) ?? 0) + 1);
    if (!isWaiting(c)) { chosen.add(c.takes); if (c.start < (first.get(c.takes)?.start ?? Infinity)) first.set(c.takes, c); }
  }
  return seen.map((c) => {
    if (isWaiting(c) && chosen.has(c.takes!)) return null;
    const left = c.start * ppt, width = Math.max(3, (tempo.after(c.start, c.length) - c.start) * ppt);
    // Only what is near the view is drawn. Whole steps, so that scrolling a little changes nothing.
    const from = Math.max(0, Math.floor(span.start * ppt - left)), to = Math.min(Math.ceil(width), Math.ceil(span.end * ppt - left));
    return <Clip key={c.id} clip={c} file={audioFile(c.asset)} left={left} width={width} from={from} to={to} ppt={ppt} tempo={tempo} selected={selected.has(c.id)} takes={c.takes && (first.get(c.takes) ?? c) === c ? count.get(c.takes) ?? 0 : 0} note={noteAt === c.id ? note : ''} />;
  });
}
