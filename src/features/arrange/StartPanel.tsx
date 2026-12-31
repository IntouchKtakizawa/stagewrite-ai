import type { ComponentProps } from 'react';
import { MenuButton } from '../../components/Menu';
import { TrackIcon } from '../band/icons';
import type { Start } from '../band/useChannelActions';

/** What an empty song shows in place of an empty timeline. */
export function StartPanel({ starts, drop }: { starts: readonly Start[]; drop: Pick<ComponentProps<'section'>, 'onDragOver' | 'onDragLeave' | 'onDrop'> }) {
  const face = (s: Start) => <><TrackIcon id={s.icon} size={22} /><span><b>{s.label.replace('…', '')}</b><small>{s.about}</small></span></>;
  return (
    <section className="arr-start" aria-labelledby="arr-start" {...drop}>
      <h2 id="arr-start">What do you want to begin with?</h2>
      <div>
        {starts.map((s) => (s.items
          ? <MenuButton key={s.id} className="arr-start-item" label={`${s.label}. ${s.about}`} title={s.about} items={s.items}>{face(s)}</MenuButton>
          : <button key={s.id} type="button" className="arr-start-item" disabled={s.disabled} onClick={s.run}>{face(s)}</button>))}
      </div>
      <p>You can also drop audio files here.</p>
    </section>
  );
}
