import { useEffect, useState } from 'react';
import { IconX } from '../components/Icons';
import { useKeptFocus } from '../components/useKeptFocus';
import { canUpgrade, hiddenUse, listed, noteOffered, noteTold, silenceIn, wasOffered, wasTold } from './hidden';
import { useUpgrade } from './upgrade';
import { levelName, shows } from './levels';
import { setUi, useLevel, useStudio } from './studio';

/** One line: what keeps the song from being heard, or once for each song what is heard without having controls at this level. */
export function HiddenLine() {
  const { api, project: p } = useStudio(), level = useLevel();
  // What was so when the song was opened, or when a lower level took controls away. Something that is added later was seen by whoever added it.
  const [use, setUse] = useState(() => (wasTold(p.id) ? null : hiddenUse(p, level)));
  const [was, setWas] = useState(level);
  if (was !== level) { setWas(level); setUse(shows(was, level) ? hiddenUse(p, level) : null); }
  useEffect(() => { if (use) noteTold(p.id); }, [use, p.id]);
  const silence = silenceIn(p, level), upgrade = useUpgrade(), [closed, setClosed] = useState(() => wasOffered(p.id));
  // One message for each time a song is opened: the offer waits for the next time when something else was said.
  const [said, setSaid] = useState(false);
  if (!said && (silence || use)) setSaid(true);
  const offer = !closed && !said && canUpgrade(p), close = () => { noteOffered(p.id); setClosed(true); };
  // The line goes away once it is answered, and the focus then goes to the editor below it.
  const keep = useKeptFocus<HTMLParagraphElement>('[role="tablist"][aria-label="Editor"] [aria-selected="true"]');
  if (silence) return (
    <p className="hidden-line" role="status" {...keep}>
      <span>{silence.text}</span>
      <button type="button" className="btn" onClick={() => api.update(silence.fix)}>{silence.label}</button>
    </p>
  );
  if (!use && offer) return (
    <p className="hidden-line" role="note" {...keep}>
      <span>This song was made before StageWrite had recorded instruments. They can play it. The notes stay as they are.</span>
      <button type="button" className="btn ghost" onClick={() => { close(); upgrade(); }}>Play this song with the recorded instruments</button>
      <button type="button" className="icon-btn" aria-label="Close this message" title="Close. You find this under Performance in the inspector too" onClick={close}><IconX size={14} /></button>
    </p>
  );
  if (!use) return null;
  return (
    <p className="hidden-line" role="note" {...keep}>
      <span>This song also uses {listed(use.names)}. You hear all of it.</span>
      <button type="button" className="btn ghost" title={`Changes to ${levelName(use.level)}. The song stays as it is`} onClick={() => setUi({ level: use.level })}>Show them</button>
      <button type="button" className="icon-btn" aria-label="Close this message" title="Close" onClick={() => setUse(null)}><IconX size={14} /></button>
    </p>
  );
}
