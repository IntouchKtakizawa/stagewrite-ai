import { Fragment } from 'react';
import './sym.css';

/** Text with sharp and flat signs. The display face has none, so they are set in the text face and drawn closer. */
export const Signs = ({ text }: { text: string }) => <>{text.split(/([♭♯])/).map((t, i) => (i % 2 ? <i key={i} className="sym-acc">{t}</i> : <Fragment key={i}>{t}</Fragment>))}</>;

/** A chord name as it is printed: root and minor full size, the rest raised, the bass after a slash. */
export function Sym({ symbol }: { symbol: string }) {
  const m = /^([A-G][#b]*)(m(?!aj))?(.*?)(\/[A-G][#b]*)?$/.exec(symbol);
  if (!m) return <>{symbol}</>;
  const [, root, minor = '', rest, slash = ''] = m;
  const note = (t: string) => t.slice(0, 1) + t.slice(1).replace(/#/g, '♯').replace(/b/g, '♭');
  return <span className="sym"><Signs text={note(root)} />{minor}{rest && <sup><Signs text={rest.replace(/b(?=\d)/g, '♭').replace(/#(?=\d)/g, '♯')} /></sup>}{slash && <>/<Signs text={note(slash.slice(1))} /></>}</span>;
}
