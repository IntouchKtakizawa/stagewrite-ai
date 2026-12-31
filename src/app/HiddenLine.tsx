import { useEffect, useState } from 'react';
import { IconX } from '../components/Icons';
import { hiddenUse, listed, noteTold, wasTold } from './hidden';
import { levelName } from './levels';
import { setUi, useLevel, useStudio } from './studio';

/** One line, once for each song: what is heard but has no controls at this level. */
export function HiddenLine() {
  const { project: p } = useStudio(), level = useLevel();
  // What was so when the song was opened. Something that is added later was seen by whoever added it.
  const [use] = useState(() => (wasTold(p.id) ? null : hiddenUse(p, level)));
  const [closed, setClosed] = useState(false);
  useEffect(() => { if (use) noteTold(p.id); }, [use, p.id]);
  if (!use || closed) return null;
  return (
    <p className="hidden-line" role="note">
      <span>This song also uses {listed(use.names)}. You hear all of it.</span>
      <button type="button" className="btn ghost" title={`Changes to ${levelName(use.level)}. The song stays as it is`} onClick={() => setUi({ level: use.level })}>Show them</button>
      <button type="button" className="icon-btn" aria-label="Close this message" title="Close" onClick={() => setClosed(true)}><IconX size={14} /></button>
    </p>
  );
}
