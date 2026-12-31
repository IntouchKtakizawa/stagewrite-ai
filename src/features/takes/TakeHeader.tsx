import { useState, type CSSProperties } from 'react';
import { useAudition } from '../../app/audition';
import { usePlayhead } from '../../app/transport';
import { MenuButton } from '../../components/Menu';
import { IconMore, IconPlay, IconStop } from '../../components/Icons';
import type { Channel } from '../band/channels';
import type { Takes } from './useTakes';
import './takes.css';

/** The head of a row of takes: hear it, or open what can be done with it. */
export function TakeHeader({ channel: c, phone, takes }: { channel: Channel; phone: boolean; takes: Takes }) {
  const { track, number } = c.take!;
  // Which passage it stands for follows the playhead.
  const [, setAt] = useState<string>();
  usePlayhead(() => setAt(takes.inRow(track, number)?.id));
  const take = takes.inRow(track, number), heard = useAudition((a) => !!take && a?.key === `take:${take.id}`);
  if (!take) return <div className="arr-head take" />;
  const label = `${c.name} of ${c.sound}`;
  return (
    <div className="arr-head take" style={{ '--c': c.colour } as CSSProperties} role="group" aria-label={label}>
      <i className="arr-head-colour" />
      {!phone && <button type="button" className="take-listen" aria-pressed={heard} aria-label={`${heard ? 'Stop' : 'Listen to'} ${label}`} title={heard ? 'Stop' : 'Listen'} onClick={() => void takes.listen(take.id)}>{heard ? <IconStop size={12} /> : <IconPlay size={12} />}</button>}
      {phone
        ? <MenuButton className="take-name" label={`${label} menu`} items={takes.rowItems(track, take.id)}><span>{c.name}</span></MenuButton>
        : <span className="take-name"><span>{c.name}</span><small>{take.length.toFixed(1)} s</small></span>}
      {!phone && <MenuButton className="arr-head-more" label={`${label} menu`} title="More" items={takes.rowItems(track, take.id)}><IconMore size={16} /></MenuButton>}
    </div>
  );
}
