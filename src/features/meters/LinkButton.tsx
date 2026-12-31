import { useStudio } from '../../app/studio';

/** On the edge of a folder in the mixer: one fader moves all of its tracks. */
export function LinkButton({ id, name, link }: { id: string; name: string; link: (id: string, on: boolean) => void }) {
  const on = !!useStudio().project.stacks.find((s) => s.id === id)?.linked;
  return (
    <button type="button" className="strip-fold strip-link" aria-pressed={on} aria-label={`Move the faders of ${name} together`} title={on ? 'The faders of this folder move together. Click to let each go alone' : 'Move the faders of this folder together'} onClick={() => link(id, !on)}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.500 1.500M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.500-1.500" /></svg>
    </button>
  );
}
