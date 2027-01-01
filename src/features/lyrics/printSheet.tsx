import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { Project } from '../../state/project';
import { songLine } from '../io/chordChart';
import { Sheet } from './Sheet';
import './lyrics.css';

let clear: (() => void) | null = null;

/** Print the words with their chords. The page for it stands beside the app, and only paper shows it. */
export function printSheet(song: Project, flats: boolean, spell?: Pick<Project, 'tonic' | 'mode'>) {
  clear?.();
  const page = document.createElement('div'), root = createRoot(page), html = document.documentElement;
  page.className = 'ly-print';
  document.body.append(page);
  html.classList.add('ly-printing');
  const done = () => { window.removeEventListener('afterprint', done); html.classList.remove('ly-printing'); root.unmount(); page.remove(); clear = null; };
  clear = done;
  window.addEventListener('afterprint', done);
  flushSync(() => root.render(<><header><h1>{song.name}</h1><p>{songLine(song, flats)}</p></header><Sheet song={song} flats={flats} spell={spell} paper /></>));
  window.print();
}
