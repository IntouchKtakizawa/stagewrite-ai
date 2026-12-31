import { clearClip, useClip, useStereoMeter } from '../band/meters';
import { gainToDb } from '../band/taper';

/** Left and right, each with its held peak. Drawn by the loop in band/meters.ts. */
export const StereoMeter = ({ id }: { id: string }) => <div className="vu" ref={useStereoMeter(id)} aria-hidden><i /><i /><b /><b /></div>;

/** Lit once a channel went over full level, until it is clicked. */
export function ClipLight({ id, name }: { id: string; name: string }) {
  const peak = useClip(id);
  const over = peak === undefined ? '' : `${name} went ${gainToDb(peak).toFixed(1)} dB over full level`;
  return <button type="button" className="clip-light" data-lit={peak !== undefined} disabled={peak === undefined} aria-label={over ? `${over}. Clear` : `${name} has not gone over full level`} title={over ? `${over}. Click to clear` : 'Lights up when the level goes over full'} onClick={() => clearClip(id)} />;
}
