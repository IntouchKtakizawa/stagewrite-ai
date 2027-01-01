import { useId, useState, type ReactNode } from 'react';
import { IconChevron } from '../../components/Icons';
import './inspector.css';

const closed = new Set<string>();
/** A titled part of the inspector that folds away. What is folded is remembered while the app is open. */
export function Group({ title, about, children }: { title: string; about?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(() => !closed.has(title));
  const id = useId();
  return (
    <section className="insp-group" aria-labelledby={id}>
      <h2 id={id}><button type="button" aria-expanded={open} onClick={() => { if (open) closed.add(title); else closed.delete(title); setOpen(!open); }}><IconChevron size={13} /><span>{title}</span>{about && <span className="insp-about">{about}</span>}</button></h2>
      {open && <div className="insp-body">{children}</div>}
    </section>
  );
}
export const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="insp-row"><span aria-hidden>{label}</span><div>{children}</div></div>;
