import { clearClip, useClip, useStereoMeter, useTop } from '../band/meters';
import { gainToDb } from '../band/taper';
import '../meters/meters.css';

/** Left and right: the average in front of the peak, and the peak held. Drawn by the loop in band/meters.ts. */
export const StereoMeter = ({ id }: { id: string }) => <div className="vu" ref={useStereoMeter(id)} aria-hidden><i /><i /><u /><u /><b /><b /></div>;

/** The highest level of a channel. Lit once it went over full level, until it is clicked. */
export function ClipLight({ id, name }: { id: string; name: string }) {
  const clip = useClip(id);
  const over = clip && `${name} went ${gainToDb(clip.peak).toFixed(1)} dB over full level${clip.times > 1 ? `, ${clip.times} times` : ''}`;
  return (
    <button type="button" className="clip-light" data-lit={!!clip} title={`${over ?? 'Highest level so far, in dB. Lights up over full level'}. Click to clear, with Alt to clear all`} onClick={(e) => clearClip(e.altKey ? undefined : id)}>
      <span className="sr-only">{over ? `${over}. ` : ''}Highest level of {name}: </span><span ref={useTop(id)} /><span className="sr-only"> dB. Clear</span>
    </button>
  );
}
