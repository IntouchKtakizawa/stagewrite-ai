import { formatOf, newerParts, OLD_FORMAT } from '../../state/format';
import type { Project } from '../../state/schema';
import { useActions } from './actions';
import './projects.css';

/** Says that version 4 cannot open a song, and offers a copy that it can. Nothing at all for a song that it opens as it is. */
export function ForVersion4({ song }: { song: Project }) {
  const act = useActions();
  if (formatOf(song) <= OLD_FORMAT) return null;
  return (
    <div className="pj-v4">
      <p>This song needs StageWrite {formatOf(song)}. A copy for version 4 opens there too, without this:</p>
      <ul>{newerParts(song).map((x) => <li key={x}>{x[0].toUpperCase() + x.slice(1)}</li>)}</ul>
      <button type="button" className="btn" onClick={() => { void act.exportForVersion4(song); }}>Save a copy for version 4</button>
    </div>
  );
}
