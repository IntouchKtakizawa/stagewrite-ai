import { useEffect, useLayoutEffect, useRef } from 'react';
import { useStudio } from '../../app/studio';
import { targetExists } from '../../state/mixer';
import { useMidi } from '../pianoroll/midi';
import { addressName, choose, forgetLink, linkOf, setLearning, startLearn, useLearn } from './learn';
import './perform.css';

const ATTR = 'data-learn';

/** Keeps knobs working, and says what to do while one is being taught. */
export function LearnBar() {
  const { api, project: p } = useStudio(), { on, chosen, links } = useLearn(), midi = useMidi();
  // What the hands hold must outlast a change of the song.
  const latest = useRef(api);
  useLayoutEffect(() => { latest.current = api; });
  useEffect(() => startLearn(() => latest.current), []);
  useEffect(() => {
    if (!on) return;
    document.documentElement.dataset.learning = '';
    const pick = (e: Event) => {
      const el = (e.target as Element).closest?.(`[${ATTR}]`);
      if (!el) return;
      e.preventDefault(); e.stopPropagation();
      if (e.type === 'pointerdown' || e.type === 'keydown') { const [channel, target] = el.getAttribute(ATTR)!.split('|'); choose({ channel, target }); }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setLearning(false); } else if (e.key === 'Enter' || e.key === ' ') pick(e);
    };
    const events = ['pointerdown', 'click', 'dblclick'] as const;
    for (const t of events) addEventListener(t, pick, true);
    addEventListener('keydown', key, true);
    return () => { delete document.documentElement.dataset.learning; for (const t of events) removeEventListener(t, pick, true); removeEventListener('keydown', key, true); };
  }, [on]);
  const id = on && chosen ? `${chosen.channel}|${chosen.target}` : null;
  useEffect(() => {
    if (!id) return;
    const all = [...document.querySelectorAll(`[${ATTR}="${CSS.escape(id)}"]`)];
    all.forEach((el) => el.setAttribute('data-learn-chosen', ''));
    return () => all.forEach((el) => el.removeAttribute('data-learn-chosen'));
  }, [id]);
  if (!on) return null;
  const there = chosen && targetExists(p, chosen.channel, chosen.target) ? chosen : null, link = there && linkOf(links, there);
  return (
    <section className="pf-learn" aria-label="MIDI learn">
      <p role="status">
        {!there ? 'Choose a fader or a knob in the mixer or in an effect.'
          : link ? `${addressName(p, there)} follows controller ${link.controller} of ${link.input}. It takes hold when it passes where the control stands.`
            : `${addressName(p, there)}. Now move a knob on your keyboard.`}
        {midi.status === 'on' && !midi.inputs.length && ' No MIDI keyboard found yet.'}
      </p>
      {there && link && <button type="button" className="btn" onClick={() => forgetLink(there)}>Forget</button>}
      <button type="button" className="btn primary" onClick={() => setLearning(false)}>Done</button>
    </section>
  );
}
